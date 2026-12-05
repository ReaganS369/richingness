'use client';

import React, { useState } from 'react';
import { Plus, Trash2, Pencil } from 'lucide-react';
import { adminApi, AnnouncementRow, fmtDateTime } from '../adminApi';
import { PageHeader, DataTable, Badge, ErrorBox, Notice, useAsync, Column } from '../../../components/admin/AdminUI';
import { Toggle } from '../../../components/ui/ScreenHeader';

type Draft = Partial<AnnouncementRow> & { title: string };
const EMPTY: Draft = { title: '', body: '', audience: 'all', active: true, starts_at: null, ends_at: null };

const toLocalInput = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString().slice(0, 16) : '');
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export default function AdminAnnouncementsPage() {
  const ann = useAsync(() => adminApi.announcements(), []);
  const flags = useAsync(() => adminApi.flags(), []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newFlag, setNewFlag] = useState({ key: '', description: '' });
  const [notice, setNotice] = useState<{ msg: string; tone: 'ok' | 'error' } | null>(null);
  const flash = (msg: string, tone: 'ok' | 'error' = 'ok') => { setNotice({ msg, tone }); setTimeout(() => setNotice(null), 3000); };

  const live = (a: AnnouncementRow) => a.active && (!a.starts_at || new Date(a.starts_at) <= new Date()) && (!a.ends_at || new Date(a.ends_at) > new Date());

  const columns: Column<AnnouncementRow>[] = [
    { key: 'title', header: 'Title', render: a => <div><p className="font-medium">{a.title}</p>{a.body && <p className="text-xs text-sage line-clamp-1">{a.body}</p>}</div> },
    { key: 'aud', header: 'Audience', render: a => <Badge>{a.audience.replace('_', ' ')}</Badge> },
    { key: 'window', header: 'Active window', render: a => <span className="text-xs text-sage">{a.starts_at ? fmtDateTime(a.starts_at) : 'now'} → {a.ends_at ? fmtDateTime(a.ends_at) : 'no end'}</span> },
    { key: 'state', header: 'State', render: a => <Badge tone={live(a) ? 'ok' : a.active ? 'warn' : 'muted'}>{live(a) ? 'live' : a.active ? 'scheduled / ended' : 'off'}</Badge> },
    {
      key: 'actions', header: '', className: 'text-right', render: a => (
        <div className="flex justify-end gap-1">
          <button type="button" aria-label={`Edit ${a.title}`} className="p-1.5 text-sage hover:text-fg" onClick={e => { e.stopPropagation(); setDraft({ ...a }); }}><Pencil className="w-4 h-4" /></button>
          <button type="button" aria-label={`Delete ${a.title}`} className="p-1.5 text-sage hover:text-danger" onClick={async e => {
            e.stopPropagation();
            try { await adminApi.deleteAnnouncement(a.id); flash('Announcement deleted'); await ann.reload(); } catch (err) { flash(err instanceof Error ? err.message : 'Delete failed', 'error'); }
          }}><Trash2 className="w-4 h-4" /></button>
        </div>
      )
    }
  ];

  const save = async () => {
    if (!draft || !draft.title.trim()) return flash('A title is required', 'error');
    try {
      await adminApi.upsertAnnouncement({ ...draft, title: draft.title.trim() });
      flash(draft.id ? 'Announcement updated' : 'Announcement created');
      setDraft(null);
      await ann.reload();
    } catch (e) { flash(e instanceof Error ? e.message : 'Save failed', 'error'); }
  };

  return (
    <div className="space-y-10">
      <section>
        <PageHeader
          title="Announcements"
          subtitle="In-app banners shown at the top of the app for the chosen audience and time window."
          actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setDraft({ ...EMPTY })}><Plus className="w-3.5 h-3.5" /> New announcement</button>}
        />
        {ann.error && <ErrorBox error={ann.error} onRetry={ann.reload} />}
        {draft && (
          <div className="card p-4 mb-4 grid md:grid-cols-2 gap-3">
            <label className="text-xs text-sage md:col-span-2">Title<input className="field mt-1" value={draft.title} maxLength={120} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
            <label className="text-xs text-sage md:col-span-2">Body<textarea className="field mt-1 min-h-[80px]" value={draft.body ?? ''} maxLength={600} onChange={e => setDraft({ ...draft, body: e.target.value })} /></label>
            <label className="text-xs text-sage">Audience
              <select className="field mt-1" value={draft.audience} onChange={e => setDraft({ ...draft, audience: e.target.value as AnnouncementRow['audience'] })}>
                <option value="all">Everyone</option><option value="guests">Guests only</option><option value="signed_in">Signed-in users</option>
              </select>
            </label>
            <div className="flex items-center gap-3 text-sm text-fg pt-5"><Toggle on={!!draft.active} onChange={v => setDraft({ ...draft, active: v })} label="Active" /> Active</div>
            <label className="text-xs text-sage">Starts<input type="datetime-local" className="field mt-1" value={toLocalInput(draft.starts_at)} onChange={e => setDraft({ ...draft, starts_at: fromLocalInput(e.target.value) })} /></label>
            <label className="text-xs text-sage">Ends<input type="datetime-local" className="field mt-1" value={toLocalInput(draft.ends_at)} onChange={e => setDraft({ ...draft, ends_at: fromLocalInput(e.target.value) })} /></label>
            <div className="md:col-span-2 flex gap-2 justify-end">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setDraft(null)}>Cancel</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={save}>Save</button>
            </div>
          </div>
        )}
        <DataTable columns={columns} rows={ann.data ?? []} rowKey={a => a.id} loading={ann.loading} empty="No announcements yet." onRowClick={a => setDraft({ ...a })} />
      </section>

      <section>
        <PageHeader title="Feature flags" subtitle="Simple on/off switches read by every client on launch." />
        {flags.error && <ErrorBox error={flags.error} onRetry={flags.reload} />}
        <ul className="card divide-y divide-line">
          {(flags.data ?? []).map(f => (
            <li key={f.key} className="flex items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="font-mono text-sm text-fg">{f.key}</p>
                <p className="text-xs text-sage">{f.description || '—'} · updated {fmtDateTime(f.updated_at)}</p>
              </div>
              <Toggle on={f.enabled} label={f.key} onChange={async v => {
                try { await adminApi.setFlag(f.key, v); flash(`${f.key} ${v ? 'on' : 'off'}`); await flags.reload(); } catch (e) { flash(e instanceof Error ? e.message : 'Failed', 'error'); }
              }} />
            </li>
          ))}
          {!flags.loading && (flags.data ?? []).length === 0 && <li className="px-4 py-6 text-sm text-sage">No flags yet.</li>}
        </ul>
        <form className="flex flex-wrap gap-2 mt-3" onSubmit={async e => {
          e.preventDefault();
          if (!/^[a-z][a-z0-9_]{1,62}$/.test(newFlag.key)) return flash('Use lower_snake_case for the key', 'error');
          try { await adminApi.setFlag(newFlag.key, false, newFlag.description || undefined); setNewFlag({ key: '', description: '' }); flash('Flag added (off)'); await flags.reload(); } catch (err) { flash(err instanceof Error ? err.message : 'Failed', 'error'); }
        }}>
          <input className="field w-48" placeholder="new_flag_key" aria-label="Flag key" value={newFlag.key} onChange={e => setNewFlag({ ...newFlag, key: e.target.value })} />
          <input className="field flex-1 min-w-[200px]" placeholder="What it does" aria-label="Flag description" value={newFlag.description} onChange={e => setNewFlag({ ...newFlag, description: e.target.value })} />
          <button type="submit" className="btn btn-outline btn-sm">Add flag</button>
        </form>
      </section>
      <Notice message={notice?.msg ?? null} tone={notice?.tone} />
    </div>
  );
}
