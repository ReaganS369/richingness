'use client';

import React, { useMemo, useState } from 'react';
import { RepaymentMode } from '@repo/module-budget';
import { formatINR } from '@repo/shared';
import { useAppStore } from '../app/store';
import { Sheet } from './ui/Sheet';
import { Toggle } from './ui/ScreenHeader';
import { PlanPicker } from './screens/BorrowedScreen';
import { recoverySources } from './categoryShares';
import { categoryPath, PRIORITY_LABEL } from './categoryPath';

/**
 * Smart Recovery: a category is short. Pick where the money comes from — borrow it (repayable,
 * with a plan) or move it for good (one-off). Low-priority categories are suggested first.
 */
export function SmartRecoverySheet({ categoryId, name, deficit, onClose, onDone }: {
  categoryId: string;
  name: string;
  deficit: bigint;
  onClose: () => void;
  onDone?: (message: string) => void;
}) {
  const { categories, ledger, accounts, borrowFromCategory, recordRecovery } = useAppStore();
  const sources = useMemo(
    () => recoverySources(categories, ledger, new Set(accounts.map(a => a.id)), categoryId)
      .filter(s => s.availableBalance > 0n)
      // Lowest priority (highest number) and most spare money first.
      .sort((a, b) => (b.priority - a.priority) || (b.availableBalance > a.availableBalance ? 1 : -1))
      .slice(0, 5),
    [categories, ledger, accounts, categoryId]
  );
  const [pick, setPick] = useState<string | null>(sources[0]?.categoryId ?? null);
  const [repayable, setRepayable] = useState(true);
  const [mode, setMode] = useState<RepaymentMode>('auto');
  const [busy, setBusy] = useState(false);

  const src = sources.find(s => s.categoryId === pick) ?? null;
  const amount = src ? (src.availableBalance < deficit ? src.availableBalance : deficit) : 0n;
  const accountId = accounts[0]?.id;

  const apply = async () => {
    if (!src || !accountId || amount <= 0n) return;
    setBusy(true);
    try {
      await borrowFromCategory(src.categoryId, categoryId, amount, accountId, {
        kind: repayable ? 'borrow' : 'move',
        mode: repayable ? mode : undefined,
        source: 'smart-recovery'
      });
      await recordRecovery({
        categoryId,
        deficit,
        resolution: repayable ? 'borrow' : 'move',
        sourceCategoryId: src.categoryId,
        amount,
        mode: repayable ? mode : undefined
      });
      onDone?.(`${formatINR(amount)} ${repayable ? 'borrowed' : 'moved'} from ${src.name} to ${name}`);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Smart Recovery" onClose={onClose} footer={
      <button type="button" onClick={apply} disabled={busy || !src || amount <= 0n || !accountId} className="btn btn-primary w-full">
        {busy ? 'Working…' : !src ? 'Nothing to cover from' : `${repayable ? 'Borrow' : 'Move'} ${formatINR(amount)}`}
      </button>
    }>
      <div className="space-y-4">
        <div>
          <p className="font-display font-semibold text-fg text-lg">{name} is {formatINR(deficit)} over</p>
          <p className="text-sm text-sage">It happens. Pick where the money comes from.</p>
        </div>

        {sources.length === 0 ? (
          <p className="text-sm text-sage card p-4">No other category has money spare right now. Add income or lower another category&apos;s plan.</p>
        ) : (
          <div className="space-y-2" role="radiogroup" aria-label="Cover from">
            {sources.map(s => {
              const on = s.categoryId === pick;
              return (
                <button
                  key={s.categoryId}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setPick(s.categoryId)}
                  className={`w-full text-left rounded-xl border p-3 flex items-center justify-between gap-3 transition-colors ${on ? 'border-primary bg-primary/10' : 'border-line hover:border-sage-dim'}`}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-fg truncate">{repayable ? 'Borrow from' : 'Move from'} {s.name}</span>
                    <span className="block text-xs text-sage truncate">{categoryPath(categories, s.categoryId)} · {formatINR(s.availableBalance)} spare · {(PRIORITY_LABEL[s.priority] ?? 'Medium').toLowerCase()} priority</span>
                  </span>
                  <span className="text-2xs font-semibold border border-line rounded px-1.5 py-0.5 text-sage shrink-0">{repayable ? 'REPAYABLE' : 'ONE-OFF'}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-fg">Pay {src?.name ?? 'it'} back</p>
            <p className="text-xs text-sage">Off = a one-off move that never needs repaying.</p>
          </div>
          <Toggle on={repayable} onChange={setRepayable} label="Make this repayable" />
        </div>

        {repayable && <PlanPicker value={mode} onChange={setMode} />}

        {src && amount > 0n && (
          <div className="rounded-xl bg-canvas border border-line p-3 text-sm space-y-1">
            <div className="flex justify-between"><span className="text-sage">{name}</span><span className="text-fg num-display">−{formatINR(deficit)} → {formatINR(amount - deficit)}</span></div>
            <div className="flex justify-between"><span className="text-sage">{src.name}</span><span className="text-fg num-display">{formatINR(src.availableBalance)} → {formatINR(src.availableBalance - amount)}</span></div>
            {amount < deficit && <p className="text-2xs text-alert pt-1">{src.name} can cover {formatINR(amount)}; the rest stays over.</p>}
          </div>
        )}
      </div>
    </Sheet>
  );
}
