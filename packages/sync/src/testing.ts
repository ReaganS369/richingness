/**
 * In-memory implementations for tests: a scoped repository and a fake "server" adapter that
 * behaves like the Supabase adapter (per-user rows, server-assigned updated_at, upsert by id).
 * Not exported from the package index.
 */
import {
  IScopedRepository,
  PendingOperation,
  GenericTable,
  GenericRecord,
  CoreTable,
  Account,
  BudgetCategory,
  LedgerOperation,
  SavingGoal,
  Device,
  UserPreferences,
  AuditLog,
  GENERIC_TABLES
} from '@repo/database';
import { ISyncAdapter, SyncPullResponse, PullCursors, PullTableKey } from './interfaces.js';

type Row = Record<string, any>;

export class MemoryRepo implements IScopedRepository {
  tables = new Map<string, Map<string, Row>>();
  outbox = new Map<string, PendingOperation>();
  meta = new Map<string, string>();

  private t(name: string) {
    if (!this.tables.has(name)) this.tables.set(name, new Map());
    return this.tables.get(name)!;
  }
  private live<T>(name: string): T[] {
    return [...this.t(name).values()].filter(r => !r.deletedAt) as T[];
  }

  async runInTransaction<T>(cb: (txn: IScopedRepository) => Promise<T>) { return cb(this); }
  async getAccounts() { return this.live<Account>('accounts'); }
  async saveAccount(a: Account) { this.t('accounts').set(a.id, { ...a }); }
  async getCategories() { return this.live<BudgetCategory>('categories'); }
  async saveCategory(c: BudgetCategory) { this.t('categories').set(c.id, { ...c }); }
  async getLedger() { return this.live<LedgerOperation>('ledger'); }
  async saveTransaction(op: LedgerOperation) { this.t('ledger').set(op.id, { ...op }); }
  async getGoals() { return this.live<SavingGoal>('goals'); }
  async saveGoal(g: SavingGoal) { this.t('goals').set(g.id, { ...g }); }
  async getPreferences() { return (this.t('prefs').get('me') as UserPreferences) ?? null; }
  async savePreferences(p: UserPreferences) { this.t('prefs').set('me', { ...p }); }
  async getDevices() { return [...this.t('devices').values()] as Device[]; }
  async saveDevice(d: Device) { this.t('devices').set(d.deviceId, { ...d }); }
  async getAuditLogs() { return [...this.t('audit').values()] as AuditLog[]; }
  async saveAuditLog(l: AuditLog) { this.t('audit').set(l.id, { ...l }); }
  async getRecords<T extends GenericRecord = GenericRecord>(table: GenericTable, includeDeleted = false) {
    const rows = [...this.t(table).values()];
    return (includeDeleted ? rows : rows.filter(r => !r.deletedAt)) as T[];
  }
  async saveRecord(table: GenericTable, r: GenericRecord) { this.t(table).set(r.id, { ...r }); }
  async getAllRows(table: CoreTable) { return [...this.t(table).values()]; }
  async getPendingOperations() { return [...this.outbox.values()]; }
  async enqueueOperation(op: PendingOperation) { this.outbox.set(op.id, { ...op }); }
  async dequeueOperations(ids: string[]) { ids.forEach(id => this.outbox.delete(id)); }
  async incrementOperationAttempts(ids: string[]) { ids.forEach(id => { const o = this.outbox.get(id); if (o) o.attempts++; }); }
  async getMetadata(k: string) { return this.meta.get(k) ?? null; }
  async saveMetadata(k: string, v: string) { this.meta.set(k, v); }
}

const CORE_REMOTE: Record<string, keyof SyncPullResponse> = { accounts: 'accounts', categories: 'categories', ledger: 'ledger', goals: 'goals' };

/** One shared "cloud". Each adapter instance acts as one signed-in user. */
export class FakeCloud {
  rows = new Map<string, Row>(); // key: user|table|id
  clock = Date.parse('2026-12-01T00:00:00Z');
  failTables = new Set<string>();
  /** Cursors passed to each pullChanges call (most recent last). */
  pulls: Array<PullCursors | undefined> = [];

  adapterFor(userId: string): ISyncAdapter {
    const cloud = this;
    return {
      async verifySchema() { return { valid: true, missingTables: [] }; },
      async pushOperations(ops: PendingOperation[]) {
        const ok: string[] = [];
        for (const op of ops) {
          if (cloud.failTables.has(op.table)) continue;
          const key = `${userId}|${op.table}|${op.payload.id ?? op.payload.deviceId}`;
          const prev = cloud.rows.get(key);
          // Like the server trigger: an update carrying an older clock is silently skipped.
          if (prev && prev.hlcTimestamp && op.payload.hlcTimestamp && String(op.payload.hlcTimestamp) < prev.hlcTimestamp) {
            ok.push(op.id);
            continue;
          }
          cloud.clock += 1000;
          // Server assigns updated_at, like the touch_updated_at trigger.
          cloud.rows.set(key, { ...(prev ?? {}), ...op.payload, updatedAt: new Date(cloud.clock).toISOString(), __table: op.table, __user: userId });
          ok.push(op.id);
        }
        return ok;
      },
      async pullChanges(lastSyncedAt: Date | null, cursors?: PullCursors) {
        cloud.pulls.push(cursors);
        const res: SyncPullResponse = { accounts: [], categories: [], ledger: [], goals: [], devices: [], userPreferences: [], auditLogs: [], generic: {} };
        for (const r of cloud.rows.values()) {
          if (r.__user !== userId) continue;
          const c = cursors?.[r.__table as PullTableKey];
          const since = c !== undefined ? c : lastSyncedAt;
          // Inclusive bound, like the adapter's gte.
          if (since && new Date(r.updatedAt).getTime() < since.getTime()) continue;
          const { __table, __user, ...row } = r;
          if (CORE_REMOTE[__table]) (res[CORE_REMOTE[__table]] as Row[]).push(row);
          else if ((GENERIC_TABLES as readonly string[]).includes(__table)) {
            (res.generic![__table as GenericTable] ??= []).push(row as GenericRecord);
          }
        }
        return res;
      }
    };
  }

  /** Put a row straight into the cloud (another device's write), with a chosen server updated_at. */
  insertRaw(userId: string, table: string, row: Row, updatedAt: string) {
    this.rows.set(`${userId}|${table}|${row.id}`, { ...row, updatedAt, __table: table, __user: userId });
  }

  count(userId: string, table: string) {
    return [...this.rows.values()].filter(r => r.__user === userId && r.__table === table).length;
  }
}
