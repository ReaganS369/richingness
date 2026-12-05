import { IScopedRepository, GENERIC_TABLES, GenericTable, CoreTable } from '@repo/database';
import {
  ISyncEngine,
  ISyncAdapter,
  SyncState,
  SyncStatusEvent
} from './interfaces.js';
import { resolveConflict } from './conflict.js';
import { HLC } from './hlc.js';

type AnyRecord = Record<string, any>;

/**
 * Pull → merge → push. Local writes are stamped with a hybrid logical clock and queued in the
 * outbox; remote rows are merged with last-writer-wins (delete wins) per record.
 */
export class SyncEngine implements ISyncEngine {
  private repo: IScopedRepository;
  private adapter: ISyncAdapter;
  private deviceId: string;
  private state: SyncStatusEvent = { state: 'offline', pendingCount: 0 };
  private listeners: Set<(event: SyncStatusEvent) => void> = new Set();
  private running: Promise<void> | null = null;

  constructor(repo: IScopedRepository, adapter: ISyncAdapter, deviceId: string) {
    this.repo = repo;
    this.adapter = adapter;
    this.deviceId = deviceId;
  }

  public getState(): SyncStatusEvent {
    return this.state;
  }

  public onStatusChange(callback: (status: SyncStatusEvent) => void): () => void {
    this.listeners.add(callback);
    callback(this.state);
    return () => {
      this.listeners.delete(callback);
    };
  }

  private setState(state: SyncState, errorMessage?: string, pendingCount?: number) {
    this.state = {
      state,
      lastSyncedAt: this.state.lastSyncedAt,
      errorMessage,
      pendingCount: pendingCount !== undefined ? pendingCount : this.state.pendingCount
    };
    this.listeners.forEach(cb => cb(this.state));
  }

