import { LedgerOperation } from './ledger.js';

/**
 * The ledger is append-only. To undo an entry we append a compensating entry with the same type,
 * account and category but the opposite sign, so every sum (balances, spend, income) nets to zero.
 * The reversal id is derived from the original so it can never be applied twice.
 */
export const REVERSAL_PREFIX = 'op-rev-';

export function reversalId(originalId: string): string {
  return `${REVERSAL_PREFIX}${originalId}`;
}

export function isReversal(op: { id: string }): boolean {
  return op.id.startsWith(REVERSAL_PREFIX);
}

export function createReversal<T extends LedgerOperation>(original: T, date: Date = new Date()): T {
  if (isReversal(original)) {
    throw new Error('A reversal cannot itself be reversed');
  }
  return {
    ...original,
    id: reversalId(original.id),
    amount: -original.amount,
    date,
  };
}

/** Ids of entries that already have a reversal in the ledger. */
export function reversedIds(ledger: { id: string }[]): Set<string> {
  const out = new Set<string>();
  for (const op of ledger) {
    if (isReversal(op)) out.add(op.id.slice(REVERSAL_PREFIX.length));
  }
  return out;
}
