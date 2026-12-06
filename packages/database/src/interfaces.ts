import { Account, LedgerOperation } from '@repo/module-finance';
import { BudgetCategory } from '@repo/module-budget';
import { SavingGoal } from '@repo/module-goals';

export { Account, LedgerOperation, BudgetCategory, SavingGoal };

export interface PendingOperation {
  id: string; // Time-ordered UUID
  table: string;
  operationType: 'insert' | 'update' | 'delete';
  payload: Record<string, unknown>;
  hlcTimestamp: string;
  attempts: number;
  /** ISO time before which a failed op is not retried (exponential backoff). */
  nextAttemptAt?: string;
  /** Set when the op exhausted its attempts; it is kept (dead letter) until retried explicitly. */
  deadAt?: string;
}

export interface IDatabaseDriver {
  /**
   * Executes a raw SQL query or prepared statement.
   */
  execute<T = unknown>(sql: string, params?: unknown[]): Promise<T[]>;

  /**
   * Checks if the database is open/accessible.
   */
  isOpen(): boolean;

  /**
   * Runs schema migration scripts.
   */
  migrate(): Promise<void>;

  /**
   * Truncates database tables (mostly for development testing).
   */
  reset(): Promise<void>;
}

// 1. Device registry model type
export interface Device {
  deviceId: string;
  userId: string;
  platform: 'web' | 'ios' | 'android' | 'desktop';
  platformVersion: string;
  deviceName: string;
  appVersion: string;
  lastSeen: Date;
  syncVersion: string;
  createdAt: Date;
  updatedAt: Date;
}

// 2. User Preferences model type
export interface UserPreferences {
  userId: string;
  theme: 'dark' | 'light';
  language: string;
  currency: string;
  numberFormat: string;
  notificationPreferences: Record<string, boolean>;
  layoutPreferences: Record<string, any>;
  updatedAt: Date;
}

// 3. Audit Log model type for operations auditing
export interface AuditLog {
  id: string; // UUID v7
  userId: string;
  action: string; // e.g. 'CREATE_ACCOUNT'
  entityType: string; // e.g. 'account'
  entityId: string;
  changes: string; // JSON payload details
  timestamp: Date;
  deviceId: string;
}

// 4. Generic synced collections (records with an id that sync like the core tables)
export const GENERIC_TABLES = [
  "income_sources",
  "scheduled_spends",
  "category_borrows",
  "borrow_repayments",
  "recovery_events",
  "user_settings"
] as const;
export type GenericTable = typeof GENERIC_TABLES[number];

export interface GenericRecord {
  id: string;
  hlcTimestamp?: string;
  updatedAt?: string;
  deletedAt?: string | null;
  [key: string]: unknown;
}

export type CoreTable = "accounts" | "categories" | "ledger" | "goals";
export type RepoTable = CoreTable | "devices" | "user_preferences" | "audit_log" | GenericTable;

// 5. Global Repository boundaries interface
export interface IRepository {
  /**
   * Spawns a user-scoped repository instance gating operations.
   */
  forUser(userId: string): IScopedRepository;

  /**
   * Pub/sub observer to react automatically to storage table changes.
   */
  subscribe(
    tables: RepoTable[],
    callback: () => void
  ): () => void;

  /**
   * Moves every local row owned by `fromUserId` to `toUserId` (guest → signed-in upgrade).
   * Returns how many rows moved. The outbox of the old owner is dropped: callers re-enqueue.
   */
  rekeyUser(fromUserId: string, toUserId: string): Promise<number>;
}

// 6. Scoped user transaction repository operation bounds
export interface IScopedRepository {
  /**
   * Runs multi-step operations in an atomic local database transaction with safe rollback.
   */
  runInTransaction<T>(callback: (txn: IScopedRepository) => Promise<T>): Promise<T>;

  // Accounts CRUD
  getAccounts(): Promise<Account[]>;
  saveAccount(account: Account): Promise<void>;

  // Categories CRUD
  getCategories(): Promise<BudgetCategory[]>;
  saveCategory(category: BudgetCategory): Promise<void>;

  // Ledger Operation entries CRUD
  getLedger(): Promise<LedgerOperation[]>;
  saveTransaction(op: LedgerOperation): Promise<void>;

  // Saving Goals CRUD
  getGoals(): Promise<SavingGoal[]>;
  saveGoal(goal: SavingGoal): Promise<void>;

  // Preferences CRUD
  getPreferences(): Promise<UserPreferences | null>;
  savePreferences(prefs: UserPreferences): Promise<void>;

  // Devices CRUD
  getDevices(): Promise<Device[]>;
  saveDevice(device: Device): Promise<void>;

  // Audit Logs CRUD
  getAuditLogs(): Promise<AuditLog[]>;
  saveAuditLog(log: AuditLog): Promise<void>;

  // Generic synced collections
  getRecords<T extends GenericRecord = GenericRecord>(table: GenericTable, includeDeleted?: boolean): Promise<T[]>;
  saveRecord(table: GenericTable, record: GenericRecord): Promise<void>;

  // Every row of a core table, soft-deleted ones included (full re-push after a guest upgrade)
  getAllRows(table: CoreTable): Promise<Record<string, unknown>[]>;

  // Sync outbox queue methods
  getPendingOperations(): Promise<PendingOperation[]>;
  enqueueOperation(op: PendingOperation): Promise<void>;
  dequeueOperations(ids: string[]): Promise<void>;
  incrementOperationAttempts(ids: string[]): Promise<void>;

  // Sync Metadata key/value cache
  getMetadata(key: string): Promise<string | null>;
  saveMetadata(key: string, value: string): Promise<void>;
}
