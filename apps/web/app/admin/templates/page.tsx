'use client';

import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Save, RotateCcw } from 'lucide-react';
import { adminApi, fmtDateTime } from '../adminApi';
import { BUNDLED_TEMPLATES, BUNDLED_CATEGORY_TREE, AllocationTemplate } from '../../appConfig';
import { PageHeader, ErrorBox, Notice, useAsync } from '../../../components/admin/AdminUI';

/**
 * Server-managed allocation templates and the default category tree (app_config). Clients fetch
 * these, cache them, and fall back to the bundled copies offline.
 */
export default function AdminTemplatesPage() {
  const { data, error, loading, reload } = useAsync(() => adminApi.config(), []);
  const [templates, setTemplates] = useState<AllocationTemplate[]>([]);
  const [treeText, setTreeText] = useState('');
  const [treeError, setTreeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ msg: string; tone: 'ok' | 'error' } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) {
      // Still show the editable defaults when the server can't be reached; saving will report why.
      if (error) { setTemplates(BUNDLED_TEMPLATES); setTreeText(JSON.stringify(BUNDLED_CATEGORY_TREE, null, 2)); }
      return;
    }
    const t = data.find(r => r.key === 'allocation_templates')?.value as AllocationTemplate[] | undefined;
    const tree = data.find(r => r.key === 'default_category_tree')?.value;
    setTemplates(Array.isArray(t) && t.length ? t : BUNDLED_TEMPLATES);
    setTreeText(JSON.stringify(tree ?? BUNDLED_CATEGORY_TREE, null, 2));
  }, [data, error]);

  const flash = (msg: string, tone: 'ok' | 'error' = 'ok') => { setNotice({ msg, tone }); setTimeout(() => setNotice(null), 3000); };
  const meta = (key: string) => data?.find(r => r.key === key);

  const validate = (list: AllocationTemplate[]): string | null => {
    for (const t of list) {
      if (!t.id.trim() || !t.title.trim()) return 'Every template needs an id and a title.';
      if (t.allocations.length === 0) return `"${t.title}" needs at least one category.`;
      const sum = t.allocations.reduce((s, a) => s + (Number(a.percentage) || 0), 0);
      if (sum !== 100) return `"${t.title}" adds up to ${sum}% — it must be exactly 100%.`;
      if (t.allocations.some(a => !a.name.trim())) return `"${t.title}" has a category without a name.`;
    }
    if (new Set(list.map(t => t.id)).size !== list.length) return 'Template ids must be unique.';
    return null;
  };

  const saveTemplates = async () => {
    const problem = validate(templates);
    if (problem) return flash(problem, 'error');
    setSaving(true);
    try {
      await adminApi.setConfig('allocation_templates', templates.map(t => ({ ...t, allocations: t.allocations.map(a => ({ name: a.name.trim(), percentage: Number(a.percentage) })) })));
      flash('Templates saved — clients pick them up on their next launch or focus');
      await reload();
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Save failed', 'error');
    } finally { setSaving(false); }
  };

  const saveTree = async () => {
    let parsed: unknown;
    try { parsed = JSON.parse(treeText); } catch { setTreeError('Not valid JSON'); return; }
    if (!Array.isArray(parsed)) { setTreeError('The tree must be a JSON array of top-level categories'); return; }
    setTreeError(null);
    try {
      await adminApi.setConfig('default_category_tree', parsed);
      flash('Default category tree saved');
      await reload();
    } catch (e) { flash(e instanceof Error ? e.message : 'Save failed', 'error'); }
  };

  const update = (i: number, patch: Partial<AllocationTemplate>) => setTemplates(ts => ts.map((t, j) => (j === i ? { ...t, ...patch } : t)));

  return (
    <div className="space-y-8">
      <PageHeader title="Templates & defaults" subtitle="Server-managed config. Apps cache it and fall back to the bundled defaults when offline." />
      {error && <ErrorBox error={error} onRetry={reload} />}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-fg">Allocation templates</h2>
            <p className="text-xs text-sage">{meta('allocation_templates') ? `Last saved ${fmtDateTime(meta('allocation_templates')!.updated_at)}` : loading ? 'Loading…' : 'Not saved on the server yet — showing bundled defaults'}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setTemplates(BUNDLED_TEMPLATES)}><RotateCcw className="w-3.5 h-3.5" /> Reset to bundled</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setTemplates(ts => [...ts, { id: `tmpl-${Date.now()}`, title: 'New template', category: 'Custom', description: '', allocations: [{ name: 'Needs', percentage: 100 }] }])}><Plus className="w-3.5 h-3.5" /> Add template</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={saveTemplates}><Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save templates'}</button>
          </div>
        </div>

        <div className="grid lg:grid-cols-2 gap-4">
          {templates.map((t, i) => {
            const sum = t.allocations.reduce((s, a) => s + (Number(a.percentage) || 0), 0);
            return (
              <article key={t.id + i} className="card p-4 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-sage col-span-2">Title<input className="field mt-1" value={t.title} onChange={e => update(i, { title: e.target.value })} /></label>
                  <label className="text-xs text-sage">Tag<input className="field mt-1" value={t.category} onChange={e => update(i, { category: e.target.value })} /></label>
                  <label className="text-xs text-sage">Id<input className="field mt-1" value={t.id} onChange={e => update(i, { id: e.target.value })} /></label>
                  <label className="text-xs text-sage col-span-2">Description<input className="field mt-1" value={t.description} onChange={e => update(i, { description: e.target.value })} /></label>
                </div>
                <div className="space-y-1.5">
                  {t.allocations.map((a, k) => (
                    <div key={k} className="flex gap-2 items-center">
                      <input aria-label="Category name" className="field flex-1" value={a.name} onChange={e => update(i, { allocations: t.allocations.map((x, m) => (m === k ? { ...x, name: e.target.value } : x)) })} />
                      <input aria-label="Percent" className="field w-20 no-spin" inputMode="numeric" value={a.percentage} onChange={e => update(i, { allocations: t.allocations.map((x, m) => (m === k ? { ...x, percentage: Number(e.target.value.replace(/\D/g, '')) || 0 } : x)) })} />
                      <span className="text-sage text-sm">%</span>
                      <button type="button" aria-label="Remove category" className="p-1.5 text-sage hover:text-danger" onClick={() => update(i, { allocations: t.allocations.filter((_, m) => m !== k) })}><Trash2 className="w-4 h-4" /></button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between">
                  <button type="button" className="text-xs font-semibold text-brand" onClick={() => update(i, { allocations: [...t.allocations, { name: '', percentage: 0 }] })}>+ Add category</button>
                  <span className={`text-xs font-semibold ${sum === 100 ? 'text-brand' : 'text-danger'}`}>{sum}%</span>
                </div>
                <button type="button" className="text-xs text-sage hover:text-danger" onClick={() => setTemplates(ts => ts.filter((_, j) => j !== i))}>Remove template</button>
              </article>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-fg">Default category tree</h2>
            <p className="text-xs text-sage">JSON: [{'{'} name, share?, priority?, children? {'}'}]. {meta('default_category_tree') ? `Last saved ${fmtDateTime(meta('default_category_tree')!.updated_at)}` : ''}</p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={saveTree}><Save className="w-3.5 h-3.5" /> Save tree</button>
        </div>
        <textarea aria-label="Default category tree JSON" className="field font-mono text-xs min-h-[320px] w-full" value={treeText} onChange={e => setTreeText(e.target.value)} spellCheck={false} />
        {treeError && <p role="alert" className="text-sm text-danger">{treeError}</p>}
      </section>
      <Notice message={notice?.msg ?? null} tone={notice?.tone} />
    </div>
  );
}
