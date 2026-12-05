import { categoryMoney, isDefaultRef } from './categoryShares';

type Cat = { id: string; name: string; parentId?: string | null; budgetAmount?: bigint | number | string | null; priority?: number };

/** "Needs › Food › Groceries" for a category id. */
export function categoryPath(categories: Cat[], id: string | null | undefined): string {
  if (!id) return 'Uncategorised';
  if (isDefaultRef(id)) return 'Default Category';
  const byId = new Map(categories.map(c => [c.id, c]));
  const parts: string[] = [];
  let cur = byId.get(id);
  let guard = 0;
  while (cur && guard++ < 8) {
    parts.unshift(cur.name);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return parts.length ? parts.join(' › ') : 'Deleted category';
}

export function categoryName(categories: Cat[], id: string | null | undefined): string {
  if (!id) return 'Uncategorised';
  if (isDefaultRef(id)) return 'Default Category';
  return categories.find(c => c.id === id)?.name ?? 'Deleted category';
}

/** Paise each base category can spend right now (same numbers as the Home cards). */
export function availablePaise(
  categories: Cat[],
  ledger: Parameters<typeof categoryMoney>[1],
  accountIds: string[]
): (id: string) => bigint {
  const money = categoryMoney(categories, ledger, new Set(accountIds));
  return (id: string) => {
    if (isDefaultRef(id)) return BigInt(Math.round(money.defaultAvailable * 100));
    const m = money.byId.get(id);
    return m ? BigInt(Math.round(m.available * 100)) : 0n;
  };
}

export const PRIORITY_LABEL: Record<number, string> = { 1: 'High', 2: 'High', 3: 'Medium', 4: 'Low', 5: 'Low' };
