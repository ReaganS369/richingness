/**
 * How much of the money pool each category gets, in percent.
 *
 * Categories store their share in `budgetAmount` as basis points (percent × 100).
 * Until the user sets any shares, the pool is split evenly across their categories,
 * so a single category gets 100% instead of showing ₹0.
 * The Default Category is never part of the split — it only holds money parked there on purpose.
 */
export function isDefaultCategory(c: { id: string; name: string }) {
  return c.id === 'cat-default' || c.id === 'cat-default-buffer' || c.name.toLowerCase().includes('default');
}

/** Base (top-level) categories are the only ones that share the pool and borrow from each other.
 *  Sub-categories just split their base category's money. */
export function isBaseCategory(c: { parentId?: string | null }) {
  return !c.parentId;
}

export function categoryShares<T extends { id: string; name: string; parentId?: string | null; budgetAmount?: bigint | number | string | null }>(
  categories: T[]
): Map<string, number> {
  const own = categories.filter((c) => !isDefaultCategory(c) && isBaseCategory(c));
  // Shares are stored in basis points; keep the decimals.
  const explicit = own.map((c) => {
    const bp = Number(c.budgetAmount ?? 0);
    return bp > 0 ? bp / 100 : 0;
  });
  const total = explicit.reduce((sum, p) => sum + p, 0);
  const even = own.length > 0 ? 100 / own.length : 0;

  // Scale set shares so they always add up to exactly 100% — otherwise part of the money would
  // belong to no category (under 100%) or be counted twice (over 100%).
  const shares = new Map<string, number>();
  own.forEach((c, i) => shares.set(c.id, total > 0 ? (explicit[i] / total) * 100 : even));
  return shares;
}

/** True for any ledger reference that points at the Default Category. */
export function isDefaultRef(ref?: string | null) {
  return !!ref && (ref === 'cat-default' || ref === 'cat-default-buffer' || ref.toLowerCase().includes('default'));
}

type MoneyOp = {
  type: string;
  amount: bigint;
  referenceId?: string | null;
  accountId?: string;
  date?: Date | string | number | null;
};

/**
 * Borrow / repay moves (ADJUSTMENT) are book-keeping between categories, not money in an account,
 * so they always count — deleting the account they were tagged with must not undo them.
 */
export function countsForMoney(op: { type: string; accountId?: string }, liveAccountIds?: Set<string>) {
  return op.type === 'ADJUSTMENT' || !liveAccountIds || !op.accountId || liveAccountIds.has(op.accountId);
}

/**
 * Single source of truth for how much each category has — used by the Home cards and the spend popup.
 * Money "split" into categories = income not parked in Default, shared by each category's share.
 * Available = share of that income + money borrowed in − money lent out − money spent.
 * The Default Category borrows and lends like any other base category. Only live accounts count.
 */