  /** Runs one pass; concurrent callers share the pass in flight. */
  public sync(): Promise<void> {
    if (!this.running) {
      this.running = this.runPass().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async mergeList(
    remoteRows: AnyRecord[],
    localRows: AnyRecord[],
    key: string,
    save: (row: AnyRecord) => Promise<void>
  ): Promise<number> {
    let conflicts = 0;
    const byKey = new Map(localRows.map(r => [r[key], r]));
    for (const rem of remoteRows) {
      const loc = byKey.get(rem[key]);
      if (!loc) {
        await save(rem);
        continue;
      }
      const res = resolveConflict(loc as any, rem as any);
      if (res.hasConflict && res.action !== 'remote_win' && loc.hlcTimestamp && rem.hlcTimestamp && loc.hlcTimestamp !== rem.hlcTimestamp) {
        conflicts++;
      }
      if (res.action === 'remote_win') {
        await save(res.resolved as AnyRecord);
      }
    }
    return conflicts;
  }

  private async runPass(): Promise<void> {
    try {
      const ops = await this.repo.getPendingOperations();
      this.setState('connecting', undefined, ops.length);

      // 1. Pull
      this.setState('pulling');
      const cursorStr = await this.repo.getMetadata('pullCursor');
      const cursor = cursorStr ? new Date(cursorStr) : null;
      const remote = await this.adapter.pullChanges(cursor);

      let maxSeen = cursor ? cursor.getTime() : 0;
      const track = (rows: AnyRecord[]) => {
        for (const r of rows) {
          const t = r.updatedAt ? new Date(r.updatedAt).getTime() : 0;
          if (t > maxSeen) maxSeen = t;
        }
      };

      await this.repo.runInTransaction(async (txn) => {
        const core: Array<[CoreTable, AnyRecord[], (r: AnyRecord) => Promise<void>]> = [
          ['accounts', remote.accounts, r => txn.saveAccount(r as any)],
          ['categories', remote.categories, r => txn.saveCategory(r as any)],
          ['ledger', remote.ledger, r => txn.saveTransaction(r as any)],
          ['goals', remote.goals, r => txn.saveGoal(r as any)]
        ];
        for (const [table, rows, save] of core) {
          if (!rows.length) continue;
          track(rows);
          const local = await txn.getAllRows(table);
          await this.mergeList(rows, local, 'id', save);
        }

        for (const table of GENERIC_TABLES) {
          const rows = (remote.generic?.[table] ?? []) as AnyRecord[];
          if (!rows.length) continue;
          track(rows);
          const local = await txn.getRecords(table, true);
          await this.mergeList(rows, local as AnyRecord[], 'id', r => txn.saveRecord(table, r as any));
        }

        if (remote.userPreferences.length) {
          const localPrefs = await txn.getPreferences();
          for (const rem of remote.userPreferences) {
            if (!localPrefs) await txn.savePreferences(rem);
            else {
              const res = resolveConflict(localPrefs as any, rem as any);
              if (res.action === 'remote_win') await txn.savePreferences(res.resolved as any);
            }
          }
        }

        if (remote.devices.length) {
          const localDevices = await txn.getDevices();
          await this.mergeList(remote.devices as AnyRecord[], localDevices as AnyRecord[], 'deviceId', r => txn.saveDevice(r as any));
        }

        if (remote.auditLogs.length) {
          const localLogs = await txn.getAuditLogs();
          const known = new Set(localLogs.map(l => l.id));
          for (const rem of remote.auditLogs) {
            if (!known.has(rem.id)) await txn.saveAuditLog(rem);
          }
        }

        if (maxSeen > 0) {
          await txn.saveMetadata('pullCursor', new Date(maxSeen).toISOString());
        }
      });

      // 2. Push
      this.setState('pushing');
      const pendingOps = await this.repo.getPendingOperations();
      let failedCount = 0;
      if (pendingOps.length > 0) {
        const ordered = [...pendingOps].sort((a, b) => a.hlcTimestamp.localeCompare(b.hlcTimestamp));
        const batchIds = ordered.map(o => o.id);
        try {
          const successIds = await this.adapter.pushOperations(ordered);
          await this.repo.dequeueOperations(successIds);
          const failedIds = batchIds.filter(id => !successIds.includes(id));
          failedCount = failedIds.length;
          if (failedIds.length > 0) {
            await this.repo.incrementOperationAttempts(failedIds);
          }
        } catch (err: any) {
          await this.repo.incrementOperationAttempts(batchIds);
          throw err;
        }
      }

      const now = new Date();
      this.state.lastSyncedAt = now;
      await this.repo.saveMetadata('lastSyncedAt', now.toISOString());
      const finalOps = await this.repo.getPendingOperations();
      if (failedCount > 0) {
        this.setState('failed', `${failedCount} change${failedCount === 1 ? '' : 's'} could not be uploaded`, finalOps.length);
      } else {
        this.setState('synced', undefined, finalOps.length);
      }
    } catch (err: any) {
      console.warn('Synchronization pass failed:', err?.message ?? err);
      const remainingOps = await this.repo.getPendingOperations();
      this.setState('failed', err?.message || 'Unknown network error', remainingOps.length);
    }
  }

  /** Next clock value. Use it to stamp a record before saving it locally *and* queueing it. */
  public async stamp(): Promise<{ hlcTimestamp: string; updatedAt: string }> {
    const clockStateStr = await this.repo.getMetadata('hlcClockState');
    const localHlc = clockStateStr ? HLC.parse(clockStateStr) : new HLC(Date.now(), 0, this.deviceId);
    const nextHlc = HLC.increment(localHlc, Date.now());
    await this.repo.saveMetadata('hlcClockState', nextHlc.toString());
    return { hlcTimestamp: nextHlc.toString(), updatedAt: new Date().toISOString() };
  }

  public async enqueueOperation(
    table: string,
    operationType: 'insert' | 'update' | 'delete',
    payload: Record<string, unknown>
  ): Promise<void> {
    if (typeof payload.hlcTimestamp !== 'string' || !payload.hlcTimestamp) {
      const s = await this.stamp();
      payload.hlcTimestamp = s.hlcTimestamp;
      payload.updatedAt = s.updatedAt;
    }
    if (operationType === 'delete' && !payload.deletedAt) {
      payload.deletedAt = new Date().toISOString();
    }

    const opId = `op-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
    await this.repo.enqueueOperation({
      id: opId,
      table,
      operationType,
      payload,
      hlcTimestamp: payload.hlcTimestamp as string,
      attempts: 0
    });

    const finalOps = await this.repo.getPendingOperations();
    this.setState(this.state.state, this.state.errorMessage, finalOps.length);
  }

  /**
   * Queue every local row (soft-deleted ones too) for upload. Used after a guest upgrade so the
   * cloud receives the full local history, not just what happened to be in the outbox.
   */
  public async enqueueFullSnapshot(): Promise<number> {
    let count = 0;
    const core: CoreTable[] = ['accounts', 'categories', 'ledger', 'goals'];
    for (const table of core) {
      for (const row of await this.repo.getAllRows(table)) {
        const { userId: _u, ...payload } = row as AnyRecord;
        await this.enqueueOperation(table, payload.deletedAt ? 'delete' : 'insert', { ...payload, hlcTimestamp: undefined });
        count++;
      }
    }
    for (const table of GENERIC_TABLES as readonly GenericTable[]) {
      for (const row of await this.repo.getRecords(table, true)) {
        await this.enqueueOperation(table, row.deletedAt ? 'delete' : 'insert', { ...row, hlcTimestamp: undefined });
        count++;
      }
    }
    return count;
  }

  public connect(): void {
    this.setState('synced');
  }

  public disconnect(): void {
    this.setState('offline');
  }
}
