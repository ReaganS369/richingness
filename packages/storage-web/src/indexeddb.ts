import Dexie, { Table } from 'dexie';
import { Account, LedgerOperation } from '@repo/module-finance';
import { BudgetCategory } from '@repo/module-budget';
import { SavingGoal } from '@repo/module-goals';
import { PendingOperation } from '@repo/sync';
import {
  IRepository,
  IScopedRepository,
  Device,
  UserPreferences,
  AuditLog,
  GenericTable,
  GenericRecord,
  GENERIC_TABLES,
  CoreTable,
  RepoTable
} from '@repo/database';

/** Dexie table property for each generic synced collection. */
const GENERIC_DEXIE: Record<GenericTable, string> = {
  income_sources: 'incomeSources',
  scheduled_spends: 'scheduledSpends',
  category_borrows: 'categoryBorrows',
  borrow_repayments: 'borrowRepayments',
  recovery_events: 'recoveryEvents',
  user_settings: 'userSettings'
};

type GenericRow = GenericRecord & { userId: string; pk: string };

class RichingnessDexie extends Dexie {
  accounts!: Table<Account & { userId: string }, string>;
  categories!: Table<BudgetCategory & { userId: string }, string>;
  ledger!: Table<LedgerOperation & { userId: string }, string>;
  goals!: Table<SavingGoal & { userId: string }, string>;
  devices!: Table<Device, string>;
  userPreferences!: Table<UserPreferences, string>;
  auditLogs!: Table<AuditLog, string>;
  syncOutbox!: Table<PendingOperation & { userId: string }, string>;
  syncMetadata!: Table<{ key: string; value: string }, string>;
  incomeSources!: Table<GenericRow, string>;
  scheduledSpends!: Table<GenericRow, string>;
  categoryBorrows!: Table<GenericRow, string>;
  borrowRepayments!: Table<GenericRow, string>;
  recoveryEvents!: Table<GenericRow, string>;
  userSettings!: Table<GenericRow, string>;

  constructor() {
    super('RichingnessDB');
    this.version(1).stores({
      accounts: 'id, userId, deletedAt',
      categories: 'id, userId, parentId, deletedAt',
      ledger: 'id, userId, accountId, referenceId, deletedAt',
      goals: 'id, userId, categoryId, deletedAt',
      devices: 'deviceId, userId',
      userPreferences: 'userId',
      auditLogs: 'id, userId, timestamp',
      syncOutbox: 'id, userId, table',
      syncMetadata: 'key'
    });
    // v2: generic synced collections. Primary key is `<userId>::<id>` so two local profiles
    // (guest + signed-in) can hold rows with the same id without overwriting each other.
    this.version(2).stores({
      incomeSources: 'pk, userId, id, deletedAt',
      scheduledSpends: 'pk, userId, id, deletedAt',
      categoryBorrows: 'pk, userId, id, deletedAt',
      borrowRepayments: 'pk, userId, id, deletedAt',
      recoveryEvents: 'pk, userId, id, deletedAt',
      userSettings: 'pk, userId, id, deletedAt'
    });
  }

  generic(table: GenericTable): Table<GenericRow, string> {
    return (this as unknown as Record<string, Table<GenericRow, string>>)[GENERIC_DEXIE[table]];
  }
}

type Listener = () => void;

/** True if `a` carries a strictly newer HLC than `b` (rows without a clock are oldest). */
function isNewer(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return String(a.hlcTimestamp ?? '') > String(b.hlcTimestamp ?? '');
}

export class WebRepository implements IRepository {
  private db: RichingnessDexie;
  private listeners: Map<string, Set<Listener>> = new Map();

  constructor() {
    this.db = new RichingnessDexie();
  }

  public forUser(userId: string): IScopedRepository {
    return new WebScopedRepository(this.db, userId, this.notify.bind(this));
  }

