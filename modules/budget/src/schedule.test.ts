import { describe, it, expect } from 'vitest';
import { nextDueDate, dueDateCoveredBy, isPaidThisCycle, nextPayday, legacyScheduleAnchor, Schedulable } from './schedule.js';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const iso = (y: number, m: number, day: number) => d(y, m, day).toISOString();

/** Record a payment the way the store does: lastPaidDate + the due date it covered. */
function pay<T extends Schedulable>(item: T, on: Date): T {
  const covered = dueDateCoveredBy(item, on);
  return { ...item, lastPaidDate: on.toISOString(), paidThroughDate: covered ? covered.toISOString() : null };
}

describe('payments cover the earliest unpaid due date', () => {
  const rent: Schedulable = { frequency: 'MONTHLY', dueDay: 5, startDate: iso(2026, 9, 1) };

  it('a payment more than 7 days late covers the missed cycle, not the next one', () => {
    const paidSept = pay(rent, d(2026, 9, 5));
    // October's rent missed; paid 20 days late.
    expect(nextDueDate(paidSept, d(2026, 10, 25))).toEqual(d(2026, 10, 5)); // overdue
    expect(dueDateCoveredBy(paidSept, d(2026, 10, 25))).toEqual(d(2026, 10, 5));
    const paidOct = pay(paidSept, d(2026, 10, 25));
    expect(nextDueDate(paidOct, d(2026, 10, 26))).toEqual(d(2026, 11, 5)); // November is still due
  });

  it('two missed cycles need two payments', () => {
    const paidSept = pay(rent, d(2026, 9, 5));
    const one = pay(paidSept, d(2026, 11, 20)); // covers Oct 5
    expect(one.paidThroughDate).toBe(iso(2026, 10, 5));
    expect(nextDueDate(one, d(2026, 11, 20))).toEqual(d(2026, 11, 5)); // still overdue
    const two = pay(one, d(2026, 11, 20));
    expect(nextDueDate(two, d(2026, 11, 20))).toEqual(d(2026, 12, 5));
  });

  it('an early payment covers the upcoming due date', () => {
    const paid = pay(rent, d(2026, 9, 2));
    expect(paid.paidThroughDate).toBe(iso(2026, 9, 5));
    expect(nextDueDate(paid, d(2026, 9, 3))).toEqual(d(2026, 10, 5));
  });

  it('handles month-end due days and Feb 29', () => {
    const eom: Schedulable = { frequency: 'MONTHLY', dueDay: 31, startDate: iso(2028, 1, 1) };
    const jan = pay(eom, d(2028, 1, 31));
    expect(nextDueDate(jan, d(2028, 2, 1))).toEqual(d(2028, 2, 29)); // leap year
    const feb = pay(jan, d(2028, 2, 29));
    expect(nextDueDate(feb, d(2028, 3, 1))).toEqual(d(2028, 3, 31));
    // Late payment in March for February (2027 is not a leap year → 28th).
    const eom27 = pay({ frequency: 'MONTHLY', dueDay: 30, startDate: iso(2027, 1, 1) } as Schedulable, d(2027, 1, 30));
    expect(nextDueDate(eom27, d(2027, 3, 15))).toEqual(d(2027, 2, 28));
    expect(dueDateCoveredBy(eom27, d(2027, 3, 15))).toEqual(d(2027, 2, 28));
  });

  it('a yearly bill due on Feb 29 falls on Feb 28 in other years', () => {
    const y: Schedulable = { frequency: 'YEARLY', dueDay: 29, startDate: iso(2028, 2, 1) };
    expect(nextDueDate(y, d(2028, 2, 10))).toEqual(d(2028, 2, 29));
    const paid = pay(y, d(2028, 2, 29));
    expect(nextDueDate(paid, d(2028, 3, 1))).toEqual(d(2029, 2, 28));
  });

  it('infers coverage for older items that only have lastPaidDate', () => {
    // Paid 3 days early → covers that due date.
    expect(nextDueDate({ frequency: 'MONTHLY', dueDay: 10, lastPaidDate: iso(2026, 12, 7) }, d(2026, 12, 8))).toEqual(d(2027, 1, 10));
    // Paid 15 days late → covered the due date it was late for, so the next one is not skipped.
    expect(nextDueDate({ frequency: 'MONTHLY', dueDay: 10, lastPaidDate: iso(2026, 11, 25) }, d(2026, 11, 26))).toEqual(d(2026, 12, 10));
  });
});

