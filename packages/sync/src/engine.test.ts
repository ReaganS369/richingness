import { describe, it, expect } from 'vitest';
import { SyncEngine } from './engine.js';
import { SupabaseSyncAdapter } from './supabaseAdapter.js';
import { MemoryRepo, FakeCloud } from './testing.js';

const USER = 'user-1';

async function save(engine: SyncEngine, repo: MemoryRepo, table: 'income_sources' | 'scheduled_spends' | 'category_borrows', rec: Record<string, unknown>) {
  const stamp = await engine.stamp();
  const row = { ...rec, ...stamp } as { id: string };
  await repo.saveRecord(table, row);
  await engine.enqueueOperation(table, 'insert', { ...row });
}

describe('sync engine · new tables', () => {
  it('uploads income sources, bills and borrows and a second device pulls them with bigint paise', async () => {
    const cloud = new FakeCloud();
    const a = new MemoryRepo();
    const engA = new SyncEngine(a, cloud.adapterFor(USER), 'device-a');
    await save(engA, a, 'income_sources', { id: 'inc-1', name: 'Salary', amount: 5_000_000n, frequency: 'MONTHLY', dayOfMonth: 1, targetAccountId: 'GLOBAL', allocationMode: 'SPREAD', isActive: true });
    await save(engA, a, 'scheduled_spends', { id: 'bill-1', name: 'Rent', amount: 1_500_000n, frequency: 'MONTHLY', dueDay: 5, accountId: 'acc-1', categoryId: 'cat-needs', status: 'ACTIVE', kind: 'BILL' });
    await save(engA, a, 'category_borrows', { id: 'k1', fromCategoryId: 'wants', toCategoryId: 'needs', amount: 3000n, kind: 'borrow', mode: 'auto', createdAt: '2026-12-01T00:00:00Z' });
    await engA.sync();
    expect(engA.getState().state).toBe('synced');
    expect(await a.getPendingOperations()).toHaveLength(0);
    expect(cloud.count(USER, 'income_sources')).toBe(1);

    const b = new MemoryRepo();
    const engB = new SyncEngine(b, cloud.adapterFor(USER), 'device-b');
    await engB.sync();
    const incomes = await b.getRecords('income_sources');
    expect(incomes).toHaveLength(1);
    expect(incomes[0].amount).toBe(5_000_000n);
    expect((await b.getRecords('category_borrows'))[0]).toMatchObject({ mode: 'auto', amount: 3000n });
  });

  it('keeps failed uploads in the outbox and reports failed', async () => {
    const cloud = new FakeCloud();
    cloud.failTables.add('scheduled_spends');
    const repo = new MemoryRepo();
    let now = Date.now();
    const eng = new SyncEngine(repo, cloud.adapterFor(USER), 'd', { now: () => now });
    await save(eng, repo, 'scheduled_spends', { id: 'bill-x', name: 'EMI', amount: 650_000n, frequency: 'MONTHLY', dueDay: 10, status: 'ACTIVE' });
    await eng.sync();
    expect(eng.getState().state).toBe('failed');
    const pending = await repo.getPendingOperations();
    expect(pending).toHaveLength(1);
    expect(pending[0].attempts).toBe(1);
    cloud.failTables.clear();
    now += 15_000; // first retry after the backoff delay
    await eng.sync();
    expect(eng.getState().state).toBe('synced');
    expect(await repo.getPendingOperations()).toHaveLength(0);
  });

  it('resolves conflicts per record: newer clock wins, delete wins', async () => {
    const cloud = new FakeCloud();
    const a = new MemoryRepo();
    const b = new MemoryRepo();
    const engA = new SyncEngine(a, cloud.adapterFor(USER), 'a');
    const engB = new SyncEngine(b, cloud.adapterFor(USER), 'b');
    await save(engA, a, 'income_sources', { id: 'inc', name: 'Old name', amount: 100n, frequency: 'MONTHLY', allocationMode: 'SPREAD', isActive: true });
    await engA.sync();
    await engB.sync();
    // B renames later (newer HLC) → after both sync, A sees B's name.
    await new Promise(r => setTimeout(r, 5));
    const rec = (await b.getRecords('income_sources'))[0];
    const stamp = await engB.stamp();
    const renamed = { ...rec, name: 'New name', ...stamp };
    await b.saveRecord('income_sources', renamed);
    await engB.enqueueOperation('income_sources', 'update', { ...renamed });
    await engB.sync();
    await engA.sync();
    expect((await a.getRecords('income_sources'))[0].name).toBe('New name');
    // A deletes → delete wins everywhere.
    const del = { ...(await a.getRecords('income_sources'))[0], ...(await engA.stamp()), deletedAt: new Date().toISOString() };
    await a.saveRecord('income_sources', del);
    await engA.enqueueOperation('income_sources', 'delete', { ...del });
    await engA.sync();
    await engB.sync();
    expect(await b.getRecords('income_sources')).toHaveLength(0);
  });
});

