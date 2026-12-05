'use client';

import React, { useMemo, useState } from 'react';
import { History as HistoryIcon, Search, X, Undo2 } from 'lucide-react';
import { LedgerOperation, reversedIds, isReversal } from '@repo/module-finance';
import { formatINR } from '@repo/shared';
import { useAppStore } from '../../app/store';
import { MonthSelect } from '../MonthSelect';
import { monthRange, monthLabel as fmtMonth, opTime } from '../month';
import { categoryPath, categoryName } from '../categoryPath';
import { Sheet } from '../ui/Sheet';
import { Toast } from '../ui/Toast';
import { EmptyState, LoadingRows } from '../ui/ScreenHeader';

type Filter = 'All' | 'Spends' | 'Income' | 'Transfers' | 'Internal';
type Op = LedgerOperation & { note?: string | null };

const FILTERS: Filter[] = ['All', 'Spends', 'Income', 'Transfers', 'Internal'];

function prevMonthKey(key: string) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function matchesFilter(op: Op, f: Filter) {
  switch (f) {
    case 'Spends': return op.type === 'EXPENSE';
    case 'Income': return op.type === 'INCOME';
    case 'Transfers': return op.type === 'TRANSFER_OUT' || op.type === 'TRANSFER_IN';
    case 'Internal': return op.type === 'ADJUSTMENT';
    default: return op.type !== 'ADJUSTMENT';
  }
}

