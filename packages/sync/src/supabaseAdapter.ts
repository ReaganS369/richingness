import { SupabaseClient } from '@supabase/supabase-js';
import { ISyncAdapter, SyncPullResponse } from './interfaces.js';
import { PendingOperation } from './outbox.js';
import { 
  Account, 
  LedgerOperation, 
  BudgetCategory, 
  SavingGoal, 
  Device, 
  UserPreferences, 
  AuditLog,
  GENERIC_TABLES,
  GenericTable,
  GenericRecord
} from '@repo/database';

/** Fields stored as TEXT on the server that hold bigint paise locally. */
const GENERIC_BIGINT_FIELDS: Record<GenericTable, string[]> = {
  income_sources: ['amount'],
  scheduled_spends: ['amount'],
  category_borrows: ['amount'],
  borrow_repayments: ['amount'],
  recovery_events: ['deficit', 'amount'],
  user_settings: []
};

/** Server columns per generic table (besides user_id and the sync columns). Unknown local fields stay local. */
export const GENERIC_COLUMNS: Record<GenericTable, string[]> = {
  income_sources: ['id', 'name', 'amount', 'frequency', 'day_of_month', 'target_account_id', 'allocation_mode', 'target_category_id', 'is_active', 'last_processed_date'],
  scheduled_spends: ['id', 'name', 'amount', 'frequency', 'due_day', 'account_id', 'category_id', 'status', 'kind', 'start_date', 'last_paid_date', 'next_due_date'],
  category_borrows: ['id', 'from_category_id', 'to_category_id', 'amount', 'kind', 'mode', 'source', 'created_at'],
  borrow_repayments: ['id', 'lender_category_id', 'borrower_category_id', 'amount', 'trigger', 'created_at'],
  recovery_events: ['id', 'category_id', 'deficit', 'resolution', 'source_category_id', 'amount', 'mode', 'created_at'],
  user_settings: ['id', 'value']
};

const camelToSnake = (k: string) => k.replace(/[A-Z]/g, m => '_' + m.toLowerCase());
const snakeToCamel = (k: string) => k.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

/** Local-only or sync bookkeeping keys that are not copied as data columns. */
const SYNC_FIELDS = new Set(['hlcTimestamp', 'updatedAt', 'deletedAt', 'userId', 'pk']);

export class SupabaseSyncAdapter implements ISyncAdapter {
  private supabase: SupabaseClient | null = null;

  constructor(supabaseClient?: SupabaseClient) {
    if (supabaseClient) {
      this.supabase = supabaseClient;
    } else {
      console.warn('Supabase connection parameters missing. Sync adapter running in local demo mode.');
    }
  }

  public async verifySchema(): Promise<{ valid: boolean, missingTables: string[] }> {
    if (!this.supabase) {
      return { valid: false, missingTables: [] };
    }

    try {
      const { data: authData, error: authError } = await this.supabase.auth.getSession();
      if (authError || !authData.session) {
        console.warn('Sync engine: User not authenticated');
        return { valid: false, missingTables: ['not_authenticated'] };
      }

      const expectedTables = [
        'accounts',
        'budget_categories',
        'ledger_operations',
        'saving_goals',
        'devices',
        'user_preferences',
        'audit_logs',
        ...GENERIC_TABLES
      ];
      
      const missingTables: string[] = [];

      for (const table of expectedTables) {
        const { error } = await this.supabase
          .schema('richingness')
          .from(table)
          .select(table === 'devices' ? 'device_id' : table === 'user_preferences' ? 'user_id' : 'id')
          .limit(1);
          
        if (error) {
          const msg = error.message?.toLowerCase() || '';
          const code = error.code || '';
          
          if (msg.includes('schema') && msg.includes('must be one of')) {
             console.error(`Schema 'richingness' is not exposed in Supabase API settings. You must add 'richingness' to the exposed schemas list in the Supabase dashboard.`);
             return { valid: false, missingTables: ['schema_not_exposed'] };
          } else if (msg.includes('relation') || msg.includes('does not exist') || code === '42P01' || code === 'PGRST106') {
             missingTables.push(table);
          } else if (msg.includes('permission denied') || msg.includes('row level security') || code === '42501') {
             console.error(`RLS or permission issue on table ${table}:`, error.message);
             return { valid: false, missingTables: ['rls_error_or_permission_denied'] };
          } else {
             console.error(`Unexpected Supabase error verifying table ${table}:`, error);
             return { valid: false, missingTables: ['unexpected_error'] };
          }
        }
      }

      if (missingTables.length > 0) {
        console.warn('Richingness schema check failed. Missing tables:', missingTables);
        return { valid: false, missingTables };
      }

      return { valid: true, missingTables: [] };
    } catch (err: any) {
      console.error('Error executing verifySchema:', err);
      // Determine if it was a connection failure (e.g. fetch failed)
      if (err.message && (err.message.includes('fetch') || err.message.includes('network'))) {
        return { valid: false, missingTables: ['connection_failure'] };
      }
      return { valid: false, missingTables: ['unknown_error'] };
    }
  }

