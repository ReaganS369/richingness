'use client';

import React from 'react';
import { RefreshCw } from 'lucide-react';
import { adminApi, fmtDateTime } from './adminApi';
import { PageHeader, StatCard, ErrorBox, useAsync } from '../../components/admin/AdminUI';

function Bars({ data, label }: { data: Array<{ x: string; y: number }>; label: string }) {
  const max = Math.max(1, ...data.map(d => d.y));
  return (
    <div>
      <div className="flex items-end gap-1 h-32" role="img" aria-label={label}>
        {data.length === 0 && <p className="text-sm text-sage self-center">No data yet.</p>}
        {data.map(d => (
          <div key={d.x} className="flex-1 min-w-[6px] bg-primary/80 rounded-t" style={{ height: `${Math.max(4, (d.y / max) * 100)}%` }} title={`${d.x}: ${d.y}`} />
        ))}
      </div>
      {data.length > 0 && (
        <div className="flex justify-between text-2xs text-sage-dim mt-1"><span>{data[0].x}</span><span>{data[data.length - 1].x}</span></div>
      )}
    </div>
  );
}

export default function AdminOverviewPage() {
  const { data, error, loading, reload } = useAsync(() => adminApi.overview(), []);
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle={data ? `Updated ${fmtDateTime(data.generated_at)} · activity metrics come from anonymous, content-free events` : 'Product health at a glance'}
        actions={<button type="button" className="btn btn-outline btn-sm" onClick={() => void reload()}><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>}
      />
      {error && <ErrorBox error={error} onRetry={reload} />}

      <section aria-label="Users" className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard label="Total users" value={loading ? '…' : data?.total_users ?? 0} hint={data ? `${data.suspended_users} suspended` : undefined} />
        <StatCard label="Active devices · DAU / WAU / MAU" value={loading ? '…' : `${data?.active_devices.dau ?? 0} / ${data?.active_devices.wau ?? 0} / ${data?.active_devices.mau ?? 0}`} hint="Guests included" />
        <StatCard label="Signed-in · DAU / WAU / MAU" value={loading ? '…' : `${data?.active_accounts.dau ?? 0} / ${data?.active_accounts.wau ?? 0} / ${data?.active_accounts.mau ?? 0}`} />
        <StatCard
          label="Guest → signed-in (30 days)"
          value={loading ? '…' : pct(data?.conversion.converted ?? 0, data?.conversion.new_devices ?? 0)}
          hint={data ? `${data.conversion.converted} of ${data.conversion.new_devices} new devices` : undefined}
        />
      </section>

      <div className="grid lg:grid-cols-3 gap-4 mb-6">
        <section className="card p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold text-fg mb-3">New signups per day · last 30 days</h2>
          <Bars label="Signups per day" data={(data?.signups_per_day ?? []).map(d => ({ x: new Date(d.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), y: d.count }))} />
        </section>
        <section className="card p-4">
          <h2 className="text-sm font-semibold text-fg mb-3">Devices by platform</h2>
          <ul className="space-y-2 text-sm">
            {Object.entries(data?.devices_by_platform ?? {}).length === 0 && <li className="text-sage">No devices yet.</li>}
            {Object.entries(data?.devices_by_platform ?? {}).map(([k, v]) => (
              <li key={k} className="flex justify-between"><span className="capitalize text-fg">{k}</span><span className="num-display text-sage">{v}</span></li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <section className="card p-4">
          <h2 className="text-sm font-semibold text-fg mb-3">Sync health · last 7 days</h2>
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Devices failing" value={data?.sync_health.failed ?? 0} />
            <StatCard label="Conflicts" value={data?.sync_health.conflict ?? 0} />
            <StatCard label="Healthy" value={data?.sync_health.synced ?? 0} />
            <StatCard label="Changes waiting" value={data?.sync_health.pending_changes ?? 0} />
          </div>
        </section>
        <section className="card p-4">
          <h2 className="text-sm font-semibold text-fg mb-1">Onboarding tour</h2>
          <p className="text-xs text-sage mb-3">
            {data ? `${data.tour.started} started · ${data.tour.completed} completed (${pct(data.tour.completed, data.tour.started)}) · ${data.tour.skipped} skipped` : '…'}
          </p>
          <ol className="space-y-2">
            {[1, 2, 3, 4, 5].map(step => {
              const reached = data?.tour.steps.find(s => s.step === step)?.reached ?? 0;
              const started = data?.tour.started || 0;
              const w = started ? Math.round((reached / started) * 100) : 0;
              return (
                <li key={step} className="text-sm">
                  <div className="flex justify-between mb-1"><span className="text-fg">Step {step}{step === 5 ? ' · alerts' : ''}</span><span className="text-sage">{reached} ({started ? `${w}%` : '—'})</span></div>
                  <div className="h-1.5 rounded-full bg-line overflow-hidden"><div className="h-full bg-primary" style={{ width: `${w}%` }} /></div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </div>
  );
}