  public async rekeyUser(fromUserId: string, toUserId: string): Promise<number> {
    if (fromUserId === toUserId) return 0;
    let moved = 0;
    const db = this.db;
    const coreTables = [db.accounts, db.categories, db.ledger, db.goals, db.devices, db.auditLogs] as unknown as Table<Record<string, unknown>, string>[];
    const genericTables = GENERIC_TABLES.map(t => db.generic(t));
    await db.transaction('rw', [...coreTables, ...genericTables, db.syncOutbox, db.userPreferences], async () => {
      for (const table of coreTables) {
        const rows = await table.where('userId').equals(fromUserId).toArray();
        const keyPath = table.schema.primKey.keyPath as string;
        for (const row of rows) {
          // These tables are keyed by id alone. Never let the guest copy replace a signed-in row
          // with the same key unless the guest copy is newer by clock.
          const existing = await table.get(row[keyPath] as string);
          if (existing && existing.userId === toUserId && !isNewer(row, existing)) continue;
          await table.put({ ...row, userId: toUserId });
          moved++;
        }
      }
      // Preferences are keyed by userId: move the guest's unless the account already has its own.
      const guestPrefs = await db.userPreferences.get(fromUserId);
      if (guestPrefs) {
        const existingPrefs = await db.userPreferences.get(toUserId);
        if (!existingPrefs) {
          await db.userPreferences.put({ ...guestPrefs, userId: toUserId });
          moved++;
        }
        await db.userPreferences.delete(fromUserId);
      }
      for (const table of genericTables) {
        const rows = await table.where('userId').equals(fromUserId).toArray();
        for (const row of rows) {
          // Keep the signed-in copy if the same record already exists there.
          const targetPk = `${toUserId}::${row.id}`;
          const existing = await table.get(targetPk);
          if (!existing) {
            await table.put({ ...row, userId: toUserId, pk: targetPk });
            moved++;
          }
          await table.delete(row.pk);
        }
      }
      // The old owner's outbox is meaningless now; the caller re-enqueues a full push.
      const stale = await db.syncOutbox.where('userId').equals(fromUserId).primaryKeys();
      await db.syncOutbox.bulkDelete(stale as string[]);
    });
    this.notify(['accounts', 'categories', 'ledger', 'goals', 'user_preferences', ...GENERIC_TABLES]);
    return moved;
  }

  public subscribe(tables: RepoTable[], callback: () => void): () => void {
    for (const t of tables) {
      if (!this.listeners.has(t)) {
        this.listeners.set(t, new Set());
      }
      this.listeners.get(t)!.add(callback);
    }
    return () => {
      for (const t of tables) {
        this.listeners.get(t)?.delete(callback);
      }
    };
  }

  private pendingTables = new Set<string>();
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Listeners re-read tables, so they must never run inside the writer's transaction (their
   * queries would outlive it and Dexie aborts with PrematureCommitError). Notifications are
   * coalesced and delivered on a macrotask, outside any transaction zone.
   */
  private notify(tables: string[]) {
    for (const t of tables) this.pendingTables.add(t);
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      const fired = [...this.pendingTables];
      this.pendingTables.clear();
      const notified = new Set<Listener>();
      for (const t of fired) {
        const list = this.listeners.get(t);
        if (list) for (const cb of list) notified.add(cb);
      }
      Dexie.ignoreTransaction(() => {
        for (const cb of notified) cb();
      });
    }, 0);
  }

  public async closeAndWipe(): Promise<void> {
    this.listeners.clear();
    try {
      this.db.close();
      await this.db.delete();
    } catch {
      // ignore
    }
  }
}

class WebScopedRepository implements IScopedRepository {
  private db: RichingnessDexie;
  private userId: string;
  private notify: (tables: string[]) => void;

  constructor(db: RichingnessDexie, userId: string, notify: (tables: string[]) => void) {
    this.db = db;
    this.userId = userId;
    this.notify = notify;
  }

  public async runInTransaction<T>(callback: (txn: IScopedRepository) => Promise<T>): Promise<T> {
    const allTables = [
      this.db.accounts,
      this.db.categories,
      this.db.ledger,
      this.db.goals,
      this.db.devices,
      this.db.userPreferences,
      this.db.auditLogs,
      this.db.syncOutbox,
      this.db.syncMetadata,
      ...GENERIC_TABLES.map(t => this.db.generic(t))
    ];
    return this.db.transaction('rw', allTables, async () => {
      return callback(this);
    });
  }

  public async getAccounts(): Promise<Account[]> {
    return this.db.accounts
      .where('userId')
      .equals(this.userId)
      .filter((a: any) => !a.deletedAt)
      .toArray();
  }

  public async saveAccount(account: Account): Promise<void> {
    const record = { ...account, userId: this.userId };
    await this.db.accounts.put(record);
    this.notify(['accounts']);
  }

