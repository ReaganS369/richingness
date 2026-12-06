import { IScopedRepository, GENERIC_TABLES, GenericTable, CoreTable, PendingOperation } from '@repo/database';
import {
  ISyncEngine,
  ISyncAdapter,
  SyncState,
  SyncStatusEvent,
  PullTableKey,
  PullCursors,
  TransientSyncError
} from './interfaces.js';
import { resolveConflict } from './conflict.js';
import { HLC } from './hlc.js';

type AnyRecord = Record<string, any>;

const CORE_TABLES: CoreTable[] = ['accounts', 'categories', 'ledger', 'goals'];

/** Every table with its own pull cursor. */
export const PULL_TABLES: readonly PullTableKey[] = [...CORE_TABLES, 'devices', 'user_preferences', ...GENERIC_TABLES];

/** Metadata key of a table's pull cursor. The legacy single key `pullCursor` seeds every table. */
export const pullCursorKey = (table: PullTableKey) => `pullCursor:${table}`;

export interface SyncEngineOptions {
  /** Failed attempts before an op is moved to the dead-letter state. Default 8. */
  maxAttempts?: number;
  /** First retry delay; doubles per failed attempt. Default 15 s. */
  baseBackoffMs?: number;
  /** Retry delay cap. Default 30 min. */
  maxBackoffMs?: number;
  /** Re-read this much before each table's cursor to cover commit-order skew of server now(). Default 5 s. */
  pullOverlapMs?: number;
  /** Clock (tests). */
  now?: () => number;
}

