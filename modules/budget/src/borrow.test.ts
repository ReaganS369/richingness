import { describe, it, expect } from 'vitest';
import { borrowHistory, openBorrows, owedBy, planRepayments, borrowOpIds, moveOpIds, capRepayment, outstandingBetween, BorrowRecord } from './borrow.js';
import { nextDueDate, dueWithin, daysUntil } from './schedule.js';

function pair(key: string, from: string, to: string, amount: bigint, kind: 'borrow' | 'move' = 'borrow', date = '2026-11-01T10:00:00Z') {
  const ids = kind === 'move' ? moveOpIds(key) : borrowOpIds(key);
  return [
    { id: ids.debit, type: 'ADJUSTMENT', amount: -amount, referenceId: from, date },
    { id: ids.credit, type: 'ADJUSTMENT', amount, referenceId: to, date }
  ];
}

describe('borrowing between categories', () => {
  it('nets a borrow against later repayments', () => {
    const ledger = [
      ...pair('a', 'gadgets', 'dining', 3000n),
      ...pair('b', 'dining', 'gadgets', 1000n, 'borrow', '2026-11-05T10:00:00Z')
    ];
    const records: BorrowRecord[] = [
      { id: 'a', fromCategoryId: 'gadgets', toCategoryId: 'dining', amount: 3000n, kind: 'borrow', mode: 'flexible', createdAt: '2026-11-01T10:00:00Z' },
      { id: 'b', fromCategoryId: 'dining', toCategoryId: 'gadgets', amount: 1000n, kind: 'repayment', createdAt: '2026-11-05T10:00:00Z' }
    ];
    const open = openBorrows(ledger, records);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ lenderId: 'gadgets', borrowerId: 'dining', outstanding: 2000n, repaid: 1000n, mode: 'flexible' });
    expect(owedBy('dining', open)).toBe(2000n);
    expect(owedBy('gadgets', open)).toBe(0n);
    expect(borrowHistory(ledger, records).map(h => h.kind)).toEqual(['borrow', 'repayment']);
  });

  it('never creates a debt for one-off moves', () => {
    const ledger = pair('m', 'clothing', 'dining', 3000n, 'move');
    expect(openBorrows(ledger)).toHaveLength(0);
    expect(borrowHistory(ledger)[0].kind).toBe('move');
  });

  it('plans repayments only for the requested modes and only what the borrower has', () => {
    const ledger = [...pair('a', 'gadgets', 'dining', 3000n), ...pair('c', 'emergency', 'travel', 5000n)];
    const records: BorrowRecord[] = [
      { id: 'a', fromCategoryId: 'gadgets', toCategoryId: 'dining', amount: 3000n, kind: 'borrow', mode: 'auto', createdAt: '' },
      { id: 'c', fromCategoryId: 'emergency', toCategoryId: 'travel', amount: 5000n, kind: 'borrow', mode: 'manual', createdAt: '' }
    ];
    const steps = planRepayments(openBorrows(ledger, records), ['auto'], id => (id === 'dining' ? 1200n : 0n));
    expect(steps).toEqual([{ lenderId: 'gadgets', borrowerId: 'dining', amount: 1200n }]);
  });
});

describe('capping repayments', () => {
  const ledger = pair('a', 'gadgets', 'dining', 3000n);
  const open = openBorrows(ledger);

  it('never repays more than is owed or than the borrower has', () => {
    expect(capRepayment(open, 'gadgets', 'dining', 5000n)).toBe(3000n);
    expect(capRepayment(open, 'gadgets', 'dining', 5000n, 1200n)).toBe(1200n);
    expect(capRepayment(open, 'gadgets', 'dining', 1000n, 9000n)).toBe(1000n);
    expect(outstandingBetween(open, 'gadgets', 'dining')).toBe(3000n);
  });

  it('is zero when nothing is owed (wrong direction, settled, or nothing available)', () => {
    expect(capRepayment(open, 'dining', 'gadgets', 1000n)).toBe(0n);
    expect(capRepayment(open, 'gadgets', 'dining', 1000n, -50n)).toBe(0n);
    const settled = openBorrows([...ledger, ...pair('b', 'dining', 'gadgets', 3000n, 'borrow', '2026-11-02T10:00:00Z')]);
    expect(capRepayment(settled, 'gadgets', 'dining', 1000n)).toBe(0n);
  });
});

