'use client';

import React, { useMemo, useState } from 'react';
import { Bell, X, ChevronRight } from 'lucide-react';
import { nextDueDate, daysUntil, openBorrows } from '@repo/module-budget';
import { formatINR } from '@repo/shared';
import { useAppStore, AlertPrefs, DEFAULT_ALERT_PREFS, SETTING_ALERTS } from '../app/store';
import { categoryMoney } from './categoryShares';
import { categoryName } from './categoryPath';
import { Toggle } from './ui/ScreenHeader';
import { Sheet } from './ui/Sheet';

export interface HomeAlert {
  key: string;
  text: string;
  action: string;
  kind: 'almost' | 'over' | 'bill' | 'repay';
  categoryId?: string;
}

const ALERT_DEFS: Array<{ key: keyof AlertPrefs; title: string; sub: string }> = [
  { key: 'almostUsedUp', title: 'Category almost used up', sub: 'When 90% is spent' },
  { key: 'overspent', title: 'Category overspent', sub: 'With a one-tap fix' },
  { key: 'billsDue', title: 'Bill coming up', sub: '2 days before it is due' },
  { key: 'repaymentDue', title: 'Repayment due', sub: 'Money borrowed between categories' }
];

/** Alerts worth showing right now, most urgent first. Pure function of the store. */
export function useHomeAlerts(): HomeAlert[] {
  const { categories, ledger, accounts, scheduledSpends, borrowRecords, incomeSources, getAlertPrefs, settings } = useAppStore();
  return useMemo(() => {
    const prefs = getAlertPrefs();
    const out: HomeAlert[] = [];
    const money = categoryMoney(categories, ledger, new Set(accounts.map(a => a.id)));
    for (const [id, m] of money.byId) {
      if (prefs.overspent && m.available < -0.004) {
        out.push({ key: `over-${id}`, kind: 'over', categoryId: id, text: `${m.name} is ${formatINR(BigInt(Math.round(-m.available * 100)))} over`, action: 'Fix' });
      } else if (prefs.almostUsedUp && m.allocated > 0 && m.spent / m.allocated >= 0.9 && m.available >= 0) {
        out.push({ key: `almost-${id}`, kind: 'almost', categoryId: id, text: `${m.name} is ${Math.min(100, Math.round((m.spent / m.allocated) * 100))}% spent`, action: 'View' });
      }
    }
    if (prefs.billsDue) {
      for (const s of scheduledSpends) {
        const next = nextDueDate({ frequency: s.frequency, dueDay: s.dueDay, lastPaidDate: s.lastPaidDate, startDate: s.startDate });
        if (!next) continue;
        const d = daysUntil(next);
        if (d <= 2) out.push({ key: `bill-${s.id}-${next.toISOString().slice(0, 10)}`, kind: 'bill', text: d < 0 ? `${s.name} is overdue` : d === 0 ? `${s.name} is due today` : `${s.name} due in ${d} day${d === 1 ? '' : 's'}`, action: 'Pay' });
      }
    }
    if (prefs.repaymentDue) {
      const open = openBorrows(ledger, borrowRecords).filter(b => b.outstanding > 0n);
      const payday = incomeSources
        .filter(s => s.isActive && s.frequency !== 'ONE_TIME')
        .map(s => nextDueDate({ frequency: s.frequency, dueDay: s.dayOfMonth ?? 1 }))
        .filter((x): x is Date => !!x)
        .sort((a, b) => a.getTime() - b.getTime())[0];
      for (const b of open) {
        const stale = b.mode === 'manual' && b.since && daysUntil(new Date(b.since)) <= -30;
        const autoSoon = b.mode === 'auto' && payday && daysUntil(payday) <= 2;
        if (stale || autoSoon) {
          out.push({ key: `repay-${b.lenderId}-${b.borrowerId}`, kind: 'repay', text: `${categoryName(categories, b.borrowerId)} owes ${categoryName(categories, b.lenderId)} ${formatINR(b.outstanding)}`, action: 'Repay' });
        }
      }
    }
    const rank = { over: 0, bill: 1, repay: 2, almost: 3 } as const;
    return out.sort((a, b) => rank[a.kind] - rank[b.kind]);
    // settings is a dependency because alert prefs live there.
  }, [categories, ledger, accounts, scheduledSpends, borrowRecords, incomeSources, getAlertPrefs, settings]);
}