describe('guest → cloud upgrade', () => {
  it('re-uploads every guest row (including soft-deleted) and merges with what the account already has', async () => {
    const cloud = new FakeCloud();
    // The account is already in use on another device.
    const other = new MemoryRepo();
    const engOther = new SyncEngine(other, cloud.adapterFor(USER), 'phone');
    await other.saveAccount({ id: 'acc-phone', name: 'Cash', type: 'cash', currency: 'INR' });
    await engOther.enqueueOperation('accounts', 'insert', { id: 'acc-phone', name: 'Cash', type: 'cash', currency: 'INR' });
    await engOther.sync();

    // This browser was used as a guest and never signed in: rows exist locally, nothing in the outbox.
    const guest = new MemoryRepo();
    await guest.saveAccount({ id: 'acc-guest', name: 'HDFC', type: 'savings', currency: 'INR' });
    await guest.saveTransaction({ id: 'op-1', accountId: 'acc-guest', type: 'INCOME', amount: 5_000_000n, currency: 'INR', exchangeRate: 1, date: new Date('2026-12-01'), referenceId: null });
    await guest.saveTransaction({ id: 'op-old', accountId: 'acc-guest', type: 'EXPENSE', amount: 100n, currency: 'INR', exchangeRate: 1, date: new Date('2026-11-01'), referenceId: null, deletedAt: new Date('2026-11-02') } as never);
    await guest.saveRecord('income_sources', { id: 'inc-guest', name: 'Salary', amount: 5_000_000n, frequency: 'MONTHLY', allocationMode: 'SPREAD', isActive: true });
    expect(await guest.getPendingOperations()).toHaveLength(0);

    const eng = new SyncEngine(guest, cloud.adapterFor(USER), 'browser');
    const queued = await eng.enqueueFullSnapshot();
    expect(queued).toBe(4);
    const deleteOps = (await guest.getPendingOperations()).filter(o => o.operationType === 'delete');
    expect(deleteOps).toHaveLength(1); // the soft-deleted ledger row keeps its deletion
    await eng.sync();

    expect(eng.getState().state).toBe('synced');
    expect(cloud.count(USER, 'accounts')).toBe(2);
    expect(cloud.count(USER, 'ledger')).toBe(2);
    expect(cloud.count(USER, 'income_sources')).toBe(1);
    // Union on this device: the phone's account arrived too.
    expect((await guest.getAccounts()).map(a => a.id).sort()).toEqual(['acc-guest', 'acc-phone']);
    // And the phone receives the guest's data on its next pass.
    await engOther.sync();
    expect((await other.getAccounts()).map(a => a.id).sort()).toEqual(['acc-guest', 'acc-phone']);
    expect(await other.getRecords('income_sources')).toHaveLength(1);
  });
});

describe('supabase adapter mapping', () => {
  const adapter = new SupabaseSyncAdapter();

  it('maps generic records to server columns, drops unknown fields, stringifies paise', () => {
    const remote = adapter.toRemotePayload('scheduled_spends', {
      id: 'b1', name: 'Rent', amount: 1_500_000n, frequency: 'MONTHLY', dueDay: 5, status: 'ACTIVE',
      nextDueDate: '5th of each month', somethingLocalOnly: 'x', userId: 'u', hlcTimestamp: 'h', updatedAt: 't'
    });
    expect(remote).toMatchObject({ id: 'b1', amount: '1500000', due_day: 5, next_due_date: '5th of each month', hlc_timestamp: 'h', deleted_at: null });
    expect(remote).not.toHaveProperty('something_local_only');
    expect(remote).not.toHaveProperty('user_id');
  });

  it('maps server rows back to bigint paise', () => {
    const local = adapter.toLocalGeneric('recovery_events', { id: 'r', user_id: 'u', category_id: 'c', deficit: '3000', amount: '3000', resolution: 'borrow', source_category_id: 's', hlc_timestamp: 'h' });
    expect(local).toMatchObject({ id: 'r', categoryId: 'c', deficit: 3000n, amount: 3000n, hlcTimestamp: 'h' });
    expect(local).not.toHaveProperty('userId');
  });

  it('keeps the ledger note when syncing', () => {
    const remote = adapter.toRemotePayload('ledger', { id: 'op', accountId: 'a', type: 'EXPENSE', amount: 4000n, currency: 'INR', exchangeRate: 1, date: new Date('2026-12-05T10:00:00Z'), referenceId: 'cat', note: 'Fresh Mart', hlcTimestamp: 'h', updatedAt: 't' });
    expect(remote).toMatchObject({ amount: '4000', note: 'Fresh Mart', date: '2026-12-05T10:00:00.000Z' });
  });
});
