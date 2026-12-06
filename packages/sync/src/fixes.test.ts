import { describe, it, expect } from 'vitest';
import { SyncEngine, pullCursorKey } from './engine.js';
import { SupabaseSyncAdapter, PULL_PAGE_SIZE } from './supabaseAdapter.js';
import { TransientSyncError } from './interfaces.js';
import { MemoryRepo, FakeCloud } from './testing.js';

const USER = 'user-1';
type Row = Record<string, any>;

const acct = (id: string, extra: Row = {}) => ({ id, name: id, type: 'cash', currency: 'INR', ...extra });

describe('pull cursors (H3)', () => {
  it('keeps one cursor per table, so a late ledger row is not skipped by a newer account row', async () => {
    const cloud = new FakeCloud();
    const repo = new MemoryRepo();
    const eng = new SyncEngine(repo, cloud.adapterFor(USER), 'd');
    cloud.insertRaw(USER, 'ledger', { id: 'l-1', accountId: 'a', type: 'EXPENSE', amount: 1n, hlcTimestamp: 'h1' }, '2026-12-01T00:00:10.000Z');
    cloud.insertRaw(USER, 'accounts', acct('a', { hlcTimestamp: 'h1' }), '2026-12-01T00:01:00.000Z');
    await eng.sync();
    expect(await repo.getMetadata(pullCursorKey('accounts'))).toBe('2026-12-01T00:01:00.000Z');
    expect(await repo.getMetadata(pullCursorKey('ledger'))).toBe('2026-12-01T00:00:10.000Z');

    // A ledger row committed late, stamped before the account row's time (sequential table fetch).
    cloud.insertRaw(USER, 'ledger', { id: 'l-2', accountId: 'a', type: 'EXPENSE', amount: 2n, hlcTimestamp: 'h2' }, '2026-12-01T00:00:30.000Z');
    await eng.sync();
    expect((await repo.getLedger()).map(l => l.id).sort()).toEqual(['l-1', 'l-2']);
  });

  it('migrates the legacy single cursor and re-reads an overlap window for commit skew', async () => {
    const cloud = new FakeCloud();
    const repo = new MemoryRepo();
    await repo.saveMetadata('pullCursor', '2026-12-01T00:10:00.000Z');
    const eng = new SyncEngine(repo, cloud.adapterFor(USER), 'd');
    // Committed after the device's last pull but with a now() 3 s before that cursor.
    cloud.insertRaw(USER, 'goals', { id: 'g-1', name: 'Trip', hlcTimestamp: 'h' }, '2026-12-01T00:09:57.000Z');
    await eng.sync();
    expect(cloud.pulls[0]?.ledger?.toISOString()).toBe('2026-12-01T00:09:55.000Z');
    expect(cloud.pulls[0]?.income_sources?.toISOString()).toBe('2026-12-01T00:09:55.000Z');
    expect(await repo.getGoals()).toHaveLength(1);
    expect(await repo.getMetadata(pullCursorKey('ledger'))).toBe('2026-12-01T00:10:00.000Z');
  });
});