describe('paid this cycle', () => {
  const bill: Schedulable = { frequency: 'MONTHLY', dueDay: 10, startDate: iso(2026, 11, 1) };

  it('is on after an early payment and turns off when the next cycle starts', () => {
    const paid = pay(bill, d(2026, 12, 3));
    expect(isPaidThisCycle(paid, d(2026, 12, 5))).toBe(true);
    expect(isPaidThisCycle(paid, d(2026, 12, 10))).toBe(true); // due today, already paid
    expect(isPaidThisCycle(paid, d(2026, 12, 11))).toBe(false);
    expect(isPaidThisCycle(bill, d(2026, 12, 5))).toBe(false);
  });
});

describe('quarterly / yearly anchoring', () => {
  it('a quarterly bill without a start date does not behave monthly', () => {
    const q: Schedulable = { frequency: 'QUARTERLY', dueDay: 15 };
    expect(nextDueDate(q, d(2026, 12, 5))).toEqual(d(2026, 12, 15));
    const paid = pay(q, d(2026, 12, 15));
    expect(nextDueDate(paid, d(2026, 12, 16))).toEqual(d(2027, 3, 15));
  });

  it('legacy anchor is the next dueDay occurrence, or the covered due date when paid', () => {
    expect(legacyScheduleAnchor({ frequency: 'YEARLY', dueDay: 1 }, d(2026, 12, 5))).toEqual({ startDate: iso(2027, 1, 1) });
    const anchored = { frequency: 'YEARLY' as const, dueDay: 1, ...legacyScheduleAnchor({ frequency: 'YEARLY', dueDay: 1 }, d(2026, 12, 5)) };
    expect(nextDueDate(anchored, d(2026, 12, 5))).toEqual(d(2027, 1, 1));
    expect(nextDueDate(pay(anchored, d(2027, 1, 1)), d(2027, 1, 2))).toEqual(d(2028, 1, 1));
    const paidLate = { frequency: 'QUARTERLY' as const, dueDay: 10, lastPaidDate: iso(2026, 11, 20) };
    const fix = legacyScheduleAnchor(paidLate, d(2026, 12, 5));
    expect(fix.paidThroughDate).toBe(iso(2026, 11, 10));
    expect(nextDueDate({ ...paidLate, ...fix }, d(2026, 12, 5))).toEqual(d(2027, 2, 10));
  });
});

describe('income paydays', () => {
  it('weekly paydays repeat from the start date', () => {
    const src = { frequency: 'WEEKLY' as const, startDate: iso(2026, 12, 1) };
    expect(nextPayday(src, d(2026, 12, 5))).toEqual(d(2026, 12, 8));
    expect(nextPayday(src, d(2026, 12, 8))).toEqual(d(2026, 12, 8));
    expect(nextPayday({ frequency: 'BI_WEEKLY', startDate: iso(2026, 12, 1) }, d(2026, 12, 5))).toEqual(d(2026, 12, 15));
  });

  it('a weekly rule with no anchor has no known payday (not "today")', () => {
    expect(nextPayday({ frequency: 'WEEKLY' }, d(2026, 12, 5))).toBeNull();
    expect(nextDueDate({ frequency: 'BI_WEEKLY', dueDay: 1 }, d(2026, 12, 5))).toBeNull();
    // Older rules fall back to the last deposit.
    expect(nextPayday({ frequency: 'WEEKLY', lastProcessedDate: iso(2026, 12, 2) }, d(2026, 12, 5))).toEqual(d(2026, 12, 9));
  });

  it('monthly paydays fall on dayOfMonth; one-time has none', () => {
    expect(nextPayday({ frequency: 'MONTHLY', dayOfMonth: 1 }, d(2026, 12, 5))).toEqual(d(2027, 1, 1));
    expect(nextPayday({ frequency: 'MONTHLY', dayOfMonth: 31 }, d(2027, 2, 2))).toEqual(d(2027, 2, 28));
    expect(nextPayday({ frequency: 'ONE_TIME' }, d(2026, 12, 5))).toBeNull();
  });
});
