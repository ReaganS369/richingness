'use client';

import React, { useMemo, useState } from 'react';
import { CalendarClock, Plus, Trash2, Check, Banknote } from 'lucide-react';
import { nextDueDate, daysUntil, dueWithin } from '@repo/module-budget';
import { formatINR, paiseToInput } from '@repo/shared';
import { useAppStore, IncomeSource, ScheduledSpend, rupeesToPaise } from '../../app/store';
import { ScreenHeader, EmptyState, Segmented, Toggle, LoadingRows } from '../ui/ScreenHeader';
import { Sheet } from '../ui/Sheet';
import { Toast } from '../ui/Toast';
import { categoryPath } from '../categoryPath';
import { isDefaultCategory } from '../categoryShares';

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FREQ_LABEL: Record<string, string> = { MONTHLY: 'monthly', QUARTERLY: 'quarterly', YEARLY: 'yearly', ONE_TIME: 'one-time', WEEKLY: 'weekly', BI_WEEKLY: 'every 2 weeks' };
const KIND_LABEL: Record<string, string> = { BILL: 'Bill', EMI: 'EMI', SUBSCRIPTION: 'Subscription' };

function DateChip({ date }: { date: Date | null }) {
  return (
    <div className="w-12 h-12 rounded-xl border border-line bg-canvas flex flex-col items-center justify-center shrink-0">
      <span className="text-base font-semibold text-fg leading-none">{date ? date.getDate() : '—'}</span>
      <span className="text-2xs text-sage mt-0.5">{date ? MONTH[date.getMonth()] : 'Varies'}</span>
    </div>
  );
}