describe('version-safe uploads (M2)', () => {
  it('full snapshot keeps each row clock and only stamps rows without one', async () => {
    const repo = new MemoryRepo();
    const eng = new SyncEngine(repo, new FakeCloud().adapterFor(USER), 'd');
    await repo.saveAccount(acct('old', { hlcTimestamp: '000000000000001:00000:guest' }) as never);
    await repo.saveRecord('user_settings', { id: 'alertPrefs', value: { a: 1 }, hlcTimestamp: '' });
    await repo.savePreferences({ userId: 'x', theme: 'dark' } as never);
    expect(await eng.enqueueFullSnapshot()).toBe(3);
    const ops = await repo.getPendingOperations();
    expect(ops.find(o => o.table === 'accounts')!.hlcTimestamp).toBe('000000000000001:00000:guest');
    expect(ops.find(o => o.table === 'user_settings')!.hlcTimestamp).not.toBe('');
    expect(ops.find(o => o.table === 'user_preferences')).toBeTruthy();
  });

  it('an older offline edit does not clobber a newer server row; the device ends with the winner', async () => {
    const cloud = new FakeCloud();
    const a = new MemoryRepo();
    const b = new MemoryRepo();
    const engA = new SyncEngine(a, cloud.adapterFor(USER), 'a');
    const engB = new SyncEngine(b, cloud.adapterFor(USER), 'b');
    // B edits first (older clock) but stays offline.
    const oldEdit = { ...acct('acc', { name: 'Old' }), ...(await engB.stamp()) };
    await new Promise(r => setTimeout(r, 5));
    const newEdit = { ...acct('acc', { name: 'New' }), ...(await engA.stamp()) };
    await a.saveAccount(newEdit as never);
    await engA.enqueueOperation('accounts', 'update', { ...newEdit });
    await engA.sync();
    await b.saveAccount(oldEdit as never);
    await engB.enqueueOperation('accounts', 'update', { ...oldEdit });
    await engB.sync();
    expect([...cloud.rows.values()].find(r => r.id === 'acc')!.name).toBe('New');
    expect((await b.getAccounts())[0].name).toBe('New');
  });
});

describe('retries (M3)', () => {
  it('backs off, dead-letters after max attempts, and can be revived', async () => {
    const cloud = new FakeCloud();
    cloud.failTables.add('accounts');
    const repo = new MemoryRepo();
    let now = Date.parse('2026-12-06T00:00:00Z');
    const eng = new SyncEngine(repo, cloud.adapterFor(USER), 'd', { maxAttempts: 3, baseBackoffMs: 1000, now: () => now });
    await eng.enqueueOperation('accounts', 'insert', acct('x'));

    await eng.sync();
    let [op] = await repo.getPendingOperations();
    expect(op.attempts).toBe(1);
    expect(op.nextAttemptAt).toBe(new Date(now + 1000).toISOString());

    await eng.sync(); // still backing off: not attempted
    expect((await repo.getPendingOperations())[0].attempts).toBe(1);

    now += 1000; await eng.sync();
    now += 2000; await eng.sync();
    [op] = await repo.getPendingOperations();
    expect(op.attempts).toBe(3);
    expect(op.deadAt).toBeTruthy();
    expect(eng.getState()).toMatchObject({ state: 'failed', pendingCount: 0, deadCount: 1 });
    expect(eng.getState().errorMessage).toContain('1 change could not be uploaded');

    now += 999_999; await eng.sync(); // dead ops are not retried
    expect((await repo.getPendingOperations())[0].attempts).toBe(3);

    cloud.failTables.clear();
    expect(await eng.retryDeadLetters()).toBe(1);
    await eng.sync();
    expect(await repo.getPendingOperations()).toHaveLength(0);
    expect(eng.getState()).toMatchObject({ state: 'synced', deadCount: 0 });
  });

  it('a transient network failure keeps already-pushed ops and does not count attempts', async () => {
    const repo = new MemoryRepo();
    const eng = new SyncEngine(repo, {
      verifySchema: async () => ({ valid: true, missingTables: [] }),
      pullChanges: async () => ({ accounts: [], categories: [], ledger: [], goals: [], devices: [], userPreferences: [], auditLogs: [] }),
      pushOperations: async ops => { throw new TransientSyncError('Failed to fetch', [ops[0].id]); }
    }, 'd');
    await eng.enqueueOperation('accounts', 'insert', acct('a1'));
    await eng.enqueueOperation('accounts', 'insert', acct('a2'));
    await eng.sync();
    const left = await repo.getPendingOperations();
    expect(left).toHaveLength(1);
    expect(left[0].attempts).toBe(0);
    expect(eng.getState().state).toBe('failed');
  });

  it('a delete queued with only the id carries the whole local row (tombstone upsert)', async () => {
    const repo = new MemoryRepo();
    const eng = new SyncEngine(repo, new FakeCloud().adapterFor(USER), 'd');
    await repo.saveAccount(acct('a1', { name: 'HDFC', hlcTimestamp: 'old' }) as never);
    await eng.enqueueOperation('accounts', 'delete', { id: 'a1' });
    const [op] = await repo.getPendingOperations();
    expect(op.payload).toMatchObject({ id: 'a1', name: 'HDFC', type: 'cash' });
    expect(op.payload.deletedAt).toBeTruthy();
    expect(op.payload.hlcTimestamp).not.toBe('old');
  });
});

