'use client';

import React, { useMemo, useState } from 'react';
import { ChevronRight, Wallet, FolderTree, LayoutTemplate, CalendarClock, HandCoins, Target, BarChart3, Bell, ShieldCheck } from 'lucide-react';
import { openBorrows } from '@repo/module-budget';
import { formatINR } from '@repo/shared';
import { useAppStore } from '../app/store';
import { AlertsSetupSheet } from './Alerts';

/** Settings → "Money setup": the wireframe's list of secondary screens, each one tap away. */
export function MoneySetupNav({ onOpenTemplates }: { onOpenTemplates?: () => void }) {
  const { accounts, categories, scheduledSpends, incomeSources, goals, ledger, borrowRecords, setActiveTab, openSettingsAllocations, getAlertPrefs, settings, accountRole } = useAppStore();
  const [showAlerts, setShowAlerts] = useState(false);
  const owed = useMemo(() => openBorrows(ledger, borrowRecords).reduce((s, b) => s + b.outstanding, 0n), [ledger, borrowRecords]);
  const prefs = getAlertPrefs();
  const alertsOn = Object.values(prefs).filter(Boolean).length;
  const template = (settings.budgetTemplate as string | undefined) ?? '';

  const rows: Array<{ id: string; label: string; hint: string; value: string; Icon: React.ComponentType<{ className?: string }>; go: () => void }> = [
    { id: 'accounts', label: 'Accounts', hint: 'Balances, cleared vs pending', value: String(accounts.length), Icon: Wallet, go: () => setActiveTab('accounts') },
    { id: 'categories', label: 'Categories', hint: 'Groups, limits, priority', value: String(categories.filter(c => !c.isHidden).length), Icon: FolderTree, go: () => openSettingsAllocations('global') },
    { id: 'template', label: 'Budget template', hint: 'How new income is split', value: template, Icon: LayoutTemplate, go: () => onOpenTemplates?.() },
    { id: 'recurring', label: 'Bills & recurring', hint: 'Income rules, EMIs, subscriptions', value: String(scheduledSpends.length + incomeSources.length), Icon: CalendarClock, go: () => setActiveTab('recurring') },
    { id: 'borrowed', label: 'Borrowing & repayments', hint: 'Money borrowed between categories', value: owed > 0n ? formatINR(owed) : '', Icon: HandCoins, go: () => setActiveTab('borrowed') },
    { id: 'goals', label: 'Goals', hint: 'Targets and monthly amounts', value: String(goals.length), Icon: Target, go: () => setActiveTab('goals') },
    { id: 'reports', label: 'Reports', hint: 'Where your money went', value: '', Icon: BarChart3, go: () => setActiveTab('reports') },
    { id: 'alerts', label: 'Reminders', hint: 'Bills, limits, repayments', value: alertsOn ? 'On' : 'Off', Icon: Bell, go: () => setShowAlerts(true) },
    ...(accountRole === 'admin' || accountRole === 'support'
      ? [{ id: 'admin', label: 'Admin console', hint: 'Users, templates, announcements, audit', value: accountRole, Icon: ShieldCheck, go: () => { window.location.href = accountRole === 'admin' ? '/admin' : '/admin/support'; } }]
      : [])
  ];

  return (
    <section aria-labelledby="money-setup-heading" className="space-y-2">
      <h3 id="money-setup-heading" className="text-heading font-semibold text-fg">Money setup</h3>
      <ul className="card divide-y divide-line overflow-hidden">
        {rows.map(r => (
          <li key={r.id}>
            <button type="button" onClick={r.go} data-nav={r.id} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-surface-raised transition-colors">
              <span className="w-8 h-8 rounded-lg bg-primary/15 text-brand flex items-center justify-center shrink-0"><r.Icon className="w-4 h-4" /></span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-fg">{r.label}</span>
                <span className="block text-xs text-sage truncate">{r.hint}</span>
              </span>
              {r.value && <span className="text-sm text-sage shrink-0">{r.value}</span>}
              <ChevronRight className="w-4 h-4 text-sage-dim shrink-0" />
            </button>
          </li>
        ))}
      </ul>
      {showAlerts && <AlertsSetupSheet stepLabel="Reminders" onDone={() => setShowAlerts(false)} />}
    </section>
  );
}
