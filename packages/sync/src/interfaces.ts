import { 
  Account, 
  LedgerOperation, 
  BudgetCategory, 
  SavingGoal, 
  Device, 
  UserPreferences, 
  AuditLog,
  GenericTable,
  GenericRecord,
  CoreTable
} from '@repo/database';
import { PendingOperation } from './outbox.js';

export type SyncState = 'offline' | 'connecting' | 'pulling' | 'pushing' | 'synced' | 'failed' | 'conflict';

export interface SyncStatusEvent {
  state: SyncState;
  lastSyncedAt?: Date;
  errorMessage?: string;
  pendingCount?: number;
  /** Ops that exhausted their retries and wait for `retryDeadLetters()`. */
  deadCount?: number;
}

/** Tables pulled from the server; each keeps its own pull cursor (`pullCursor:<table>`). */
export type PullTableKey = CoreTable | 'devices' | 'user_preferences' | GenericTable;

/** Per-table lower bound (inclusive) for a pull. Missing/null means "from the beginning". */
export type PullCursors = Partial<Record<PullTableKey, Date | null>>;

/**
 * Thrown by an adapter when a push batch hit a transient failure (network, server down). The ops
 * in `successIds` did reach the server; the rest are retried without counting as failed attempts.
 */
export class TransientSyncError extends Error {
  public readonly successIds: string[];
  constructor(message: string, successIds: string[] = []) {
    super(message);
    this.name = 'TransientSyncError';
    this.successIds = successIds;
  }
}

export interface SyncPullResponse {
  accounts: Array<Account & { userId: string; hlcTimestamp: string; updatedAt: string; deletedAt?: string | null }>;
  categories: Array<BudgetCategory & { userId: string; hlcTimestamp: string; updatedAt: string; deletedAt?: string | null }>;
  ledger: Array<LedgerOperation & { userId: string; hlcTimestamp: string; updatedAt: string; deletedAt?: string | null }>;
  goals: Array<SavingGoal & { userId: string; hlcTimestamp: string; updatedAt: string; deletedAt?: string | null }>;
  devices: Array<Device & { hlcTimestamp: string }>;
  userPreferences: Array<UserPreferences & { hlcTimestamp: string }>;
  auditLogs: Array<AuditLog & { hlcTimestamp: string }>;
  /** Income sources, scheduled spends, borrows, repayments, recovery events, settings. */
  generic?: Partial<Record<GenericTable, GenericRecord[]>>;
}

export interface ISyncAdapter {
  pushOperations(operations: PendingOperation[]): Promise<string[]>; // Returns successfully pushed operation IDs
  /**
   * Rows of the signed-in user changed at or after the cursor. With `cursors`, each table uses its
   * own entry (falling back to `lastSyncedAt`). Must return every matching row (page internally).
   */
  pullChanges(lastSyncedAt: Date | null, cursors?: PullCursors): Promise<SyncPullResponse>;
  verifySchema(): Promise<{ valid: boolean, missingTables: string[] }>;
}

export interface ISyncEngine {
  onStatusChange(callback: (status: SyncStatusEvent) => void): () => void;
  sync(): Promise<void>;
  enqueueOperation(
    table: string,
    operationType: 'insert' | 'update' | 'delete',
    payload: Record<string, unknown>
  ): Promise<void>;
  connect(): void;
  disconnect(): void;
}