// --- A minimal PostgREST-like client for the adapter ---
function mockSupabase(opts: { userId: string; tables: Record<string, Row[]>; ignoreUserFilter?: boolean }) {
  const calls: Array<Record<string, any>> = [];
  const builder = (table: string) => {
    const rows = (opts.tables[table] ??= []);
    const filters: Array<(r: Row) => boolean> = [];
    const orders: string[] = [];
    let limit = Infinity;
    let op: 'select' | 'update' | 'upsert' = 'select';
    let payload: Row | null = null;
    const exec = () => {
      if (op === 'upsert') return { data: null, error: null };
      const matched = rows.filter(r => filters.every(f => f(r)));
      if (op === 'update') {
        matched.forEach(r => Object.assign(r, payload));
        return { data: matched, error: null };
      }
      const sorted = [...matched].sort((x, y) => {
        for (const c of orders) { if (x[c] < y[c]) return -1; if (x[c] > y[c]) return 1; }
        return 0;
      });
      return { data: sorted.slice(0, Math.min(limit, 1000)), error: null }; // server cap 1000
    };
    const b: any = {
      select: () => b,
      eq: (col: string, v: unknown) => {
        calls.push({ table, eq: [col, v] });
        if (!(col === 'user_id' && opts.ignoreUserFilter)) filters.push(r => r[col] === v);
        return b;
      },
      gte: (col: string, v: string) => { filters.push(r => r[col] >= v); return b; },
      or: (expr: string) => {
        const m = /^updated_at\.gt\."(.+?)",and\(updated_at\.eq\."(.+?)",(\w+)\.gt\."(.+?)"\)$/.exec(expr);
        if (!m) throw new Error(`unexpected or(): ${expr}`);
        const [, t, , key, k] = m;
        filters.push(r => r.updated_at > t || (r.updated_at === t && String(r[key]) > k));
        return b;
      },
      order: (col: string) => { orders.push(col); return b; },
      limit: (n: number) => { limit = n; return b; },
      upsert: (p: Row, o: Row) => { op = 'upsert'; calls.push({ table, upsert: p, options: o }); return b; },
      update: (p: Row) => { op = 'update'; payload = p; calls.push({ table, update: p }); return b; },
      then: (res: any, rej: any) => Promise.resolve(exec()).then(res, rej)
    };
    return b;
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: opts.userId } } }, error: null }) },
    schema: () => ({ from: builder })
  };
  return { client: client as any, calls };
}

const ts = (s: number) => new Date(Date.parse('2026-12-01T00:00:00Z') + s * 1000).toISOString();

describe('supabase adapter pull (H2, H4)', () => {
  it('pulls only the signed-in user rows and drops foreign rows even if the server returns them', async () => {
    const { client, calls } = mockSupabase({
      userId: 'admin',
      ignoreUserFilter: true, // as if admin RLS let other users' rows through
      tables: {
        accounts: [
          { id: 'mine', user_id: 'admin', name: 'Mine', updated_at: ts(1) },
          { id: 'theirs', user_id: 'victim', name: 'Theirs', updated_at: ts(2) }
        ]
      }
    });
    const res = await new SupabaseSyncAdapter(client).pullChanges(null);
    expect(res.accounts.map(a => a.id)).toEqual(['mine']);
    const tablesQueried = new Set(calls.filter(c => c.eq?.[0] === 'user_id' && c.eq[1] === 'admin').map(c => c.table));
    expect(tablesQueried.has('ledger_operations')).toBe(true);
    expect(tablesQueried.has('devices')).toBe(true);
    expect(tablesQueried.has('user_settings')).toBe(true);
  });

  it('pages past the 1000-row cap without skipping or repeating rows that share a timestamp', async () => {
    const ledger: Row[] = [];
    for (let i = 0; i < 2 * PULL_PAGE_SIZE + 203; i++) {
      ledger.push({ id: `op-${String(i).padStart(5, '0')}`, user_id: 'u', account_id: 'a', type: 'EXPENSE', amount: '1', date: ts(0), updated_at: ts(Math.floor(i / 300)) });
    }
    const { client } = mockSupabase({ userId: 'u', tables: { ledger_operations: ledger } });
    const res = await new SupabaseSyncAdapter(client).pullChanges(null, { ledger: new Date(ts(0)) });
    expect(res.ledger).toHaveLength(ledger.length);
    expect(new Set(res.ledger.map(l => l.id)).size).toBe(ledger.length);
  });
});