describe('borrowing after undo / reset', () => {
  const rev = (op: { id: string; type: string; amount: bigint; referenceId?: string | null }) =>
    ({ ...op, id: `op-rev-${op.id}`, amount: -op.amount, date: '2026-11-20T10:00:00Z' });

  it('drops a borrow whose pair was reversed (reset monthly expenses)', () => {
    const borrow = pair('a', 'gadgets', 'dining', 3000n);
    const ledger = [...borrow, ...borrow.map(rev)];
    const records: BorrowRecord[] = [
      { id: 'a', fromCategoryId: 'gadgets', toCategoryId: 'dining', amount: 3000n, kind: 'borrow', mode: 'auto', createdAt: '2026-11-01T10:00:00Z' }
    ];
    expect(borrowHistory(ledger, records)).toHaveLength(0);
    expect(openBorrows(ledger, records)).toHaveLength(0);
    // Auto-repay must not move money for a debt that no longer exists.
    expect(planRepayments(openBorrows(ledger, records), ['auto'], () => 10_000n)).toEqual([]);
  });

  it('drops the pair when only one half was reversed', () => {
    const borrow = pair('a', 'gadgets', 'dining', 3000n);
    expect(openBorrows([...borrow, rev(borrow[1])])).toHaveLength(0);
    expect(openBorrows([...borrow, rev(borrow[0])])).toHaveLength(0);
  });

  it('a reversed repayment brings the debt back; reversed moves disappear', () => {
    const repay = pair('b', 'dining', 'gadgets', 1000n, 'borrow', '2026-11-05T10:00:00Z');
    const ledger = [...pair('a', 'gadgets', 'dining', 3000n), ...repay, ...repay.map(rev)];
    const records: BorrowRecord[] = [
      { id: 'a', fromCategoryId: 'gadgets', toCategoryId: 'dining', amount: 3000n, kind: 'borrow', mode: 'manual', createdAt: '' },
      { id: 'b', fromCategoryId: 'dining', toCategoryId: 'gadgets', amount: 1000n, kind: 'repayment', createdAt: '' }
    ];
    expect(openBorrows(ledger, records)[0]).toMatchObject({ outstanding: 3000n, repaid: 0n });
    const move = pair('m', 'clothing', 'dining', 500n, 'move');
    expect(borrowHistory([...move, ...move.map(rev)])).toHaveLength(0);
  });
});

describe('bill schedules', () => {
  const today = new Date(2026, 11, 5); // 5 Dec 2026

  it('finds the next monthly due date, clamped to month length', () => {
    expect(nextDueDate({ frequency: 'MONTHLY', dueDay: 10 }, today)).toEqual(new Date(2026, 11, 10));
    expect(nextDueDate({ frequency: 'MONTHLY', dueDay: 1 }, today)).toEqual(new Date(2027, 0, 1));
    expect(nextDueDate({ frequency: 'MONTHLY', dueDay: 31 }, new Date(2027, 1, 2))).toEqual(new Date(2027, 1, 28));
  });

  it('skips the period that was paid early', () => {
    const paidEarly = { frequency: 'MONTHLY' as const, dueDay: 10, lastPaidDate: new Date(2026, 11, 4).toISOString() };
    expect(nextDueDate(paidEarly, today)).toEqual(new Date(2027, 0, 10));
  });

  it('returns null for a paid one-time bill and sums what is due soon', () => {
    expect(nextDueDate({ frequency: 'ONE_TIME', dueDay: 9, lastPaidDate: today.toISOString() }, today)).toBeNull();
    const total = dueWithin(
      [
        { frequency: 'MONTHLY', dueDay: 7, amount: 30000n },
        { frequency: 'MONTHLY', dueDay: 28, amount: 5000n },
        { frequency: 'YEARLY', dueDay: 1, startDate: new Date(2026, 5, 1).toISOString(), amount: 99900n }
      ],
      7,
      today
    );
    expect(total).toBe(30000n);
    expect(daysUntil(new Date(2026, 11, 7), today)).toBe(2);
  });
});