  // --- Pusher Outbox mappings ---
  public async pushOperations(operations: PendingOperation[]): Promise<string[]> {
    if (!this.supabase) {
      // Mock success for development offline preview
      return operations.map(o => o.id);
    }

    const successIds: string[] = [];
    const { data: sessionData } = await this.supabase.auth.getSession();
    const userId = sessionData.session?.user?.id;
    if (!userId) {
      throw new Error('Not signed in');
    }

    // Parents before children so foreign keys resolve (accounts → categories → ledger/goals → rest).
    const rank: Record<string, number> = { accounts: 0, categories: 1, ledger: 2, goals: 2 };
    const ordered = [...operations].sort((a, b) => (rank[a.table] ?? 3) - (rank[b.table] ?? 3));

    for (const op of ordered) {
      try {
        const remoteTable = this.getRemoteTableName(op.table);
        const mappedPayload: Record<string, any> = { ...this.toRemotePayload(op.table, op.payload), user_id: userId };

        let error: { message: string } | null = null;
        if (op.operationType === 'delete' && !this.isFullRecord(op.table, op.payload)) {
          // Soft delete: only the sync columns change.
          const keyCol = op.table === 'devices' ? 'device_id' : 'id';
          const keyVal = (op.payload as Record<string, unknown>)[op.table === 'devices' ? 'deviceId' : 'id'] as string;
          const res = await this.supabase
            .schema('richingness')
            .from(remoteTable)
            .update({
              deleted_at: mappedPayload.deleted_at ?? new Date().toISOString(),
              hlc_timestamp: mappedPayload.hlc_timestamp,
              updated_at: mappedPayload.updated_at
            })
            .eq('user_id', userId)
            .eq(keyCol, keyVal);
          error = res.error;
        } else {
          const res = await this.supabase
            .schema('richingness')
            .from(remoteTable)
            .upsert(mappedPayload, { onConflict: this.conflictTarget(op.table) });
          error = res.error;
        }

        if (error) {
          console.warn(`Failed to push outbox operation ${op.id} to table ${remoteTable}:`, error.message);
        } else {
          successIds.push(op.id);
        }
      } catch (err) {
        console.warn(`Error processing sync outbox operation ${op.id}:`, err);
      }
    }

    return successIds;
  }

  // --- Puller remote entries mappings ---
  public async pullChanges(lastSyncedAt: Date | null): Promise<SyncPullResponse> {
    const emptyResponse: SyncPullResponse = {
      accounts: [],
      categories: [],
      ledger: [],
      goals: [],
      devices: [],
      userPreferences: [],
      auditLogs: []
    };

    if (!this.supabase) {
      return emptyResponse;
    }

    try {
      const accounts = await this.pullTable('accounts', lastSyncedAt, this.toLocalAccount.bind(this));
      const categories = await this.pullTable('budget_categories', lastSyncedAt, this.toLocalCategory.bind(this));
      const ledger = await this.pullTable('ledger_operations', lastSyncedAt, this.toLocalTransaction.bind(this));
      const goals = await this.pullTable('saving_goals', lastSyncedAt, this.toLocalGoal.bind(this));
      const devices = await this.pullTable('devices', lastSyncedAt, this.toLocalDevice.bind(this));
      const userPreferences = await this.pullTable('user_preferences', lastSyncedAt, this.toLocalPreferences.bind(this));
      // Audit logs are server-side history (admin console); clients don't pull them.
      const auditLogs: SyncPullResponse['auditLogs'] = [];
      const generic: Partial<Record<GenericTable, GenericRecord[]>> = {};
      for (const table of GENERIC_TABLES) {
        generic[table] = await this.pullTable(table, lastSyncedAt, row => this.toLocalGeneric(table, row));
      }

      return {
        generic,
        accounts,
        categories,
        ledger,
        goals,
        devices,
        userPreferences,
        auditLogs
      };
    } catch (err) {
      console.warn('Error pulling Supabase changes:', err);
      throw err;
    }
  }

