'use client';

import React, { useState } from 'react';
import { Search, ShieldOff, ShieldCheck } from 'lucide-react';
import { adminApi, AdminUserDetail, fmtDateTime } from '../adminApi';
import { PageHeader, Badge, ErrorBox } from '../../../components/admin/AdminUI';

/**
 * Support lookup: find a user by email and see their devices, app versions and sync errors.
 * Transaction contents are never shown here; with the user's consent an admin can open them
 * from Users → View transactions (that access is logged).
 */
export default function AdminSupportPage() {
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<AdminUserDetail | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const lookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    setError(null);
    try {
      setResult(await adminApi.supportLookup(email.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed');
    } finally { setLoading(false); }
  };

  return (
    <div className="max-w-3xl">
      <PageHeader title="Support" subtitle="Look a user up by email to debug sync. No transaction contents are shown here." />
      <form onSubmit={lookup} className="flex gap-2 mb-6">
        <label className="flex items-center gap-2 bg-surface rounded-lg h-11 px-3 border border-line focus-within:border-primary flex-1">
          <Search className="w-4 h-4 text-sage" />
          <span className="sr-only">User email</span>
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="user@example.com" className="bg-transparent text-sm text-fg outline-none w-full" />
        </label>
        <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? 'Looking up…' : 'Look up'}</button>
      </form>
      {error && <ErrorBox error={error} />}
      {result === null && <p className="card p-6 text-sm text-sage">No account uses that email.</p>}
      {result && (
        <div className="space-y-4">
          <section className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-fg">{result.email}</p>
              <p className="text-xs text-sage">Joined {fmtDateTime(result.created_at)} · last seen {fmtDateTime(result.profile?.last_seen_at ?? result.last_sign_in_at)}</p>
            </div>
            <div className="flex gap-1.5">
              <Badge tone={result.profile?.status === 'suspended' ? 'error' : 'ok'}>{result.profile?.status ?? 'active'}</Badge>
              {result.profile?.support_access_granted
                ? <Badge tone="warn"><ShieldCheck className="w-3 h-3 mr-1" /> support access granted</Badge>
                : <Badge><ShieldOff className="w-3 h-3 mr-1" /> no support access</Badge>}
            </div>
          </section>
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-fg mb-3">Devices, app versions & sync errors</h2>
            {result.devices.length === 0 && result.diagnostics.length === 0 ? <p className="text-sm text-sage">This user has not synced from any device yet.</p> : (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-2xs uppercase tracking-wider text-sage"><th className="py-2">Device</th><th>App</th><th>Sync</th><th>Last error</th><th className="text-right">Updated</th></tr></thead>
                <tbody>
                  {[...new Set([...result.devices.map(d => d.device_id), ...result.diagnostics.map(d => d.device_id)])].map(id => {
                    const d = result.devices.find(x => x.device_id === id);
                    const g = result.diagnostics.find(x => x.device_id === id);
                    return (
                      <tr key={id} className="border-t border-line align-top">
                        <td className="py-2 pr-3">{d?.name ?? g?.platform ?? id}<p className="text-2xs text-sage">{d?.platform_version}</p></td>
                        <td className="pr-3">v{d?.app_version ?? g?.app_version}</td>
                        <td className="pr-3"><Badge tone={g?.sync_status === 'failed' ? 'error' : g?.sync_status === 'synced' ? 'ok' : 'muted'}>{g?.sync_status ?? '—'}</Badge>{g && g.pending_count > 0 && <p className="text-2xs text-alert mt-1">{g.pending_count} waiting</p>}</td>
                        <td className="pr-3 text-xs text-danger max-w-xs">{g?.last_error ?? <span className="text-sage">—</span>}</td>
                        <td className="text-right text-xs text-sage whitespace-nowrap">{fmtDateTime(g?.updated_at ?? d?.last_seen)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-fg mb-2">Data size</h2>
            <p className="text-sm text-sage">{Object.entries(result.counts).map(([k, v]) => `${v} ${k.replace('_', ' ')}`).join(' · ')}</p>
          </section>
        </div>
      )}
    </div>
  );
}
