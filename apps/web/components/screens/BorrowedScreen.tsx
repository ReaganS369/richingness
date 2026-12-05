'use client';

import React, { useMemo, useState } from 'react';
import { HandCoins, ArrowLeftRight } from 'lucide-react';
import { openBorrows, borrowHistory, nextDueDate, OpenBorrow, RepaymentMode } from '@repo/module-budget';
import { formatINR, paiseToInput } from '@repo/shared';
import { useAppStore, rupeesToPaise } from '../../app/store';
import { ScreenHeader, EmptyState, LoadingRows } from '../ui/ScreenHeader';
import { Sheet } from '../ui/Sheet';
import { Toast } from '../ui/Toast';
import { categoryName, availablePaise } from '../categoryPath';

export const MODE_COPY: Record<RepaymentMode, { label: string; note: string }> = {
  auto: { label: 'Automatic', note: 'Comes back from your next income, before anything else.' },
  flexible: { label: 'Flexible', note: 'Paid back when the borrowing category ends a month with money spare.' },
  manual: { label: 'Manual', note: 'You decide when. It stays on your Borrowed list.' }
};

const fmtMonth = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { month: 'short' }) : '');
const fmtDay = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export function BorrowedScreen({ onBack }: { onBack: () => void }) {
  const { ledger, borrowRecords, categories, accounts, incomeSources, storeReady, repayBorrow, changeBorrowPlan } = useAppStore();
  const [sheet, setSheet] = useState<null | { kind: 'repay' | 'plan'; borrow: OpenBorrow }>(null);
  const [toast, setToast] = useState<string | null>(null);
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2600); };

  const all = useMemo(() => openBorrows(ledger, borrowRecords), [ledger, borrowRecords]);
  const open = all.filter(b => b.outstanding > 0n);
  const settled = all.filter(b => b.outstanding === 0n && b.borrowed > 0n);
  const history = useMemo(() => borrowHistory(ledger, borrowRecords).reverse(), [ledger, borrowRecords]);
  const moves = history.filter(h => h.kind === 'move');
  const totalOwed = open.reduce((s, b) => s + b.outstanding, 0n);
  const available = useMemo(() => availablePaise(categories, ledger, accounts.map(a => a.id)), [categories, ledger, accounts]);

  const nextPayday = useMemo(() => {
    const dates = incomeSources
      .filter(s => s.isActive && s.frequency !== 'ONE_TIME')
      .map(s => nextDueDate({ frequency: s.frequency, dueDay: s.dayOfMonth ?? 1 }))
      .filter((d): d is Date => !!d)
      .sort((a, b) => a.getTime() - b.getTime());
    return dates[0] ?? null;
  }, [incomeSources]);
  const monthEnd = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
  const nextRepayment = open.some(b => b.mode === 'auto') && nextPayday
    ? fmtDay(nextPayday)
    : open.some(b => b.mode === 'flexible') ? fmtDay(monthEnd) : open.length ? 'When you choose' : '—';

  const planText = (b: OpenBorrow) => {
    const base = MODE_COPY[b.mode].label;
    if (b.mode === 'auto') return `${base} · ${nextPayday ? `from ${fmtDay(nextPayday)} income` : 'from your next income'}`;
    if (b.mode === 'flexible') return `${base} · since ${fmtMonth(b.since)}${b.repaid > 0n ? ` · ${formatINR(b.repaid)} of ${formatINR(b.borrowed)} repaid` : ''}`;
    return `${base}${b.repaid > 0n ? ` · ${formatINR(b.repaid)} of ${formatINR(b.borrowed)} repaid` : ''}`;
  };

  return (
    <div className="space-y-4">
      <ScreenHeader backLabel="Settings" onBack={onBack} title="Borrowed & repayments" />

      <section className="card p-4 grid grid-cols-2 gap-3">
        <div>
          <p className="text-xs text-sage">Categories owe</p>
          <p className="num-display text-2xl font-semibold text-fg">{formatINR(totalOwed)}</p>
        </div>
        <div>
          <p className="text-xs text-sage">Next repayment</p>
          <p className="text-lg font-semibold text-fg mt-1">{nextRepayment}</p>
        </div>
      </section>

      {!storeReady ? <LoadingRows /> : (
        <>
          <section className="space-y-2">
            <h2 className="eyebrow">Open</h2>
            {open.length === 0 ? (
              <EmptyState
                icon={<HandCoins className="w-5 h-5" />}
                title="Nothing borrowed"
                body="When a category runs short, Smart Recovery can borrow from another one. It shows up here until it's paid back."
              />
            ) : open.map(b => {
              const pct = b.borrowed > 0n ? Number((b.repaid * 100n) / b.borrowed) : 0;
              return (
                <article key={`${b.lenderId}-${b.borrowerId}`} className="card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-fg text-sm">{categoryName(categories, b.borrowerId)} ← {categoryName(categories, b.lenderId)}</p>
                      <p className="text-xs text-sage mt-0.5">{planText(b)}</p>
                    </div>
                    <p className="num-display font-semibold text-fg shrink-0">{formatINR(b.outstanding)}</p>
                  </div>
                  <div className="h-1.5 rounded-full bg-line overflow-hidden" aria-hidden="true">
                    <div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-primary btn-sm flex-1" onClick={() => setSheet({ kind: 'repay', borrow: b })}>Repay now</button>
                    <button type="button" className="btn btn-outline btn-sm flex-1" onClick={() => setSheet({ kind: 'plan', borrow: b })}>Change plan</button>
                  </div>
                </article>
              );
            })}
          </section>

          {(settled.length > 0 || moves.length > 0) && (
            <section className="space-y-2">
              <h2 className="eyebrow">Settled</h2>
              <ul className="card divide-y divide-line">
                {settled.map(b => (
                  <li key={`s-${b.lenderId}-${b.borrowerId}`} className="px-4 py-3 flex items-center justify-between text-sm">
                    <span className="text-fg">{categoryName(categories, b.borrowerId)} ← {categoryName(categories, b.lenderId)}</span>
                    <span className="text-sage">{formatINR(b.borrowed)} · {fmtMonth(b.since)}</span>
                  </li>
                ))}
                {moves.slice(0, 10).map(m => (
                  <li key={`m-${m.id}`} className="px-4 py-3 flex items-center justify-between text-sm">
                    <span className="text-fg">{categoryName(categories, m.toCategoryId)} ← {categoryName(categories, m.fromCategoryId)} <span className="text-2xs text-sage">· one-off move</span></span>
                    <span className="text-sage">{formatINR(m.amount)} · {fmtMonth(m.date)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {history.length > 0 && (
            <section className="space-y-2">
              <h2 className="eyebrow">History</h2>
              <ul className="card divide-y divide-line">
                {history.slice(0, 30).map(h => (
                  <li key={h.id} className="px-4 py-2.5 flex items-center gap-3 text-sm">
                    <ArrowLeftRight className="w-4 h-4 text-sage shrink-0" />
                    <span className="flex-1 min-w-0 truncate text-fg">
                      {h.kind === 'repayment' ? 'Repaid' : h.kind === 'move' ? 'Moved' : 'Borrowed'} · {categoryName(categories, h.fromCategoryId)} → {categoryName(categories, h.toCategoryId)}
                    </span>
                    <span className="text-sage shrink-0">{formatINR(h.amount)}</span>
                    <span className="text-2xs text-sage-dim shrink-0 w-12 text-right">{h.date ? fmtDay(new Date(h.date)) : ''}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {sheet?.kind === 'repay' && (
        <RepaySheet
          borrow={sheet.borrow}
          canPay={available(sheet.borrow.borrowerId)}
          borrowerName={categoryName(categories, sheet.borrow.borrowerId)}
          lenderName={categoryName(categories, sheet.borrow.lenderId)}
          onClose={() => setSheet(null)}
          onConfirm={async amount => {
            if (accounts.length === 0) { flash('Add an account first.'); return; }
            await repayBorrow(sheet.borrow.lenderId, sheet.borrow.borrowerId, amount, 'manual');
            setSheet(null);
            flash(`Paid back ${formatINR(amount)} to ${categoryName(categories, sheet.borrow.lenderId)}`);
          }}
        />
      )}
      {sheet?.kind === 'plan' && (
        <PlanSheet
          current={sheet.borrow.mode}
          onClose={() => setSheet(null)}
          onSave={async mode => {
            await changeBorrowPlan(sheet.borrow.lenderId, sheet.borrow.borrowerId, mode);
            setSheet(null);
            flash(`Plan changed to ${MODE_COPY[mode].label}`);
          }}
        />
      )}
      <Toast message={toast} />
    </div>
  );
}

function RepaySheet({ borrow, canPay, borrowerName, lenderName, onClose, onConfirm }: {
  borrow: OpenBorrow; canPay: bigint; borrowerName: string; lenderName: string;
  onClose: () => void; onConfirm: (amount: bigint) => Promise<void>;
}) {
  const max = canPay < borrow.outstanding ? (canPay > 0n ? canPay : 0n) : borrow.outstanding;
  const [amount, setAmount] = useState(paiseToInput(max));
  const [busy, setBusy] = useState(false);
  const paise = rupeesToPaise(amount);
  const tooMuch = paise > max;
  return (
    <Sheet title={`Repay ${lenderName}`} onClose={onClose} footer={
      <button type="button" disabled={busy || paise <= 0n || tooMuch} onClick={async () => { setBusy(true); try { await onConfirm(paise); } finally { setBusy(false); } }} className="btn btn-primary w-full">
        {busy ? 'Repaying…' : max <= 0n ? 'Nothing to repay with yet' : `Repay ${formatINR(paise > 0n ? paise : 0n)}`}
      </button>
    }>
      <p className="text-sm text-sage mb-3">{borrowerName} owes {formatINR(borrow.outstanding)} and has {formatINR(canPay > 0n ? canPay : 0n)} available.</p>
      <label htmlFor="repay-amount" className="field-label mb-1.5">Amount (₹)</label>
      <input id="repay-amount" className="field no-spin text-lg" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
      {tooMuch && <p role="alert" className="text-xs text-danger mt-2">You can repay up to {formatINR(max)} right now.</p>}
    </Sheet>
  );
}

export function PlanPicker({ value, onChange }: { value: RepaymentMode; onChange: (m: RepaymentMode) => void }) {
  return (
    <div className="space-y-2" role="radiogroup" aria-label="Repayment plan">
      {(Object.keys(MODE_COPY) as RepaymentMode[]).map(m => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={value === m}
          onClick={() => onChange(m)}
          className={`w-full text-left rounded-xl border p-3 transition-colors ${value === m ? 'border-primary bg-primary/10' : 'border-line hover:border-sage-dim'}`}
        >
          <p className="font-semibold text-sm text-fg">{MODE_COPY[m].label}</p>
          <p className="text-xs text-sage mt-0.5">{MODE_COPY[m].note}</p>
        </button>
      ))}
    </div>
  );
}

function PlanSheet({ current, onClose, onSave }: { current: RepaymentMode; onClose: () => void; onSave: (m: RepaymentMode) => Promise<void> }) {
  const [mode, setMode] = useState<RepaymentMode>(current);
  return (
    <Sheet title="Repayment plan" onClose={onClose} footer={
      <button type="button" onClick={() => void onSave(mode)} className="btn btn-primary w-full">Save plan</button>
    }>
      <PlanPicker value={mode} onChange={setMode} />
    </Sheet>
  );
}