/** Thin strip at the bottom of Home. Dismissed alerts stay hidden for this session. */
export function AlertStrip({ onAction }: { onAction: (alert: HomeAlert) => void }) {
  const alerts = useHomeAlerts();
  const [dismissed, setDismissed] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try { return new Set(JSON.parse(sessionStorage.getItem('richingness_dismissed_alerts') || '[]')); } catch { return new Set(); }
  });
  const visible = alerts.filter(a => !dismissed.has(a.key));
  if (visible.length === 0) return null;
  const top = visible[0];
  const dismiss = () => {
    const next = new Set(dismissed);
    next.add(top.key);
    setDismissed(next);
    try { sessionStorage.setItem('richingness_dismissed_alerts', JSON.stringify([...next])); } catch { /* ignore */ }
  };
  return (
    <div role="status" aria-live="polite" className={`rounded-xl border px-3 py-2.5 flex items-center gap-2 text-sm bg-surface shadow-lg shadow-black/30 ${top.kind === 'over' ? 'border-danger/50' : 'border-accent/50'}`}>
      <Bell className={`w-4 h-4 shrink-0 ${top.kind === 'over' ? 'text-danger' : 'text-alert'}`} />
      <span className="flex-1 min-w-0 truncate text-fg">{top.text}{visible.length > 1 ? <span className="text-sage"> · +{visible.length - 1} more</span> : null}</span>
      <button type="button" onClick={() => onAction(top)} className="inline-flex items-center gap-0.5 font-semibold text-brand shrink-0">
        {top.action} <ChevronRight className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={dismiss} aria-label="Dismiss alert" className="p-1 text-sage hover:text-fg shrink-0">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function AlertToggles({ value, onChange }: { value: AlertPrefs; onChange: (v: AlertPrefs) => void }) {
  return (
    <ul className="divide-y divide-line rounded-2xl border border-line">
      {ALERT_DEFS.map(d => (
        <li key={d.key} className="flex items-center justify-between gap-3 px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-fg">{d.title}</p>
            <p className="text-xs text-sage">{d.sub}</p>
          </div>
          <Toggle on={value[d.key]} onChange={v => onChange({ ...value, [d.key]: v })} label={d.title} />
        </li>
      ))}
    </ul>
  );
}

/** Setup 4 of 4 · Alerts — "Only nudge me when it matters". */
export function AlertsSetupSheet({ onDone, stepLabel = 'Step 4 of 4 · Alerts' }: { onDone: () => void; stepLabel?: string }) {
  const { setSetting, getAlertPrefs } = useAppStore();
  const [prefs, setPrefs] = useState<AlertPrefs>(() => ({ ...DEFAULT_ALERT_PREFS, ...getAlertPrefs() }));
  const finish = async () => {
    await setSetting(SETTING_ALERTS, prefs);
    onDone();
  };
  return (
    <Sheet title="Only nudge me when it matters" onClose={() => void finish()} footer={
      <button type="button" onClick={() => void finish()} className="btn btn-primary w-full">Finish setup</button>
    }>
      <p className="eyebrow mb-1">{stepLabel}</p>
      <p className="text-sm text-sage mb-4">Alerts show as a thin strip at the bottom of Home and go away once handled.</p>
      <AlertToggles value={prefs} onChange={setPrefs} />
      <p className="eyebrow mt-5 mb-2">How it looks on Home</p>
      <div className="rounded-xl border bg-accent/10 border-accent/30 px-3 py-2.5 flex items-center gap-2 text-sm" aria-hidden="true">
        <Bell className="w-4 h-4 text-alert" />
        <span className="flex-1 text-fg">Groceries is 90% spent</span>
        <span className="font-semibold text-brand">View ›</span>
        <X className="w-4 h-4 text-sage" />
      </div>
    </Sheet>
  );
}