export function categoryMoney<C extends { id: string; name: string; parentId?: string | null; budgetAmount?: bigint | number | string | null }>(
  categories: C[],
  ledger: MoneyOp[],
  liveAccountIds?: Set<string>,
  upTo: number = Infinity
) {
  const ops = ledger.filter(op =>
    countsForMoney(op, liveAccountIds) &&
    (upTo === Infinity || new Date(op.date ?? 0).getTime() < upTo)
  );
  // All money math in paise (bigint); the rupee numbers are derived from it for display.
  const sumPaise = (list: MoneyOp[]) => list.reduce((s, op) => s + op.amount, 0n);
  const rupees = (p: bigint) => Number(p) / 100;

  // Income aimed at one specific category goes only to that category; everything else (not Default) is split.
  const categoryIds = new Set(categories.map(c => c.id));
  const isDirect = (op: MoneyOp) => !!op.referenceId && categoryIds.has(op.referenceId) && !isDefaultRef(op.referenceId);
  const poolPaise = sumPaise(ops.filter(op => op.type === 'INCOME' && !isDefaultRef(op.referenceId) && !isDirect(op)));
  const shares = categoryShares(categories);

  const byId = new Map<string, {
    name: string; allocated: number; spent: number; borrowed: number; available: number;
    allocatedPaise: bigint; spentPaise: bigint; borrowedPaise: bigint; availablePaise: bigint;
  }>();
  for (const c of categories) {
    if (isDefaultCategory(c) || !isBaseCategory(c)) continue;
    const borrowedPaise = sumPaise(ops.filter(op => op.type === 'ADJUSTMENT' && op.referenceId === c.id));
    const directPaise = sumPaise(ops.filter(op => op.type === 'INCOME' && op.referenceId === c.id));
    // Share is a percentage (float); the split is rounded to whole paise once.
    const sharePaise = BigInt(Math.round((Number(poolPaise) * (shares.get(c.id) ?? 0)) / 100));
    const allocatedPaise = sharePaise + directPaise + borrowedPaise;
    const spentPaise = sumPaise(ops.filter(op => op.type === 'EXPENSE' && op.referenceId === c.id));
    const availablePaise = allocatedPaise - spentPaise;
    byId.set(c.id, {
      name: c.name,
      allocated: rupees(allocatedPaise),
      spent: rupees(spentPaise),
      borrowed: rupees(borrowedPaise),
      available: rupees(availablePaise),
      allocatedPaise, spentPaise, borrowedPaise, availablePaise
    });
  }

  const defaultInPaise = sumPaise(ops.filter(op => op.type === 'INCOME' && isDefaultRef(op.referenceId)));
  const defaultSpentPaise = sumPaise(ops.filter(op => op.type === 'EXPENSE' && isDefaultRef(op.referenceId)));
  const defaultBorrowedPaise = sumPaise(ops.filter(op => op.type === 'ADJUSTMENT' && isDefaultRef(op.referenceId)));
  const defaultAvailablePaise = defaultInPaise + defaultBorrowedPaise - defaultSpentPaise;

  return {
    byId,
    defaultAvailable: rupees(defaultAvailablePaise),
    defaultBorrowed: rupees(defaultBorrowedPaise),
    defaultIn: rupees(defaultInPaise),
    defaultSpent: rupees(defaultSpentPaise),
    defaultAvailablePaise,
    defaultBorrowedPaise,
    defaultInPaise,
    defaultSpentPaise
  };
}

/**
 * Categories that can lend to `targetId`, with what they really have (in paise) — the same numbers as the Home cards.
 * Only base categories lend; the Default Category lends like any other base category.
 */
export function recoverySources<C extends { id: string; name: string; parentId?: string | null; priority?: number; budgetAmount?: bigint | number | string | null }>(
  categories: C[],
  ledger: MoneyOp[],
  liveAccountIds: Set<string> | undefined,
  targetId: string
): { categoryId: string; name: string; availableBalance: bigint; priority: number }[] {
  const money = categoryMoney(categories, ledger, liveAccountIds);
  const sources: { categoryId: string; name: string; availableBalance: bigint; priority: number }[] = [];
  if (!isDefaultRef(targetId) && money.defaultAvailablePaise > 0n) {
    const def = categories.find(isDefaultCategory);
    sources.push({ categoryId: def?.id ?? 'cat-default-buffer', name: 'Default Category', availableBalance: money.defaultAvailablePaise, priority: def?.priority ?? 3 });
  }
  for (const c of categories) {
    const m = money.byId.get(c.id);
    if (!m || c.id === targetId || m.availablePaise <= 0n) continue;
    sources.push({ categoryId: c.id, name: c.name, availableBalance: m.availablePaise, priority: c.priority ?? 3 });
  }
  return sources;
}

/**
 * Assigned / spent per category in paise for the Budget tab tree, from the same numbers as the Home cards.
 * Assigned = share of the money + borrowed − lent. Sub-categories get no share of their own.
 */
export function budgetTreeAmounts<C extends { id: string; name: string; parentId?: string | null; budgetAmount?: bigint | number | string | null }>(
  categories: C[],
  ledger: MoneyOp[],
  liveAccountIds?: Set<string>
) {
  const money = categoryMoney(categories, ledger, liveAccountIds);
  const ops = ledger.filter(op => countsForMoney(op, liveAccountIds));
  const byCat = new Map(categories.map(c => [c.id, c]));
  return {
    assigned: (catId: string): bigint => {
      const c = byCat.get(catId);
      if (c && isDefaultCategory(c)) return money.defaultInPaise + money.defaultBorrowedPaise;
      return money.byId.get(catId)?.allocatedPaise ?? 0n;
    },
    spent: (catId: string): bigint => {
      const c = byCat.get(catId);
      if (c && isDefaultCategory(c)) return money.defaultSpentPaise;
      return ops.filter(op => op.type === 'EXPENSE' && op.referenceId === catId).reduce((s, op) => s + op.amount, 0n);
    },
  };
}
