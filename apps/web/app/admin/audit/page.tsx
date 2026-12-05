'use client';

import React, { useEffect, useState } from 'react';
import { adminApi, AuditRow, fmtDateTime } from '../adminApi';
import { PageHeader, DataTable, SearchInput, FilterBar, Pagination, Badge, ErrorBox, Column } from '../../../components/admin/AdminUI';

const PAGE = 50;
const KINDS: Array<[string, string]> = [['', 'All events'], ['admin.', 'Admin actions'], ['user.', 'User security events'], ['support.', 'Support access']];

export default function AdminAuditPage() {
  const [kind, setKind] = useState('');
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [target, setTarget] = useState('');
  const [since, setSince] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await adminApi.audit({ action: action || kind, actor, target, since: since ? new Date(since).toISOString() : undefined }, PAGE, page * PAGE);
      setRows(r.rows);
      setTotal(r.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the audit log');
    } finally { setLoading(false); }
  };
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [kind, action, actor, target, since, page]); // eslint-disable-line

  const columns: Column<AuditRow>[] = [
    { key: 'time', header: 'When', render: r => fmtDateTime(r.timestamp), className: 'whitespace-nowrap' },
    { key: 'action', header: 'Action', render: r => <Badge tone={r.action.startsWith('admin.') ? 'warn' : r.action.startsWith('support.') ? 'error' : 'muted'}>{r.action}</Badge> },
    { key: 'actor', header: 'Actor', render: r => r.actor_email ?? <span className="text-sage">system</span> },
    { key: 'target', header: 'Target', render: r => r.target_email ?? (r.entity_type !== 'user' ? `${r.entity_type}:${r.entity_id}` : <span className="text-sage">deleted user</span>) },
    {
      key: 'changes', header: 'Details', render: r => {
        const s = JSON.stringify(r.changes ?? {});
        if (s === '{}') return <span className="text-sage">—</span>;
        return open === r.id
          ? <pre className="text-2xs whitespace-pre-wrap max-w-md">{JSON.stringify(r.changes, null, 2)}</pre>
          : <button type="button" className="text-xs text-brand" onClick={e => { e.stopPropagation(); setOpen(r.id); }}>{s.length > 60 ? `${s.slice(0, 60)}…` : s}</button>;
      }
    }
  ];

  return (
    <div>
      <PageHeader title="Audit log" subtitle="Every admin action and user security event. Read-only." />
      <FilterBar>
        <select className="field h-10 w-auto" value={kind} onChange={e => { setKind(e.target.value); setPage(0); }} aria-label="Event type">
          {KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <SearchInput value={action} onChange={v => { setAction(v); setPage(0); }} placeholder="Action contains…" label="Filter by action" />
        <SearchInput value={actor} onChange={v => { setActor(v); setPage(0); }} placeholder="Actor email…" label="Filter by actor" />
        <SearchInput value={target} onChange={v => { setTarget(v); setPage(0); }} placeholder="Target email…" label="Filter by target" />
        <label className="text-xs text-sage flex items-center gap-2">Since <input type="date" className="field h-10 w-auto" value={since} onChange={e => { setSince(e.target.value); setPage(0); }} /></label>
      </FilterBar>
      {error && <ErrorBox error={error} onRetry={load} />}
      <DataTable columns={columns} rows={rows} rowKey={r => r.id} loading={loading} empty="No events match these filters." />
      <Pagination page={page} pageSize={PAGE} total={total} onPage={setPage} />
    </div>
  );
}
