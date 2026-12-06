/**
 * Borrowing between categories.
 *
 * Money truth lives in the ledger: every move between categories is a pair of ADJUSTMENT
 * operations that share an id suffix — `op-borrow-debit-<k>` (−amount on the lender) and
 * `op-borrow-credit-<k>` (+amount on the borrower). A repayment is simply a borrow pair in the
 * opposite direction, so what one category owes another is the *net* of all pairs between them.
 *
 * One-off (non-repayable) moves use `op-move-debit-<k>` / `op-move-credit-<k>`: they change what
 * each category has but never create a debt.
 *
 * `BorrowRecord`s carry the human side of a borrow (repayment plan, when it was made). They are
 * keyed by the same suffix `<k>` so a ledger pair and its record can always be joined.
 */

export type RepaymentMode = 'auto' | 'flexible' | 'manual';
export type BorrowKind = 'borrow' | 'repayment' | 'move';

export interface BorrowRecord {
  /** Same suffix as the ledger pair (`op-borrow-credit-<id>`). */
  id: string;
  fromCategoryId: string;
  toCategoryId: string;
  /** Paise. Always positive. */
  amount: bigint;
  kind: BorrowKind;
  /** Only meaningful for kind = 'borrow'. */
  mode?: RepaymentMode;
  createdAt: string;
  /** Free text, e.g. "Smart Recovery". */
  source?: string;
}

export interface BorrowLedgerOp {
  id: string;
  type: string;
  amount: bigint;
  referenceId?: string | null;
  date?: Date | string | number | null;
}

export interface OpenBorrow {
  /** Category that lent the money and is owed it back. */
  lenderId: string;
  /** Category that borrowed and owes. */
  borrowerId: string;
  /** Paise still owed. */
  outstanding: bigint;
  /** Total ever borrowed lender → borrower (paise). */
  borrowed: bigint;
  /** Total repaid borrower → lender (paise). */
  repaid: bigint;
  mode: RepaymentMode;
  since: string | null;
}

export interface BorrowHistoryEntry {
  id: string;
  kind: BorrowKind;
  fromCategoryId: string;
  toCategoryId: string;
  amount: bigint;
  date: string | null;
  mode?: RepaymentMode;
}

const BORROW_CREDIT = 'op-borrow-credit-';
const BORROW_DEBIT = 'op-borrow-debit-';
const MOVE_CREDIT = 'op-move-credit-';
const MOVE_DEBIT = 'op-move-debit-';

export function borrowOpIds(key: string) {
  return { debit: `${BORROW_DEBIT}${key}`, credit: `${BORROW_CREDIT}${key}` };
}

export function moveOpIds(key: string) {
  return { debit: `${MOVE_DEBIT}${key}`, credit: `${MOVE_CREDIT}${key}` };
}