  private async pullTable<T>(
    tableName: string, 
    lastSyncedAt: Date | null, 
    mapper: (row: any) => T
  ): Promise<T[]> {
    if (!this.supabase) return [];

    let query = this.supabase.schema('richingness').from(tableName).select('*');
    if (lastSyncedAt) {
      query = query.gt('updated_at', lastSyncedAt.toISOString());
    }
    query = query.order('updated_at', { ascending: true }).limit(5000);
    query = query.order('updated_at', { ascending: true }).limit(5000);

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed to query table ${tableName}: ${error.message}`);
    }

    return (data || []).map(mapper);
  }

  // --- Helper Table Mappings ---
  private getRemoteTableName(localTable: string): string {
    switch (localTable) {
      case 'accounts': return 'accounts';
      case 'categories': return 'budget_categories';
      case 'ledger': return 'ledger_operations';
      case 'goals': return 'saving_goals';
      case 'devices': return 'devices';
      case 'user_preferences': return 'user_preferences';
      case 'audit_log': return 'audit_logs';
      default:
        if ((GENERIC_TABLES as readonly string[]).includes(localTable)) return localTable;
        throw new Error(`Unknown local table mapping: ${localTable}`);
    }
  }

  private conflictTarget(localTable: string): string {
    if (localTable === 'devices') return 'user_id,device_id';
    if (localTable === 'user_preferences') return 'user_id';
    return 'user_id,id';
  }

  /** A delete op may carry only the id; then it must not be upserted (NOT NULL columns). */
  private isFullRecord(table: string, payload: Record<string, unknown>): boolean {
    if ((GENERIC_TABLES as readonly string[]).includes(table)) {
      return Object.keys(payload).filter(k => !SYNC_FIELDS.has(k)).length > 2;
    }
    const required: Record<string, string> = { accounts: 'name', categories: 'name', ledger: 'accountId', goals: 'name' };
    const field = required[table];
    return field ? payload[field] !== undefined : false;
  }

  public toRemoteGeneric(table: GenericTable, payload: Record<string, any>): Record<string, any> {
    const out: Record<string, any> = {};
    const allowed = new Set(GENERIC_COLUMNS[table]);
    for (const [k, v] of Object.entries(payload)) {
      if (SYNC_FIELDS.has(k) || v === undefined) continue;
      const col = camelToSnake(k);
      if (!allowed.has(col)) continue;
      if (typeof v === 'bigint') out[col] = v.toString();
      else if (v instanceof Date) out[col] = v.toISOString();
      else out[col] = v;
    }
    return out;
  }

  public toLocalGeneric(table: GenericTable, row: Record<string, any>): GenericRecord {
    const out: Record<string, any> = {};
    const bigints = new Set(GENERIC_BIGINT_FIELDS[table]);
    for (const [col, v] of Object.entries(row)) {
      if (col === 'user_id') continue;
      const k = snakeToCamel(col);
      out[k] = bigints.has(k) && v !== null && v !== undefined ? BigInt(v) : v;
    }
    return out as GenericRecord;
  }

  // --- Model payload adapters (Local to Supabase Postgres schema) ---
  public toRemotePayload(table: string, payload: Record<string, any>): Record<string, any> {
    const base = {
      hlc_timestamp: payload.hlcTimestamp,
      updated_at: payload.updatedAt,
      deleted_at: payload.deletedAt || null
    };

    switch (table) {
      case 'accounts':
        return {
          ...base,
          id: payload.id,
          user_id: payload.userId,
          name: payload.name,
          type: payload.type,
          currency_code: payload.currency
        };
      case 'categories':
        return {
          ...base,
          id: payload.id,
          user_id: payload.userId,
          parent_id: payload.parentId || null,
          name: payload.name,
          rollover_mode: payload.rolloverMode,
          budget_amount: payload.budgetAmount?.toString(), // bigint to string representation
          priority: payload.priority,
          is_income: payload.isIncome,
          is_hidden: payload.isHidden,
          sort_order: payload.sortOrder
        };
      case 'ledger':
        return {
          ...base,
          id: payload.id,
          user_id: payload.userId,
          account_id: payload.accountId,
          to_account_id: payload.toAccountId || null,
          type: payload.type,
          amount: payload.amount?.toString(),
          currency_code: payload.currency,
          exchange_rate: payload.exchangeRate,
          date: payload.date instanceof Date ? payload.date.toISOString() : payload.date,
          reference_id: payload.referenceId || null,
          note: payload.note ?? null
        };
      case 'goals':
        return {
          ...base,
          id: payload.id,
          user_id: payload.userId,
          name: payload.name,
          target_amount: payload.targetAmount?.toString(),
          current_amount: payload.currentAmount?.toString(),
          monthly_contribution: payload.monthlyContribution?.toString(),
          target_date: payload.targetDate || null,
          category_id: payload.linkedCategoryId || null
        };
      case 'devices':
        return {
          hlc_timestamp: base.hlc_timestamp,
          updated_at: base.updated_at,
          device_id: payload.deviceId,
          user_id: payload.userId,
          platform: payload.platform,
          platform_version: payload.platformVersion,
          device_name: payload.deviceName,
          app_version: payload.appVersion,
          last_seen: payload.lastSeen,
          sync_version: payload.syncVersion,
          created_at: payload.createdAt
        };
      case 'user_preferences':
        return {
          hlc_timestamp: base.hlc_timestamp,
          updated_at: base.updated_at,
          user_id: payload.userId,
          theme: payload.theme,
          language: payload.language,
          currency_code: payload.currency,
          number_format: payload.numberFormat,
          notification_preferences: payload.notificationPreferences,
          layout_preferences: payload.layoutPreferences
        };
      case 'audit_log':
        return {
          hlc_timestamp: base.hlc_timestamp,
          id: payload.id,
          user_id: payload.userId,
          action: payload.action,
          entity_type: payload.entityType,
          entity_id: payload.entityId,
          changes: payload.changes,
          timestamp: payload.timestamp,
          device_id: payload.deviceId
        };
      default:
        if ((GENERIC_TABLES as readonly string[]).includes(table)) {
          return { ...base, ...this.toRemoteGeneric(table as GenericTable, payload) };
        }
        return payload;
    }
  }

  // --- Models payload adapters (Supabase Postgres schema to Local) ---
  private toLocalAccount(row: any): Account & { userId: string; hlcTimestamp: string; updatedAt: string; deletedAt?: string | null } {
    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      type: row.type,
      currency: row.currency_code,
      hlcTimestamp: row.hlc_timestamp,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at
    };
  }

  private toLocalCategory(row: any): BudgetCategory & { userId: string; hlcTimestamp: string; updatedAt: string; deletedAt?: string | null } {
    return {
      id: row.id,
      userId: row.user_id,
      parentId: row.parent_id || undefined,
      name: row.name,
      rolloverMode: row.rollover_mode,
      budgetAmount: BigInt(row.budget_amount || 0),
      priority: row.priority,
      isIncome: !!row.is_income,
      isHidden: !!row.is_hidden,
      sortOrder: row.sort_order || 0,
      hlcTimestamp: row.hlc_timestamp,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at
    };
  }

  private toLocalTransaction(row: any): LedgerOperation & { userId: string; hlcTimestamp: string; updatedAt: string; deletedAt?: string | null } {
    return {
      id: row.id,
      userId: row.user_id,
      accountId: row.account_id,
      toAccountId: row.to_account_id || undefined,
      type: row.type,
      amount: BigInt(row.amount || 0),
      currency: row.currency_code,
      exchangeRate: parseFloat(row.exchange_rate || '1.0'),
      date: new Date(row.date),
      referenceId: row.reference_id || undefined,
      ...(row.note ? { note: row.note } : {}),
      hlcTimestamp: row.hlc_timestamp,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at
    };
  }

  private toLocalGoal(row: any): SavingGoal & { userId: string; hlcTimestamp: string; updatedAt: string; deletedAt?: string | null } {
    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      targetAmount: BigInt(row.target_amount || 0),
      currentAmount: BigInt(row.current_amount || 0),
      monthlyContribution: BigInt(row.monthly_contribution || 0),
      targetDate: row.target_date ? new Date(row.target_date) : undefined,
      linkedCategoryId: row.category_id || undefined,
      hlcTimestamp: row.hlc_timestamp,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at
    };
  }

  private toLocalDevice(row: any): Device & { hlcTimestamp: string } {
    return {
      deviceId: row.device_id,
      userId: row.user_id,
      platform: row.platform,
      platformVersion: row.platform_version,
      deviceName: row.device_name,
      appVersion: row.app_version,
      lastSeen: new Date(row.last_seen),
      syncVersion: row.sync_version,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
      hlcTimestamp: row.hlc_timestamp
    };
  }

  private toLocalPreferences(row: any): UserPreferences & { hlcTimestamp: string } {
    return {
      userId: row.user_id,
      theme: row.theme,
      language: row.language,
      currency: row.currency_code,
      numberFormat: row.number_format,
      notificationPreferences: row.notification_preferences,
      layoutPreferences: row.layout_preferences,
      updatedAt: new Date(row.updated_at),
      hlcTimestamp: row.hlc_timestamp
    };
  }

  private toLocalAuditLog(row: any): AuditLog & { hlcTimestamp: string } {
    return {
      id: row.id,
      userId: row.user_id,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      changes: row.changes,
      timestamp: new Date(row.timestamp),
      deviceId: row.device_id,
      hlcTimestamp: row.hlc_timestamp
    };
  }
}
