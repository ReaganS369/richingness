'use client';

import React, { useEffect, useState } from 'react';
import { X, Download, LogOut, ShieldCheck, Ban, RotateCcw, Trash2, Eye } from 'lucide-react';
import { adminApi, AdminUserRow, AdminUserDetail, downloadJson, fmtDate, fmtDateTime } from '../adminApi';
import { PageHeader, DataTable, SearchInput, FilterBar, Pagination, Badge, ErrorBox, Notice, Column } from '../../../components/admin/AdminUI';

const PAGE = 25;

export default function AdminUsersPage() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<AdminUserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(search.trim()); setPage(0); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await adminApi.listUsers(debounced, PAGE, page * PAGE);
      setRows(r);
      setTotal(r[0]?.total_count ?? 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load users');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, [debounced, page]); // eslint-disable-line

  const columns: Column<AdminUserRow>[] = [
    { key: 'email', header: 'Email', render: r => <span className="font-medium">{r.email || <span className="text-sage">No email · {r.user_id.slice(0, 8)}</span>}</span> },
    { key: 'name', header: 'Name', render: r => r.display_name || <span className="text-sage">—</span> },
    { key: 'role', header: 'Role', render: r => <Badge tone={r.role === 'admin' ? 'brand' : r.role === 'support' ? 'ok' : 'muted'}>{r.role}</Badge> },
    { key: 'status', header: 'Status', render: r => <Badge tone={r.status === 'suspended' ? 'error' : 'ok'}>{r.status}</Badge> },
    { key: 'created', header: 'Created', render: r => fmtDate(r.created_at), className: 'whitespace-nowrap' },
    { key: 'seen', header: 'Last seen', render: r => fmtDateTime(r.last_seen_at), className: 'whitespace-nowrap' },
    { key: 'devices', header: 'Devices', render: r => <span className="num-display">{r.device_count}</span>, className: 'text-right' }
  ];

  return (
    <div>
      <PageHeader title="Users" subtitle="Search, inspect and manage accounts. Every action is recorded in the audit log." />
      <FilterBar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search by email, name or user id" label="Search users" />
      </FilterBar>
      {error && <ErrorBox error={error} onRetry={load} />}
      <DataTable columns={columns} rows={rows} rowKey={r => r.user_id} onRowClick={r => setSelected(r.user_id)} loading={loading} empty={debounced ? 'No users match that search.' : 'No users yet.'} />
      <Pagination page={page} pageSize={PAGE} total={total} onPage={setPage} />
      {selected && <UserDrawer userId={selected} onClose={() => setSelected(null)} onChanged={load} />}
    </div>
  );
}