export function HistoryScreen({ viewMonth, setViewMonth, monthOptions }: {
  viewMonth: string;
  setViewMonth: (m: string) => void;
  monthOptions: string[];
}) {
  const { ledger, accounts, categories, historyAccountFilter, setHistoryAccountFilter, reverseTransaction, storeReady } = useAppStore();
  const [filter, setFilter] = useState<Filter>('All');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<Op | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const liveIds = useMemo(() => new Set(accounts.map(a => a.id)), [accounts]);
  const reversed = useMemo(() => reversedIds(ledger), [ledger]);
  const { start, end } = monthRange(viewMonth);
  const prev = monthRange(prevMonthKey(viewMonth));
  const inRange = (op: Op, s: number, e: number) => {
    const t = opTime(op.date);
    return t >= s && t < e && (op.type === 'ADJUSTMENT' || !op.accountId || liveIds.has(op.accountId));
  };

  const monthOps = (ledger as Op[]).filter(op => inRange(op, start, end));
  const sum = (ops: Op[], type: string) => ops.filter(o => o.type === type).reduce((s, o) => s + o.amount, 0n);
  const income = sum(monthOps, 'INCOME');
  const expense = sum(monthOps, 'EXPENSE');
  const saved = income - expense;

  // Where it went: top base categories by spend, vs last month.
  const spendByBase = (ops: Op[]) => {
    const byId = new Map(categories.map(c => [c.id, c]));
    const baseOf = (id?: string | null) => {
      let c = id ? byId.get(id) : undefined;
      let guard = 0;
      while (c?.parentId && byId.get(c.parentId) && guard++ < 8) c = byId.get(c.parentId);
      return c?.id ?? (id || 'other');
    };
    const out = new Map<string, bigint>();
    for (const o of ops) if (o.type === 'EXPENSE') out.set(baseOf(o.referenceId), (out.get(baseOf(o.referenceId)) ?? 0n) + o.amount);
    return out;
  };
  const nowSpend = spendByBase(monthOps);
  const prevSpend = spendByBase((ledger as Op[]).filter(op => inRange(op, prev.start, prev.end)));
  const topCats = [...nowSpend.entries()].filter(([, v]) => v > 0n).sort((a, b) => (b[1] > a[1] ? 1 : -1)).slice(0, 4);
  const maxCat = topCats[0]?.[1] ?? 1n;

  const q = query.trim().toLowerCase();
  const visible = monthOps
    .filter(op => !historyAccountFilter || op.accountId === historyAccountFilter || op.toAccountId === historyAccountFilter)
    .filter(op => matchesFilter(op, filter))
    .filter(op => {
      if (!q) return true;
      const hay = [op.note, categoryPath(categories, op.referenceId), accounts.find(a => a.id === op.accountId)?.name].join(' ').toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => opTime(b.date) - opTime(a.date));

  const dayKey = (d: Op['date']) => new Date(d).toDateString();
  const todayK = new Date().toDateString();
  const yestK = new Date(Date.now() - 86400000).toDateString();
  const groups: Array<{ label: string; ops: Op[]; net: bigint }> = [];
  for (const op of visible) {
    const k = dayKey(op.date);
    const label = k === todayK ? 'Today' : k === yestK ? 'Yesterday' : new Date(op.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    const signed = op.type === 'INCOME' || op.type === 'TRANSFER_IN' ? op.amount : op.type === 'ADJUSTMENT' ? 0n : -op.amount;
    const last = groups[groups.length - 1];
    if (last && last.label === label) { last.ops.push(op); last.net += signed; }
    else groups.push({ label, ops: [op], net: signed });
  }

  const describe = (op: Op) => {
    const acct = accounts.find(a => a.id === op.accountId)?.name;
    const note = op.note?.trim();
    if (op.type === 'TRANSFER_OUT' || op.type === 'TRANSFER_IN') {
      const other = accounts.find(a => a.id === op.toAccountId)?.name;
      return { title: op.type === 'TRANSFER_OUT' ? `To ${other ?? 'account'}` : `From ${other ?? 'account'}`, sub: [note && note !== 'Transfer' ? note : null, acct].filter(Boolean).join(' · ') };
    }
    if (op.type === 'INCOME') return { title: note || 'Money added', sub: [op.referenceId ? categoryPath(categories, op.referenceId) : 'Split across categories', acct].filter(Boolean).join(' · ') };
    if (op.type === 'ADJUSTMENT') return { title: op.id.includes('move') ? 'Moved between categories' : 'Borrowed / repaid', sub: categoryPath(categories, op.referenceId) };
    return { title: note || categoryName(categories, op.referenceId), sub: [categoryPath(categories, op.referenceId), acct].filter(Boolean).join(' · ') };
  };

  const signedAmount = (op: Op) => {
    if (op.type === 'INCOME' || op.type === 'TRANSFER_IN') return formatINR(op.amount, { sign: op.amount > 0n });
    if (op.type === 'ADJUSTMENT') return formatINR(op.amount, { sign: true });
    return formatINR(-op.amount);
  };

  return (
    <div className="space-y-4">
      <h1 className="text-title font-bold text-fg">History</h1>

      <div className="flex items-center gap-2">
        <MonthSelect value={viewMonth} options={monthOptions} onChange={setViewMonth} />
        {accounts.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none min-w-0">
            {[{ id: null as string | null, name: 'All' }, ...accounts.map(a => ({ id: a.id as string | null, name: a.name }))].map(a => (
              <button key={a.id ?? 'all'} type="button" onClick={() => setHistoryAccountFilter(a.id)}
                className={`h-10 px-3.5 rounded-lg text-label font-medium shrink-0 border transition-colors ${historyAccountFilter === a.id ? 'bg-primary border-primary text-ink' : 'bg-surface border-line text-sage hover:text-fg'}`}>
                {a.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <section aria-label={`Summary for ${fmtMonth(viewMonth)}`} className="rounded-2xl bg-primary text-ink p-4 grid grid-cols-3 divide-x divide-ink/20">
        {[['Income', income], ['Expense', expense], ['Saved', saved]].map(([label, v], i) => (
          <div key={label as string} className={i === 0 ? 'pr-3' : 'px-3'}>
            <p className="text-xs font-medium text-ink/75">{label as string}</p>
            <p className="font-brand text-base font-semibold truncate">{formatINR(v as bigint)}</p>
          </div>
        ))}
      </section>

      {topCats.length > 0 && (
        <section className="card p-4 space-y-2.5">
          <h2 className="text-sm font-semibold text-fg">Where it went <span className="text-sage font-normal">vs {fmtMonth(prevMonthKey(viewMonth)).split(' ')[0]}</span></h2>
          {topCats.map(([id, v]) => {
            const before = prevSpend.get(id) ?? 0n;
            const delta = before > 0n ? Number(((v - before) * 100n) / before) : null;
            return (
              <div key={id} className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span className="text-fg">{categoryName(categories, id)}</span>
                  <span className="text-fg num-display">{formatINR(v)} <span className="text-2xs text-sage">{delta === null ? 'new' : delta === 0 ? 'same' : `${delta > 0 ? '+' : '−'}${Math.abs(delta)}%`}</span></span>
                </div>
                <div className="h-1.5 rounded-full bg-line overflow-hidden"><div className="h-full bg-primary rounded-full" style={{ width: `${Number((v * 100n) / maxCat)}%` }} /></div>
              </div>
            );
          })}
        </section>
      )}

      <div className="flex items-center gap-2 bg-surface rounded-lg h-11 px-3.5 border border-line focus-within:border-primary">
        <Search className="w-4 h-4 text-sage shrink-0" />
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search notes, categories, accounts" aria-label="Search history" className="bg-transparent text-sm text-fg placeholder-sage-dim outline-none w-full min-w-0" />
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="text-sage hover:text-fg"><X className="w-4 h-4" /></button>}
      </div>

      <div className="flex gap-1.5 overflow-x-auto scrollbar-none" role="tablist" aria-label="Filter entries">
        {FILTERS.map(f => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
            className={`h-9 px-3.5 rounded-full text-label font-medium shrink-0 border transition-colors ${filter === f ? 'bg-fg text-canvas border-fg' : 'bg-surface border-line text-sage hover:text-fg'}`}>
            {f}
          </button>
        ))}
      </div>

      {!storeReady ? <LoadingRows rows={4} /> : groups.length === 0 ? (
        <EmptyState icon={<HistoryIcon className="w-5 h-5" />} title={q || filter !== 'All' ? 'No matching entries' : `Nothing in ${fmtMonth(viewMonth)}`} body={q || filter !== 'All' ? 'Try another filter or search.' : 'Money you add and spends you log show up here.'} />
      ) : groups.map(g => (
        <section key={g.label} className="space-y-2">
          <div className="flex justify-between px-0.5">
            <h2 className="eyebrow">{g.label}</h2>
            <span className="text-2xs text-sage num-display">{formatINR(g.net, { sign: true })}</span>
          </div>
          {g.ops.map(op => {
            const d = describe(op);
            const isRev = isReversal(op);
            const wasReversed = reversed.has(op.id);
            return (
              <button key={op.id} type="button" onClick={() => setDetail(op)} className={`card w-full text-left min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-surface-raised ${wasReversed ? 'opacity-60' : ''}`}>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5">
                    <span className="text-body font-medium text-fg truncate">{d.title}</span>
                    {isRev && <span className="text-2xs border border-line rounded px-1 text-sage shrink-0">Reversal</span>}
                    {wasReversed && <span className="text-2xs border border-line rounded px-1 text-sage shrink-0">Reversed</span>}
                  </span>
                  <span className="block text-xs text-sage truncate">{d.sub} · {new Date(op.date).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>
                </span>
                <span className={`font-brand text-base font-semibold shrink-0 ${op.type === 'INCOME' && op.amount > 0n ? 'text-brand' : 'text-fg'}`}>{signedAmount(op)}</span>
              </button>
            );
          })}
        </section>
      ))}

      <p className="text-2xs text-sage-dim text-center pt-2">Entries are permanent. A fix adds a reversing entry.</p>

      {detail && (() => {
        const d = describe(detail);
        const canReverse = !isReversal(detail) && !reversed.has(detail.id) && detail.type !== 'ADJUSTMENT';
        return (
          <Sheet title={d.title} onClose={() => setDetail(null)} footer={canReverse ? (
            <button type="button" className="btn btn-outline w-full" onClick={async () => {
              await reverseTransaction(detail.id);
              setDetail(null);
              setToast('Reversed — a compensating entry was added');
              setTimeout(() => setToast(null), 2600);
            }}>
              <Undo2 className="w-4 h-4" /> Reverse this entry
            </button>
          ) : undefined}>
            <dl className="text-sm space-y-2">
              <div className="flex justify-between gap-4"><dt className="text-sage">Amount</dt><dd className="text-fg num-display">{signedAmount(detail)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-sage">When</dt><dd className="text-fg">{new Date(detail.date).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-sage">Details</dt><dd className="text-fg text-right">{d.sub || '—'}</dd></div>
              {!canReverse && <p className="text-xs text-sage pt-2">{isReversal(detail) ? 'This entry reverses an earlier one.' : reversed.has(detail.id) ? 'This entry has already been reversed.' : 'Moves between categories are undone from Borrowed & repayments.'}</p>}
            </dl>
          </Sheet>
        );
      })()}
      <Toast message={toast} />
    </div>
  );
}