describe('supabase adapter push (M3, audit, settings)', () => {
  const op = (table: string, operationType: 'insert' | 'update' | 'delete', payload: Row) =>
    ({ id: `op-${Math.random()}`, table, operationType, payload, hlcTimestamp: 'h2', attempts: 0 });

  it('an id-only delete of a row missing on the server fails instead of being counted as done', async () => {
    const { client } = mockSupabase({ userId: 'u', tables: { accounts: [] } });
    const o = op('accounts', 'delete', { id: 'gone', hlcTimestamp: 'h2', deletedAt: ts(1) });
    expect(await new SupabaseSyncAdapter(client).pushOperations([o])).toEqual([]);
  });

  it('an id-only delete that updates the row succeeds; a full-record delete upserts a tombstone', async () => {
    const { client, calls } = mockSupabase({ userId: 'u', tables: { accounts: [{ id: 'a', user_id: 'u', name: 'A' }] } });
    const adapter = new SupabaseSyncAdapter(client);
    const o1 = op('accounts', 'delete', { id: 'a', hlcTimestamp: 'h2', deletedAt: ts(1) });
    expect(await adapter.pushOperations([o1])).toEqual([o1.id]);
    const o2 = op('accounts', 'delete', { ...acct('b'), hlcTimestamp: 'h2', deletedAt: ts(1) });
    expect(await adapter.pushOperations([o2])).toEqual([o2.id]);
    const up = calls.find(c => c.upsert?.id === 'b');
    expect(up!.upsert.deleted_at).toBe(ts(1));
  });

  it('audit_log ops and ledger deletes are dropped as done without touching the server', async () => {
    const { client, calls } = mockSupabase({ userId: 'u', tables: { ledger_operations: [{ id: 'l', user_id: 'u' }] } });
    const audit = op('audit_log', 'insert', { id: 'log-1', action: 'x', hlcTimestamp: 'h' });
    const delId = op('ledger', 'delete', { id: 'l', hlcTimestamp: 'h2', deletedAt: ts(1) });
    const delFull = op('ledger', 'delete', { id: 'l', accountId: 'a', type: 'EXPENSE', amount: 1n, hlcTimestamp: 'h2', deletedAt: ts(1) });
    const ok = await new SupabaseSyncAdapter(client).pushOperations([audit, delId, delFull]);
    expect(ok.sort()).toEqual([audit.id, delId.id, delFull.id].sort());
    expect(calls.filter(c => c.upsert || c.update)).toHaveLength(0);
  });

  it('nested bigints in user_settings survive JSON and come back as bigint', () => {
    const adapter = new SupabaseSyncAdapter();
    const remote = adapter.toRemotePayload('user_settings', { id: 'unallocatedByAccount', value: { acc1: 1234n, list: [5n, { deep: 6n }], d: new Date(ts(0)) }, hlcTimestamp: 'h' });
    const wire = JSON.parse(JSON.stringify(remote));
    const local = adapter.toLocalGeneric('user_settings', { ...wire, user_id: 'u' });
    expect(local.value).toEqual({ acc1: 1234n, list: [5n, { deep: 6n }], d: ts(0) });
  });
});