  public async getCategories(): Promise<BudgetCategory[]> {
    return this.db.categories
      .where('userId')
      .equals(this.userId)
      .filter((c: any) => !c.deletedAt)
      .toArray();
  }

  public async saveCategory(category: BudgetCategory): Promise<void> {
    const record = { ...category, userId: this.userId };
    await this.db.categories.put(record);
    this.notify(['categories']);
  }

  public async getLedger(): Promise<LedgerOperation[]> {
    return this.db.ledger
      .where('userId')
      .equals(this.userId)
      .filter((l: any) => !l.deletedAt)
      .toArray();
  }

  public async saveTransaction(op: LedgerOperation): Promise<void> {
    const record = { ...op, userId: this.userId };
    await this.db.ledger.put(record);
    this.notify(['ledger']);
  }

  public async getGoals(): Promise<SavingGoal[]> {
    return this.db.goals
      .where('userId')
      .equals(this.userId)
      .filter((g: any) => !g.deletedAt)
      .toArray();
  }

  public async saveGoal(goal: SavingGoal): Promise<void> {
    const record = { ...goal, userId: this.userId };
    await this.db.goals.put(record);
    this.notify(['goals']);
  }

  public async getPreferences(): Promise<UserPreferences | null> {
    const record = await this.db.userPreferences.get(this.userId);
    return record || null;
  }

  public async savePreferences(prefs: UserPreferences): Promise<void> {
    const record = { ...prefs, userId: this.userId };
    await this.db.userPreferences.put(record);
    this.notify(['user_preferences']);
  }

  public async getDevices(): Promise<Device[]> {
    return this.db.devices
      .where('userId')
      .equals(this.userId)
      .toArray();
  }

  public async saveDevice(device: Device): Promise<void> {
    const record = { ...device, userId: this.userId };
    await this.db.devices.put(record);
    this.notify(['devices']);
  }

  public async getAuditLogs(): Promise<AuditLog[]> {
    return this.db.auditLogs
      .where('userId')
      .equals(this.userId)
      .toArray();
  }

  public async saveAuditLog(log: AuditLog): Promise<void> {
    const record = { ...log, userId: this.userId };
    await this.db.auditLogs.put(record);
    this.notify(['audit_log']);
  }

  public async getRecords<T extends GenericRecord = GenericRecord>(table: GenericTable, includeDeleted = false): Promise<T[]> {
    const rows = await this.db.generic(table).where('userId').equals(this.userId).toArray();
    return rows
      .filter(r => includeDeleted || !r.deletedAt)
      .map(({ pk: _pk, userId: _u, ...rest }) => rest as unknown as T);
  }

  public async saveRecord(table: GenericTable, record: GenericRecord): Promise<void> {
    await this.db.generic(table).put({ ...record, userId: this.userId, pk: `${this.userId}::${record.id}` });
    this.notify([table]);
  }

  public async getAllRows(table: CoreTable): Promise<Record<string, unknown>[]> {
    const t = (this.db as unknown as Record<string, Table<Record<string, unknown>, string>>)[table];
    return t.where('userId').equals(this.userId).toArray();
  }

  public async getPendingOperations(): Promise<PendingOperation[]> {
    return this.db.syncOutbox
      .where('userId')
      .equals(this.userId)
      .toArray();
  }

  public async enqueueOperation(op: PendingOperation): Promise<void> {
    const record = { ...op, userId: this.userId };
    await this.db.syncOutbox.put(record);
    this.notify(['sync_outbox']);
  }

  public async dequeueOperations(ids: string[]): Promise<void> {
    await this.db.syncOutbox.bulkDelete(ids);
    this.notify(['sync_outbox']);
  }

  public async incrementOperationAttempts(ids: string[]): Promise<void> {
    await this.db.transaction('rw', this.db.syncOutbox, async () => {
      for (const id of ids) {
        const op = await this.db.syncOutbox.get(id);
        if (op) {
          op.attempts++;
          await this.db.syncOutbox.put(op);
        }
      }
    });
    this.notify(['sync_outbox']);
  }

  public async getMetadata(key: string): Promise<string | null> {
    const scopedKey = `${this.userId}::${key}`;
    const record = await this.db.syncMetadata.get(scopedKey);
    return record ? record.value : null;
  }

  public async saveMetadata(key: string, value: string): Promise<void> {
    const scopedKey = `${this.userId}::${key}`;
    await this.db.syncMetadata.put({ key: scopedKey, value });
  }
}
