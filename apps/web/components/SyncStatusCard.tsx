'use client';

import React from 'react';
import { Cloud, CloudOff, RefreshCw, AlertTriangle, CheckCircle2, Smartphone } from 'lucide-react';
import { useAppStore, SyncStatusType } from '../app/store';

export function describeSync(status: SyncStatusType, isGuest: boolean, error: string | null) {
  if (isGuest) return { label: 'On this device only', tone: 'muted' as const, Icon: Smartphone, detail: 'Everything stays on this device. Turn on sync to back it up and use it on other devices.' };
  switch (status) {
    case 'synced':
      return { label: 'Synced', tone: 'ok' as const, Icon: CheckCircle2, detail: 'Your data is backed up and up to date.' };
    case 'connecting':
    case 'pulling':
    case 'pushing':
    case 'syncing':
    case 'pending':
      return { label: 'Syncing…', tone: 'busy' as const, Icon: RefreshCw, detail: 'Sending and receiving changes.' };
    case 'conflict':
      return { label: 'Conflict resolved', tone: 'warn' as const, Icon: AlertTriangle, detail: 'Two devices changed the same item; the latest change was kept.' };
    case 'failed':
      return { label: 'Sync failed', tone: 'error' as const, Icon: AlertTriangle, detail: error || 'Could not reach the cloud. Changes are safe on this device.' };
    default:
      return { label: 'Offline', tone: 'muted' as const, Icon: CloudOff, detail: error || 'Changes are saved on this device and will sync when you are back online.' };
  }
}

const TONE: Record<string, string> = {
  ok: 'text-brand bg-primary/15 border-primary/30',
  busy: 'text-fg bg-surface-raised border-line',
  warn: 'text-alert bg-accent/10 border-accent/30',
  error: 'text-danger bg-danger/10 border-danger/30',
  muted: 'text-sage bg-surface-raised border-line'
};

/** Compact pill for headers. */
export function SyncPill({ onClick }: { onClick?: () => void }) {
  const { syncStatus, session, syncError, pendingChanges } = useAppStore();
  const d = describeSync(syncStatus, !!session?.isGuest, syncError);
  return (
    <button
      type="button"
      onClick={onClick}
      title={d.detail}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-2xs font-semibold ${TONE[d.tone]}`}
    >
      <d.Icon className={`w-3.5 h-3.5 ${d.tone === 'busy' ? 'animate-spin' : ''}`} />
      {d.label}
      {pendingChanges > 0 && !session?.isGuest && <span className="opacity-70">· {pendingChanges}</span>}
    </button>
  );
}

/** Settings card: status, pending count, last sync time and a retry button. */
export function SyncStatusCard({ onTurnOnSync }: { onTurnOnSync?: () => void }) {
  const { syncStatus, session, syncError, pendingChanges, deadCount, lastSyncedAt, triggerSyncPass, accountStatus } = useAppStore();
  const suspended = accountStatus === 'suspended';
  const isGuest = !!session?.isGuest;
  const d = suspended && !isGuest
    ? { label: 'Account suspended', tone: 'error' as const, Icon: AlertTriangle, detail: 'An administrator suspended this account. Your data stays on this device and can be exported, but changes will not sync. Contact support.' }
    : describeSync(syncStatus, isGuest, syncError);
  const [busy, setBusy] = React.useState(false);

  const retry = async () => {
    setBusy(true);
    try { await triggerSyncPass(); } finally { setBusy(false); }
  };

  return (
    <section aria-label="Sync status" className={`rounded-2xl border p-4 flex flex-wrap sm:flex-nowrap items-start gap-3 ${TONE[d.tone]}`}>
      <div className="w-9 h-9 rounded-xl bg-canvas/40 flex items-center justify-center shrink-0">
        {isGuest ? <Smartphone className="w-4.5 h-4.5" /> : <Cloud className="w-4.5 h-4.5" />}
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm text-fg flex items-center gap-1.5">
          {!isGuest && <d.Icon className={`w-3.5 h-3.5 ${d.tone === 'busy' ? 'animate-spin' : ''}`} />}
          {d.label}
        </p>
        <p className="text-xs text-sage mt-0.5">{d.detail}</p>
        {!isGuest && (
          <p className="text-2xs text-sage-dim mt-1">
            {pendingChanges > 0 ? `${pendingChanges} change${pendingChanges === 1 ? '' : 's'} waiting to upload · ` : ''}
            {deadCount > 0 ? `${deadCount} change${deadCount === 1 ? '' : 's'} couldn't upload · ` : ''}
            {lastSyncedAt ? `Last synced ${new Date(lastSyncedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : 'Not synced yet'}
          </p>
        )}
      </div>
      {isGuest ? (
        onTurnOnSync && (
          <button type="button" onClick={onTurnOnSync} className="btn btn-primary btn-sm w-full sm:w-auto sm:shrink-0">Turn on sync</button>
        )
      ) : (
        !suspended && (d.tone === 'error' || d.tone === 'muted' || d.tone === 'warn' || deadCount > 0) && (
          <button type="button" onClick={retry} disabled={busy} className="btn btn-outline btn-sm shrink-0" aria-label="Retry sync">
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            Retry
          </button>
        )
      )}
    </section>
  );
}