export function RecurringScreen({ onBack }: { onBack: () => void }) {
  const {
    scheduledSpends, incomeSources, categories, accounts, storeReady,
    payScheduledSpendEarly, deleteScheduledSpend, addScheduledSpend,
    addIncomeSource, updateIncomeSource, deleteIncomeSource, depositFromIncomeSource
  } = useAppStore();
  const [tab, setTab] = useState<'bills' | 'income'>('bills');
  const [sheet, setSheet] = useState<null | { kind: 'bill' } | { kind: 'income'; edit?: IncomeSource } | { kind: 'land'; source: IncomeSource }>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const today = new Date();

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2600); };

  const bills = useMemo(() => scheduledSpends
    .map(s => ({ s, next: nextDueDate({ frequency: s.frequency, dueDay: s.dueDay, lastPaidDate: s.lastPaidDate, startDate: s.startDate }, today) }))
    .sort((a, b) => (a.next?.getTime() ?? Infinity) - (b.next?.getTime() ?? Infinity)), [scheduledSpends]);

  const dueSoon = dueWithin(scheduledSpends.map(s => ({ frequency: s.frequency, dueDay: s.dueDay, lastPaidDate: s.lastPaidDate, startDate: s.startDate, amount: s.amount })), 30, today);

  const accountName = (id: string) => (id === 'GLOBAL' ? 'Main account' : accounts.find(a => a.id === id)?.name ?? 'Main account');

  const payEarly = async (s: ScheduledSpend) => {
    if (accounts.length === 0) { flash('Add an account first.'); return; }
    setBusyId(s.id);
    try {
      await payScheduledSpendEarly(s.id);
      flash(`Paid ${s.name} · ${formatINR(s.amount)}`);
    } finally { setBusyId(null); }
  };

  return (
    <div className="space-y-4">
      <ScreenHeader
        backLabel="Settings"
        onBack={onBack}
        title="Bills & recurring"
        action={
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setSheet(tab === 'bills' ? { kind: 'bill' } : { kind: 'income' })}>
            <Plus className="w-4 h-4" /> Add
          </button>
        }
      />

      <Segmented value={tab} onChange={setTab} options={[['bills', 'Bills & EMIs'], ['income', 'Income']]} />

      <p className="text-sm text-sage">
        {tab === 'bills'
          ? (scheduledSpends.length ? `${formatINR(dueSoon)} due in the next 30 days` : 'Rent, EMIs, subscriptions — anything that repeats.')
          : 'Income rules run when money lands. Paychecks can split into your categories automatically.'}
      </p>

      {!storeReady ? <LoadingRows /> : tab === 'bills' ? (
        bills.length === 0 ? (
          <EmptyState
            icon={<CalendarClock className="w-5 h-5" />}
            title="No bills yet"
            body="Add rent, EMIs and subscriptions to see what's coming and pay early in one tap."
            action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setSheet({ kind: 'bill' })}><Plus className="w-4 h-4" /> Add a bill</button>}
          />
        ) : (
          <ul className="space-y-2">
            {bills.map(({ s, next }) => {
              const days = next ? daysUntil(next, today) : null;
              const paidThisCycle = !!s.lastPaidDate && (!next || days === null || days > 0) && s.status !== 'ACTIVE';
              return (
                <li key={s.id} className="card p-3 flex items-center gap-3">
                  <DateChip date={next} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-fg text-sm truncate">{s.name}</p>
                    <p className="text-xs text-sage truncate">
                      {categoryPath(categories, s.categoryId)} · {FREQ_LABEL[s.frequency]}{s.kind ? ` · ${KIND_LABEL[s.kind]}` : ''}
                    </p>
                    {days !== null && days < 0 && <p className="text-2xs text-danger font-semibold mt-0.5">Overdue by {-days} day{days === -1 ? '' : 's'}</p>}
                    {days !== null && days >= 0 && days <= 3 && <p className="text-2xs text-alert font-semibold mt-0.5">{days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`}</p>}
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="num-display text-sm font-semibold text-fg">{formatINR(s.amount)}</p>
                    {next ? (
                      <button type="button" disabled={busyId === s.id} onClick={() => payEarly(s)} className="text-2xs font-semibold text-brand hover:underline disabled:opacity-50">
                        {busyId === s.id ? 'Paying…' : days !== null && days <= 0 ? 'Pay now' : 'Pay early'}
                      </button>
                    ) : (
                      <span className="text-2xs text-sage inline-flex items-center gap-1"><Check className="w-3 h-3" /> Paid</span>
                    )}
                    {paidThisCycle && next && <p className="text-2xs text-sage">Paid this cycle</p>}
                  </div>
                  <button type="button" aria-label={`Delete ${s.name}`} onClick={() => { void deleteScheduledSpend(s.id); flash(`Removed ${s.name}`); }} className="p-1.5 text-sage-dim hover:text-danger">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )
      ) : (
        incomeSources.length === 0 ? (
          <EmptyState
            icon={<Banknote className="w-5 h-5" />}
            title="No income rules yet"
            body="Tell us when your salary lands and we'll split it into your categories for you."
            action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setSheet({ kind: 'income' })}><Plus className="w-4 h-4" /> Add income</button>}
          />
        ) : (
          <ul className="space-y-2">
            {incomeSources.map(src => {
              const next = src.frequency === 'ONE_TIME' ? null : nextDueDate({ frequency: src.frequency, dueDay: src.dayOfMonth ?? 1 }, today);
              return (
                <li key={src.id} className="card p-3 flex items-center gap-3">
                  <DateChip date={next} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-fg text-sm truncate">{src.name}</p>
                    <p className="text-xs text-sage truncate">
                      {accountName(src.targetAccountId)} · {src.allocationMode === 'SPREAD' ? 'split into categories' : `goes to ${categoryPath(categories, src.targetCategoryId)}`}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="num-display text-sm font-semibold text-fg">{formatINR(src.amount)}</p>
                    <div className="flex gap-2 justify-end">
                      <button type="button" className="text-2xs font-semibold text-brand hover:underline" onClick={() => setSheet({ kind: 'land', source: src })}>Money landed</button>
                      <button type="button" className="text-2xs font-semibold text-sage hover:text-fg" onClick={() => setSheet({ kind: 'income', edit: src })}>Edit rule</button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      )}

      {sheet?.kind === 'bill' && (
        <BillSheet
          categories={categories}
          accounts={accounts}
          onClose={() => setSheet(null)}
          onSave={async bill => { await addScheduledSpend(bill); setSheet(null); flash(`Added ${bill.name}`); }}
        />
      )}
      {sheet?.kind === 'income' && (
        <IncomeSheet
          edit={sheet.edit}
          categories={categories}
          accounts={accounts}
          onClose={() => setSheet(null)}
          onDelete={sheet.edit ? async () => { await deleteIncomeSource(sheet.edit!.id); setSheet(null); flash('Income rule removed'); } : undefined}
          onSave={async inc => {
            if (sheet.edit) await updateIncomeSource(sheet.edit.id, inc);
            else await addIncomeSource(inc);
            setSheet(null);
            flash(sheet.edit ? 'Rule updated' : `Added ${inc.name}`);
          }}
        />
      )}
      {sheet?.kind === 'land' && (
        <LandSheet
          source={sheet.source}
          onClose={() => setSheet(null)}
          onConfirm={async amount => {
            if (accounts.length === 0) { flash('Add an account first.'); return; }
            await depositFromIncomeSource(sheet.source.id, amount);
            setSheet(null);
            flash(`${formatINR(amount)} added${sheet.source.allocationMode === 'SPREAD' ? ' and split into categories' : ''}`);
          }}
        />
      )}

      <Toast message={toast} />
    </div>
  );
}

type Cat = { id: string; name: string; parentId?: string | null };
type Acc = { id: string; name: string };

function CategorySelect({ categories, value, onChange, id }: { categories: Cat[]; value: string; onChange: (v: string) => void; id: string }) {
  const options = categories.filter(c => !isDefaultCategory(c as never));
  return (
    <select id={id} className="field" value={value} onChange={e => onChange(e.target.value)}>
      {options.length === 0 && <option value="">No categories yet</option>}
      {options.map(c => <option key={c.id} value={c.id}>{categoryPath(categories, c.id)}</option>)}
    </select>
  );
}

function BillSheet({ categories, accounts, onClose, onSave }: {
  categories: Cat[]; accounts: Acc[]; onClose: () => void;
  onSave: (b: Omit<ScheduledSpend, 'id' | 'status'>) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<'BILL' | 'EMI' | 'SUBSCRIPTION'>('BILL');
  const [frequency, setFrequency] = useState<ScheduledSpend['frequency']>('MONTHLY');
  const [dueDay, setDueDay] = useState('5');
  const [categoryId, setCategoryId] = useState(categories.find(c => !isDefaultCategory(c as never))?.id ?? '');
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const paise = rupeesToPaise(amount);
    if (!name.trim()) return setError('Give it a name, like Rent or Netflix.');
    if (paise <= 0n) return setError('Enter an amount above zero.');
    const day = Math.min(31, Math.max(1, parseInt(dueDay, 10) || 1));
    setSaving(true);
    try {
      await onSave({ name: name.trim(), amount: paise, kind, frequency, dueDay: day, categoryId, accountId });
    } finally { setSaving(false); }
  };

  return (
    <Sheet title="Add a bill" onClose={onClose} footer={
      <button type="submit" form="bill-form" disabled={saving} className="btn btn-primary w-full">{saving ? 'Saving…' : 'Save bill'}</button>
    }>
      <form id="bill-form" onSubmit={submit} className="space-y-3">
        <div>
          <label htmlFor="bill-name" className="field-label mb-1.5">Name</label>
          <input id="bill-name" className="field" value={name} onChange={e => setName(e.target.value)} placeholder="Rent, Car EMI, Netflix…" autoComplete="off" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="bill-amount" className="field-label mb-1.5">Amount (₹)</label>
            <input id="bill-amount" className="field no-spin" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" />
          </div>
          <div>
            <label htmlFor="bill-day" className="field-label mb-1.5">Due day</label>
            <input id="bill-day" className="field no-spin" inputMode="numeric" value={dueDay} onChange={e => setDueDay(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="5" />
          </div>
        </div>
        <div>
          <span className="field-label mb-1.5 block">Type</span>
          <Segmented value={kind} onChange={setKind} options={[['BILL', 'Bill'], ['EMI', 'EMI'], ['SUBSCRIPTION', 'Subscription']]} />
        </div>
        <div>
          <label htmlFor="bill-freq" className="field-label mb-1.5">Repeats</label>
          <select id="bill-freq" className="field" value={frequency} onChange={e => setFrequency(e.target.value as ScheduledSpend['frequency'])}>
            <option value="MONTHLY">Every month</option>
            <option value="QUARTERLY">Every 3 months</option>
            <option value="YEARLY">Every year</option>
            <option value="ONE_TIME">Just once</option>
          </select>
        </div>
        <div>
          <label htmlFor="bill-cat" className="field-label mb-1.5">Paid from category</label>
          <CategorySelect id="bill-cat" categories={categories} value={categoryId} onChange={setCategoryId} />
        </div>
        <div>
          <label htmlFor="bill-acc" className="field-label mb-1.5">Paid with</label>
          <select id="bill-acc" className="field" value={accountId} onChange={e => setAccountId(e.target.value)}>
            {accounts.length === 0 && <option value="">Add an account first</option>}
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      </form>
    </Sheet>
  );
}

function IncomeSheet({ edit, categories, accounts, onClose, onSave, onDelete }: {
  edit?: IncomeSource; categories: Cat[]; accounts: Acc[]; onClose: () => void;
  onSave: (i: Omit<IncomeSource, 'id'>) => Promise<void>; onDelete?: () => Promise<void>;
}) {
  const [name, setName] = useState(edit?.name ?? '');
  const [amount, setAmount] = useState(edit ? paiseToInput(edit.amount) : '');
  const [frequency, setFrequency] = useState<IncomeSource['frequency']>(edit?.frequency ?? 'MONTHLY');
  const [day, setDay] = useState(String(edit?.dayOfMonth ?? 1));
  const [accountId, setAccountId] = useState<string>(edit?.targetAccountId && edit.targetAccountId !== 'GLOBAL' ? edit.targetAccountId : accounts[0]?.id ?? 'GLOBAL');
  const [autoSplit, setAutoSplit] = useState(edit ? edit.allocationMode === 'SPREAD' : true);
  const [categoryId, setCategoryId] = useState(edit?.targetCategoryId ?? categories.find(c => !isDefaultCategory(c as never))?.id ?? '');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const paise = rupeesToPaise(amount);
    if (!name.trim()) return setError('Name this income, like Salary.');
    if (paise <= 0n) return setError('Enter the usual amount (you can change it when it lands).');
    await onSave({
      name: name.trim(),
      amount: paise,
      frequency,
      dayOfMonth: Math.min(31, Math.max(1, parseInt(day, 10) || 1)),
      targetAccountId: accountId || 'GLOBAL',
      allocationMode: autoSplit ? 'SPREAD' : 'DIRECT_CATEGORY',
      targetCategoryId: autoSplit ? undefined : categoryId,
      isActive: true,
      lastProcessedDate: edit?.lastProcessedDate
    });
  };

  return (
    <Sheet title={edit ? 'Edit income rule' : 'Add income'} onClose={onClose} footer={
      <div className="flex gap-2">
        {onDelete && <button type="button" onClick={() => void onDelete()} className="btn btn-outline flex-1">Delete</button>}
        <button type="submit" form="income-form" className="btn btn-primary flex-1">Save</button>
      </div>
    }>
      <form id="income-form" onSubmit={submit} className="space-y-3">
        <div>
          <label htmlFor="inc-name" className="field-label mb-1.5">Name</label>
          <input id="inc-name" className="field" value={name} onChange={e => setName(e.target.value)} placeholder="Salary, Freelance…" autoComplete="off" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="inc-amount" className="field-label mb-1.5">Usual amount (₹)</label>
            <input id="inc-amount" className="field no-spin" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" />
          </div>
          <div>
            <label htmlFor="inc-day" className="field-label mb-1.5">Payday</label>
            <input id="inc-day" className="field no-spin" inputMode="numeric" value={day} onChange={e => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))} />
          </div>
        </div>
        <div>
          <label htmlFor="inc-freq" className="field-label mb-1.5">How often</label>
          <select id="inc-freq" className="field" value={frequency} onChange={e => setFrequency(e.target.value as IncomeSource['frequency'])}>
            <option value="MONTHLY">Every month</option>
            <option value="BI_WEEKLY">Every 2 weeks</option>
            <option value="WEEKLY">Every week</option>
            <option value="ONE_TIME">It varies / one-off</option>
          </select>
        </div>
        <div>
          <label htmlFor="inc-acc" className="field-label mb-1.5">Lands in</label>
          <select id="inc-acc" className="field" value={accountId} onChange={e => setAccountId(e.target.value)}>
            {accounts.length === 0 && <option value="GLOBAL">Main account</option>}
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div className="flex items-center justify-between gap-3 py-1">
          <div>
            <p className="text-sm font-semibold text-fg">Split it automatically</p>
            <p className="text-xs text-sage">Shares it across your categories by their split.</p>
          </div>
          <Toggle on={autoSplit} onChange={setAutoSplit} label="Split income automatically" />
        </div>
        {!autoSplit && (
          <div>
            <label htmlFor="inc-cat" className="field-label mb-1.5">Put it all in</label>
            <CategorySelect id="inc-cat" categories={categories} value={categoryId} onChange={setCategoryId} />
          </div>
        )}
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      </form>
    </Sheet>
  );
}

function LandSheet({ source, onClose, onConfirm }: { source: IncomeSource; onClose: () => void; onConfirm: (amount: bigint) => Promise<void> }) {
  const [amount, setAmount] = useState(paiseToInput(source.amount));
  const [busy, setBusy] = useState(false);
  const paise = rupeesToPaise(amount);
  return (
    <Sheet title={`${source.name} landed`} onClose={onClose} footer={
      <button type="button" disabled={busy || paise <= 0n} onClick={async () => { setBusy(true); try { await onConfirm(paise); } finally { setBusy(false); } }} className="btn btn-primary w-full">
        {busy ? 'Adding…' : `Add ${formatINR(paise)}`}
      </button>
    }>
      <label htmlFor="land-amount" className="field-label mb-1.5">Amount received (₹)</label>
      <input id="land-amount" className="field no-spin text-lg" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} autoFocus />
      <p className="text-xs text-sage mt-2">
        {source.allocationMode === 'SPREAD' ? 'It will be split into your categories. Automatic repayments come back first.' : 'It all goes to one category.'}
      </p>
    </Sheet>
  );
}