function UserDrawer({ userId, onClose, onChanged }: { userId: string; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ msg: string; tone: 'ok' | 'error' } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const [ledger, setLedger] = useState<Array<Record<string, unknown>> | null>(null);

  const load = async () => {
    setError(null);
    try { setDetail(await adminApi.userDetail(userId)); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load user'); }
  };
  useEffect(() => { void load(); }, [userId]); // eslint-disable-line

  const flash = (msg: string, tone: 'ok' | 'error' = 'ok') => { setNotice({ msg, tone }); setTimeout(() => setNotice(null), 3000); };
  const act = async (name: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(name);
    try {
      await fn();
      flash(done);
      await load();
      onChanged();
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Action failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const p = detail?.profile;
  // Phone-only accounts have no email; the server also accepts the user id as confirmation.
  const deleteConfirm = detail?.email || userId;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/60" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label="User details" className="w-full max-w-xl h-full overflow-y-auto bg-surface border-l border-line p-6 space-y-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-fg truncate">{detail ? (detail.email || detail.user_id) : 'Loading…'}</h2>
            <p className="text-xs text-sage">{userId}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg text-sage hover:text-fg hover:bg-surface-raised"><X className="w-5 h-5" /></button>
        </div>
        {error && <ErrorBox error={error} onRetry={load} />}
        {detail && (
          <>
            <section className="grid grid-cols-2 gap-3 text-sm">
              <div><p className="text-xs text-sage">Name</p><p className="text-fg">{p?.display_name || '—'}</p></div>
              <div><p className="text-xs text-sage">Role / status</p><p className="flex gap-1.5 mt-0.5"><Badge tone={p?.role === 'admin' ? 'brand' : 'muted'}>{p?.role ?? 'user'}</Badge><Badge tone={p?.status === 'suspended' ? 'error' : 'ok'}>{p?.status ?? 'active'}</Badge></p></div>
              <div><p className="text-xs text-sage">Created</p><p className="text-fg">{fmtDateTime(detail.created_at)}</p></div>
              <div><p className="text-xs text-sage">Last seen</p><p className="text-fg">{fmtDateTime(p?.last_seen_at ?? detail.last_sign_in_at)}</p></div>
              <div><p className="text-xs text-sage">Sign-in</p><p className="text-fg">{(detail.providers || []).join(', ') || 'email'}{detail.email_confirmed ? '' : ' · unconfirmed'}</p></div>
              <div><p className="text-xs text-sage">Support access</p><p className="text-fg">{p?.support_access_granted ? 'Granted by user' : 'Not granted'}</p></div>
            </section>

            <section>
              <h3 className="eyebrow mb-2">Data (counts only)</h3>
              <div className="grid grid-cols-3 gap-2">
                {Object.entries(detail.counts).map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-line p-3"><p className="text-2xs text-sage capitalize">{k.replace('_', ' ')}</p><p className="num-display text-lg font-semibold text-fg">{v}</p></div>
                ))}
              </div>
            </section>

            <section>
              <h3 className="eyebrow mb-2">Devices & sync</h3>
              {detail.devices.length === 0 && detail.diagnostics.length === 0 ? <p className="text-sm text-sage">No devices have synced yet.</p> : (
                <ul className="space-y-2 text-sm">
                  {detail.devices.map(d => {
                    const diag = detail.diagnostics.find(x => x.device_id === d.device_id);
                    return (
                      <li key={d.device_id} className="rounded-xl border border-line p-3">
                        <div className="flex justify-between gap-2"><span className="text-fg font-medium">{d.name}</span><Badge tone={diag?.sync_status === 'failed' ? 'error' : diag?.sync_status === 'synced' ? 'ok' : 'muted'}>{diag?.sync_status ?? 'unknown'}</Badge></div>
                        <p className="text-xs text-sage">{d.platform} · v{d.app_version} · last seen {fmtDateTime(d.last_seen)}</p>
                        {diag?.last_error && <p className="text-xs text-danger mt-1">{diag.last_error}</p>}
                        {diag && diag.pending_count > 0 && <p className="text-xs text-alert mt-1">{diag.pending_count} changes waiting</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section>
              <h3 className="eyebrow mb-2">Actions</h3>
              <div className="flex flex-wrap gap-2">
                {p?.status === 'suspended' ? (
                  <button type="button" disabled={!!busy} className="btn btn-outline btn-sm" onClick={() => act('restore', () => adminApi.setStatus(userId, 'active'), 'Account restored')}><RotateCcw className="w-3.5 h-3.5" /> Restore</button>
                ) : (
                  <button type="button" disabled={!!busy} className="btn btn-outline btn-sm" onClick={() => act('suspend', () => adminApi.setStatus(userId, 'suspended', 'Suspended from admin console'), 'Account suspended and signed out')}><Ban className="w-3.5 h-3.5" /> Suspend</button>
                )}
                <label className="inline-flex items-center gap-2 text-sm">
                  <ShieldCheck className="w-3.5 h-3.5 text-sage" />
                  <span className="sr-only">Role</span>
                  <select
                    className="field h-9 py-0 text-sm"
                    value={p?.role ?? 'user'}
                    disabled={!!busy}
                    onChange={e => act('role', () => adminApi.setRole(userId, e.target.value as 'user' | 'admin' | 'support'), `Role changed to ${e.target.value}`)}
                    aria-label="Change role"
                  >
                    <option value="user">user</option>
                    <option value="support">support</option>
                    <option value="admin">admin</option>
                  </select>
                </label>
                <button type="button" disabled={!!busy} className="btn btn-outline btn-sm" onClick={() => act('signout', () => adminApi.forceSignOut(userId), 'All sessions revoked')}><LogOut className="w-3.5 h-3.5" /> Force sign-out</button>
                <button type="button" disabled={!!busy} className="btn btn-outline btn-sm" onClick={() => act('export', async () => downloadJson(`richingness-export-${userId}.json`, await adminApi.exportUser(userId)), 'Export downloaded')}><Download className="w-3.5 h-3.5" /> Export data</button>
                {p?.support_access_granted && (
                  <button type="button" disabled={!!busy} className="btn btn-outline btn-sm" onClick={() => act('ledger', async () => setLedger(await adminApi.userLedger(userId)), 'Transactions loaded (logged)')}><Eye className="w-3.5 h-3.5" /> View transactions</button>
                )}
                <button type="button" disabled={!!busy} className="btn btn-danger btn-sm" onClick={() => setConfirmDelete(true)}><Trash2 className="w-3.5 h-3.5" /> Delete account</button>
              </div>
              {confirmDelete && (
                <div className="mt-3 rounded-xl border border-danger/40 bg-danger/5 p-3 space-y-2">
                  <p className="text-sm text-fg">This permanently deletes the account and all synced data. Type <b>{deleteConfirm}</b> to confirm{detail.email ? '' : ' (this account has no email, so use its user id)'}.</p>
                  <input className="field" value={typed} onChange={e => setTyped(e.target.value)} placeholder={deleteConfirm} aria-label="Type the confirmation to delete" />
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => { setConfirmDelete(false); setTyped(''); }}>Cancel</button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={typed.trim().toLowerCase() !== deleteConfirm.toLowerCase() || !!busy}
                      onClick={async () => {
                        setBusy('delete');
                        try {
                          await adminApi.deleteUser(userId, typed, 'Deleted from admin console');
                          onChanged();
                          onClose();
                        } catch (e) {
                          flash(e instanceof Error ? e.message : 'Delete failed', 'error');
                        } finally { setBusy(null); }
                      }}
                    >
                      Delete permanently
                    </button>
                  </div>
                </div>
              )}
            </section>

            {ledger && (
              <section>
                <h3 className="eyebrow mb-2">Recent transactions (with user consent)</h3>
                <pre className="text-2xs bg-canvas border border-line rounded-xl p-3 overflow-x-auto max-h-64">{JSON.stringify(ledger.slice(0, 50), null, 2)}</pre>
              </section>
            )}

            <section>
              <h3 className="eyebrow mb-2">Recent activity</h3>
              <ul className="text-xs space-y-1.5">
                {detail.recent_audit.length === 0 && <li className="text-sage">No events.</li>}
                {detail.recent_audit.map((a, i) => (
                  <li key={i} className="flex justify-between gap-3"><span className="text-fg">{a.action}{a.actor_email ? <span className="text-sage"> · {a.actor_email}</span> : null}</span><span className="text-sage whitespace-nowrap">{fmtDateTime(a.timestamp)}</span></li>
                ))}
              </ul>
            </section>
          </>
        )}
        <Notice message={notice?.msg ?? null} tone={notice?.tone} />
      </aside>
    </div>
  );
}