function toIso(d: BorrowLedgerOp['date']): string | null {
  if (d === null || d === undefined) return null;
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

/**
 * Undo entries in the ledger use `op-rev-<original id>` (see `reversalId` in @repo/module-finance).
 * Kept local so this module doesn't depend on the finance module.
 */
const REVERSAL_PREFIX = 'op-rev-';

/** Every borrow / repayment / move found in the ledger, oldest first. Pairs that were undone are left out. */
export function borrowHistory(ledger: BorrowLedgerOp[], records: BorrowRecord[] = []): BorrowHistoryEntry[] {
  const byId = new Map(ledger.map(op => [op.id, op]));
  const recordById = new Map(records.map(r => [r.id, r]));
  const out: BorrowHistoryEntry[] = [];
  const seenPairs = new Set<string>();
  // A reset or undo appends a reversal for each half; once either half is reversed the pair no longer
  // moves money (or the ledger is inconsistent), so it must not count as a debt or a repayment.
  const reversed = new Set<string>();
  for (const op of ledger) {
    if (op.id.startsWith(REVERSAL_PREFIX)) reversed.add(op.id.slice(REVERSAL_PREFIX.length));
  }

  for (const op of ledger) {
    if (op.type !== 'ADJUSTMENT') continue;
    let key: string | null = null;
    let isMove = false;
    if (op.id.startsWith(BORROW_CREDIT)) key = op.id.slice(BORROW_CREDIT.length);
    else if (op.id.startsWith(MOVE_CREDIT)) { key = op.id.slice(MOVE_CREDIT.length); isMove = true; }
    if (!key || seenPairs.has(key)) continue;
    const debitId = isMove ? `${MOVE_DEBIT}${key}` : `${BORROW_DEBIT}${key}`;
    if (reversed.has(op.id) || reversed.has(debitId)) continue;
    const debit = byId.get(debitId);
    if (!debit?.referenceId || !op.referenceId) continue;
    seenPairs.add(key);
    const rec = recordById.get(key);
    out.push({
      id: key,
      kind: isMove ? 'move' : rec?.kind === 'repayment' ? 'repayment' : 'borrow',
      fromCategoryId: debit.referenceId,
      toCategoryId: op.referenceId,
      amount: op.amount < 0n ? -op.amount : op.amount,
      date: toIso(op.date) ?? rec?.createdAt ?? null,
      mode: rec?.mode
    });
  }
  return out.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
}

/**
 * Net debts between categories. A borrow pair lender→borrower adds to the debt; a pair in the
 * other direction pays it down. Pairs without a record are treated as borrows (older data).
 */
export function openBorrows(ledger: BorrowLedgerOp[], records: BorrowRecord[] = []): OpenBorrow[] {
  const history = borrowHistory(ledger, records).filter(h => h.kind !== 'move');
  type Acc = { borrowed: bigint; repaid: bigint; mode: RepaymentMode; since: string | null };
  const pairs = new Map<string, Acc>();
  const keyOf = (lender: string, borrower: string) => `${lender}\u0000${borrower}`;

  for (const h of history) {
    const forward = keyOf(h.fromCategoryId, h.toCategoryId);
    const backward = keyOf(h.toCategoryId, h.fromCategoryId);
    const back = pairs.get(backward);
    // Money flowing against an existing debt is a repayment of it.
    if (back && back.borrowed - back.repaid > 0n) {
      const owed = back.borrowed - back.repaid;
      const pay = h.amount <= owed ? h.amount : owed;
      back.repaid += pay;
      const extra = h.amount - pay;
      if (extra > 0n) {
        const f = pairs.get(forward) ?? { borrowed: 0n, repaid: 0n, mode: h.mode ?? 'manual', since: h.date };
        f.borrowed += extra;
        if (h.mode) f.mode = h.mode;
        pairs.set(forward, f);
      }
      continue;
    }
    const f = pairs.get(forward) ?? { borrowed: 0n, repaid: 0n, mode: h.mode ?? 'manual', since: h.date };
    if (f.borrowed - f.repaid === 0n) f.since = h.date;
    f.borrowed += h.amount;
    if (h.mode) f.mode = h.mode;
    pairs.set(forward, f);
  }

  // A plan change is recorded on the borrow records of the pair; the most recent one wins.
  const latestPlan = new Map<string, { mode: RepaymentMode; at: string }>();
  for (const r of records) {
    if (r.kind !== 'borrow' || !r.mode) continue;
    const k = keyOf(r.fromCategoryId, r.toCategoryId);
    const prev = latestPlan.get(k);
    if (!prev || (r.createdAt ?? '') >= prev.at) latestPlan.set(k, { mode: r.mode, at: r.createdAt ?? '' });
  }

  const result: OpenBorrow[] = [];
  for (const [k, v] of pairs) {
    const plan = latestPlan.get(k);
    if (plan) v.mode = plan.mode;
    const [lenderId, borrowerId] = k.split('\u0000');
    result.push({
      lenderId,
      borrowerId,
      borrowed: v.borrowed,
      repaid: v.repaid,
      outstanding: v.borrowed - v.repaid,
      mode: v.mode,
      since: v.since
    });
  }
  return result;
}

/** Paise a category owes to all lenders combined. */
export function owedBy(categoryId: string, borrows: OpenBorrow[]): bigint {
  return borrows.filter(b => b.borrowerId === categoryId).reduce((s, b) => s + b.outstanding, 0n);
}

/** Paise `borrowerId` still owes `lenderId` (0 if nothing). */
export function outstandingBetween(borrows: OpenBorrow[], lenderId: string, borrowerId: string): bigint {
  const b = borrows.find(x => x.lenderId === lenderId && x.borrowerId === borrowerId);
  return b && b.outstanding > 0n ? b.outstanding : 0n;
}

/**
 * How much of a requested repayment can actually be made: never more than is owed, never more than
 * the borrower has available (when given), never negative. 0 means "nothing to do".
 */
export function capRepayment(
  borrows: OpenBorrow[],
  lenderId: string,
  borrowerId: string,
  requested: bigint,
  available?: bigint
): bigint {
  let amount = requested;
  const owed = outstandingBetween(borrows, lenderId, borrowerId);
  if (amount > owed) amount = owed;
  if (available !== undefined && amount > available) amount = available;
  return amount > 0n ? amount : 0n;
}

export interface RepaymentStep {
  lenderId: string;
  borrowerId: string;
  amount: bigint;
}

/**
 * Plan repayments for the given modes. `available(borrowerId)` says how much (paise) the borrower
 * can pay back right now; nothing is paid beyond it. Oldest debts are repaid first.
 */
export function planRepayments(
  borrows: OpenBorrow[],
  modes: RepaymentMode[],
  available: (borrowerId: string) => bigint
): RepaymentStep[] {
  const budget = new Map<string, bigint>();
  const steps: RepaymentStep[] = [];
  const due = borrows
    .filter(b => b.outstanding > 0n && modes.includes(b.mode))
    .sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''));
  for (const b of due) {
    if (!budget.has(b.borrowerId)) {
      const a = available(b.borrowerId);
      budget.set(b.borrowerId, a > 0n ? a : 0n);
    }
    const left = budget.get(b.borrowerId)!;
    if (left <= 0n) continue;
    const pay = b.outstanding <= left ? b.outstanding : left;
    budget.set(b.borrowerId, left - pay);
    steps.push({ lenderId: b.lenderId, borrowerId: b.borrowerId, amount: pay });
  }
  return steps;
}