const isDead = (op: PendingOperation) => !!op.deadAt;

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
  private maxAttempts: number;
  private baseBackoffMs: number;
  private maxBackoffMs: number;
  private pullOverlapMs: number;
  private now: () => number;

  constructor(repo: IScopedRepository, adapter: ISyncAdapter, deviceId: string, options: SyncEngineOptions = {}) {
    this.repo = repo;
    this.adapter = adapter;
    this.deviceId = deviceId;
    this.maxAttempts = options.maxAttempts ?? 8;
    this.baseBackoffMs = options.baseBackoffMs ?? 15_000;
    this.maxBackoffMs = options.maxBackoffMs ?? 30 * 60_000;
    this.pullOverlapMs = options.pullOverlapMs ?? 5_000;
    this.now = options.now ?? (() => Date.now());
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

  private setState(state: SyncState, errorMessage?: string, pendingCount?: number, deadCount?: number) {
    this.state = {
      state,
      lastSyncedAt: this.state.lastSyncedAt,
      errorMessage,
      pendingCount: pendingCount !== undefined ? pendingCount : this.state.pendingCount,
      deadCount: deadCount !== undefined ? deadCount : this.state.deadCount
    };
    this.listeners.forEach(cb => cb(this.state));
  }

  /** Outbox split into ops still being retried and dead letters. */
  private async outboxCounts(): Promise<{ live: PendingOperation[]; dead: number }> {
    const ops = await this.repo.getPendingOperations();
    const live = ops.filter(o => !isDead(o));
    return { live, dead: ops.length - live.length };
  }

  /** Ops that exhausted their retries. They stay in the outbox until `retryDeadLetters()`. */
  public async getDeadLetterCount(): Promise<number> {
    return (await this.outboxCounts()).dead;
  }

  /** Give every dead-lettered op a fresh set of attempts. Returns how many were revived; call `sync()` after. */
  public async retryDeadLetters(): Promise<number> {
    const ops = (await this.repo.getPendingOperations()).filter(isDead);
    for (const op of ops) {
      const { deadAt: _d, nextAttemptAt: _n, ...rest } = op;
      await this.repo.enqueueOperation({ ...rest, attempts: 0 });
    }
    const { live, dead } = await this.outboxCounts();
    this.setState(this.state.state, this.state.errorMessage, live.length, dead);
    return ops.length;
  }

  /** Count a failed attempt: schedule the next try with exponential backoff, or dead-letter the op. */
  private async recordFailures(ops: PendingOperation[]): Promise<void> {
    const now = this.now();
    for (const op of ops) {
      const attempts = (op.attempts ?? 0) + 1;
      const { nextAttemptAt: _n, deadAt: _d, ...rest } = op;
      if (attempts >= this.maxAttempts) {
        await this.repo.enqueueOperation({ ...rest, attempts, deadAt: new Date(now).toISOString() });
      } else {
        const delay = Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** (attempts - 1));
        await this.repo.enqueueOperation({ ...rest, attempts, nextAttemptAt: new Date(now + delay).toISOString() });
      }
    }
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
      const initial = await this.outboxCounts();
      this.setState('connecting', undefined, initial.live.length, initial.dead);

      // 1. Pull. Every table has its own cursor, so rows of one table can't be skipped because
      //    another table moved further ahead. Each cursor is re-read with an overlap window to
      //    cover commit-order skew; merges are idempotent, so rows seen twice are harmless.
      this.setState('pulling');
      const legacyCursor = await this.repo.getMetadata('pullCursor');
      const stored = new Map<PullTableKey, number | null>();
      const cursors: PullCursors = {};
      for (const table of PULL_TABLES) {
        const raw = (await this.repo.getMetadata(pullCursorKey(table))) || legacyCursor;
        const t = raw ? Date.parse(raw) : NaN;
        const value = Number.isFinite(t) ? t : null;
        stored.set(table, value);
        cursors[table] = value === null ? null : new Date(Math.max(0, value - this.pullOverlapMs));
      }
      const all = PULL_TABLES.map(t => cursors[t]);
      const oldest = all.some(c => !c) ? null : new Date(Math.min(...all.map(c => c!.getTime())));
      const remote = await this.adapter.pullChanges(oldest, cursors);

      const maxSeen = new Map<PullTableKey, number | null>(stored);
      let maxRemoteHlc = '';
      const track = (table: PullTableKey, rows: AnyRecord[]) => {
        for (const r of rows) {
          if (typeof r.hlcTimestamp === 'string' && r.hlcTimestamp > maxRemoteHlc) maxRemoteHlc = r.hlcTimestamp;
          const t = r.updatedAt ? new Date(r.updatedAt).getTime() : NaN;
          if (!Number.isFinite(t)) continue;
          const prev = maxSeen.get(table);
          if (prev === null || prev === undefined || t > prev) maxSeen.set(table, t);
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
          track(table, rows);
          const local = await txn.getAllRows(table);
          await this.mergeList(rows, local, 'id', save);
        }

        for (const table of GENERIC_TABLES) {
          const rows = (remote.generic?.[table] ?? []) as AnyRecord[];
          if (!rows.length) continue;
          track(table, rows);
          const local = await txn.getRecords(table, true);
          await this.mergeList(rows, local as AnyRecord[], 'id', r => txn.saveRecord(table, r as any));
        }

        if (remote.userPreferences.length) {
          track('user_preferences', remote.userPreferences as AnyRecord[]);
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
          track('devices', remote.devices as AnyRecord[]);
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

        // Move the local clock past every clock seen, so the next local edit (or delete) is
        // newer than anything already on the server and isn't skipped by its clock guard.
        if (maxRemoteHlc) await this.receiveClock(maxRemoteHlc, txn);

        // Each cursor only moves to the newest row that table actually delivered.
        for (const table of PULL_TABLES) {
          const t = maxSeen.get(table);
          if (t === null || t === undefined) continue;
          await txn.saveMetadata(pullCursorKey(table), new Date(t).toISOString());
        }
      });

      // 2. Push. Ops in backoff or dead-lettered are skipped. A pushed op whose clock is older than
      //    the server row is ignored by the server; the next pull's overlap brings the winner back.
      this.setState('pushing');
      const nowMs = this.now();
      const dueOps = (await this.repo.getPendingOperations()).filter(
        o => !isDead(o) && (!o.nextAttemptAt || Date.parse(o.nextAttemptAt) <= nowMs)
      );
      let failedCount = 0;
      if (dueOps.length > 0) {
        const ordered = [...dueOps].sort((a, b) => a.hlcTimestamp.localeCompare(b.hlcTimestamp));
        let successIds: string[];
        try {
          successIds = await this.adapter.pushOperations(ordered);
        } catch (err: any) {
          // Batch-level failures (network, not signed in) don't count against an op's attempts;
          // the pass fails and the worker tries again on its next tick.
          if (err instanceof TransientSyncError || Array.isArray(err?.successIds)) {
            await this.repo.dequeueOperations(err.successIds ?? []);
          }
          throw err;
        }
        await this.repo.dequeueOperations(successIds);
        const ok = new Set(successIds);
        const failed = ordered.filter(o => !ok.has(o.id));
        failedCount = failed.length;
        if (failed.length > 0) await this.recordFailures(failed);
      }

      const now = new Date();
      this.state.lastSyncedAt = now;
      await this.repo.saveMetadata('lastSyncedAt', now.toISOString());
      const { live, dead } = await this.outboxCounts();
      const retrying = live.filter(o => (o.attempts ?? 0) > 0).length;
      if (failedCount > 0 || retrying > 0 || dead > 0) {
        const n = (k: number) => `${k} change${k === 1 ? '' : 's'}`;
        const parts: string[] = [];
        if (dead > 0) parts.push(`${n(dead)} could not be uploaded`);
        if (retrying > 0) parts.push(`${n(retrying)} will be retried`);
        this.setState('failed', parts.join('; '), live.length, dead);
      } else {
        this.setState('synced', undefined, live.length, dead);
      }
    } catch (err: any) {
      console.warn('Synchronization pass failed:', err?.message ?? err);
      const { live, dead } = await this.outboxCounts().catch(() => ({ live: [] as PendingOperation[], dead: 0 }));
      this.setState('failed', err?.message || 'Unknown network error', live.length, dead);
    }
  }

  private async receiveClock(remote: string, repo: IScopedRepository): Promise<void> {
    let remoteHlc: HLC;
    try {
      remoteHlc = HLC.parse(remote);
    } catch {
      return;
    }
    if (!Number.isFinite(remoteHlc.ts) || !Number.isFinite(remoteHlc.count)) return;
    const clockStateStr = await repo.getMetadata('hlcClockState');
    const localHlc = clockStateStr ? HLC.parse(clockStateStr) : new HLC(Date.now(), 0, this.deviceId);
    if (HLC.compare(remoteHlc, localHlc) <= 0) return;
    const next = HLC.receive(localHlc, remoteHlc, Date.now());
    await repo.saveMetadata('hlcClockState', new HLC(next.ts, next.count, this.deviceId).toString());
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
    if (operationType === 'delete') {
      // A delete that carries the whole row can be upserted as a tombstone, so it lands even if
      // the server never had the row (and the row can't come back from another device).
      const local = await this.localRowFor(table, payload);
      for (const [k, v] of Object.entries(local)) {
        if (payload[k] === undefined) payload[k] = v;
      }
    }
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

    const { live, dead } = await this.outboxCounts();
    this.setState(this.state.state, this.state.errorMessage, live.length, dead);
  }

  /** Data fields of the local copy of a record (no clock/owner fields), or {} if unknown. */
  private async localRowFor(table: string, payload: Record<string, unknown>): Promise<AnyRecord> {
    const id = payload.id;
    if (typeof id !== 'string') return {};
    let row: AnyRecord | undefined;
    if ((CORE_TABLES as string[]).includes(table)) {
      row = (await this.repo.getAllRows(table as CoreTable)).find(r => r.id === id);
    } else if ((GENERIC_TABLES as readonly string[]).includes(table)) {
      row = (await this.repo.getRecords(table as GenericTable, true)).find(r => r.id === id);
    }
    if (!row) return {};
    const { hlcTimestamp: _h, updatedAt: _u, deletedAt: _d, userId: _o, pk: _p, ...data } = row;
    return data;
  }

  /**
   * Queue every local row (soft-deleted ones too) for upload. Used after a guest upgrade so the
   * cloud receives the full local history, not just what happened to be in the outbox. Rows keep
   * their own clock, so an older guest edit can't overwrite a newer cloud row; only rows that
   * were never stamped get a fresh one.
   */
  public async enqueueFullSnapshot(): Promise<number> {
    let count = 0;
    for (const table of CORE_TABLES) {
      for (const row of await this.repo.getAllRows(table)) {
        const { userId: _u, ...payload } = row as AnyRecord;
        await this.enqueueOperation(table, payload.deletedAt ? 'delete' : 'insert', { ...payload });
        count++;
      }
    }
    for (const table of GENERIC_TABLES as readonly GenericTable[]) {
      for (const row of await this.repo.getRecords(table, true)) {
        await this.enqueueOperation(table, row.deletedAt ? 'delete' : 'insert', { ...row });
        count++;
      }
    }
    const prefs = await this.repo.getPreferences();
    if (prefs) {
      await this.enqueueOperation('user_preferences', 'update', { ...(prefs as unknown as AnyRecord) });
      count++;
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
