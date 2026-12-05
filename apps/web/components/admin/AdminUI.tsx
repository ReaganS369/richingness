'use client';

/** Shared building blocks for the admin console: same design tokens as the app, desktop-first. */
import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, RefreshCw } from 'lucide-react';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
      <div>
        <h1 className="text-2xl font-bold text-fg">{title}</h1>
        {subtitle && <p className="text-sm text-sage mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs text-sage">{label}</p>
      <p className="num-display text-2xl font-semibold text-fg mt-1">{value}</p>
      {hint && <p className="text-2xs text-sage-dim mt-1">{hint}</p>}
    </div>
  );
}

export function Badge({ tone = 'muted', children }: { tone?: 'ok' | 'warn' | 'error' | 'muted' | 'brand'; children: React.ReactNode }) {
  const cls = {
    ok: 'bg-primary/15 text-brand border-primary/30',
    brand: 'bg-primary text-ink border-primary',
    warn: 'bg-accent/15 text-alert border-accent/30',
    error: 'bg-danger/10 text-danger border-danger/30',
    muted: 'bg-surface-raised text-sage border-line'
  }[tone];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-2xs font-semibold ${cls}`}>{children}</span>;
}

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  className?: string;
}

export function DataTable<T>({ columns, rows, rowKey, onRowClick, empty = 'Nothing here yet.', loading }: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  empty?: string;
  loading?: boolean;
}) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left">
            {columns.map(c => (
              <th key={c.key} scope="col" className={`px-4 py-3 text-2xs uppercase tracking-wider text-sage font-semibold ${c.className ?? ''}`}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <tr key={i} className="border-b border-line/60">
                <td colSpan={columns.length} className="px-4 py-3"><div className="h-4 rounded bg-surface-raised animate-pulse" /></td>
              </tr>
            ))
          ) : rows.length === 0 ? (
            <tr><td colSpan={columns.length} className="px-4 py-10 text-center text-sage">{empty}</td></tr>
          ) : rows.map(r => (
            <tr
              key={rowKey(r)}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={`border-b border-line/60 last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-surface-raised' : ''}`}
            >
              {columns.map(c => <td key={c.key} className={`px-4 py-3 text-fg align-top ${c.className ?? ''}`}>{c.render(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <label className="flex items-center gap-2 bg-surface rounded-lg h-10 px-3 border border-line focus-within:border-primary min-w-[220px] flex-1 max-w-md">
      <Search className="w-4 h-4 text-sage shrink-0" />
      <span className="sr-only">{label}</span>
      <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className="bg-transparent text-sm text-fg placeholder-sage-dim outline-none w-full" />
    </label>
  );
}

export function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 mb-4">{children}</div>;
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center justify-between mt-3 text-sm text-sage">
      <span>{total === 0 ? 'No results' : `${page * pageSize + 1}–${Math.min(total, (page + 1) * pageSize)} of ${total}`}</span>
      <div className="flex items-center gap-1">
        <button type="button" className="btn btn-outline btn-sm" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="w-4 h-4" /></button>
        <span className="px-2">Page {page + 1} / {pages}</span>
        <button type="button" className="btn btn-outline btn-sm" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="w-4 h-4" /></button>
      </div>
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="card p-4 border-danger/30 bg-danger/5 text-sm text-danger flex items-center justify-between gap-3 mb-4">
      <span>{error}</span>
      {onRetry && <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}><RefreshCw className="w-3.5 h-3.5" /> Retry</button>}
    </div>
  );
}

/** Load-on-mount helper with loading / error state. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line
  }, deps);
  useEffect(() => { void run(); }, [run]);
  return { data, error, loading, reload: run, setData };
}

export function Notice({ message, tone = 'ok' }: { message: string | null; tone?: 'ok' | 'error' }) {
  if (!message) return null;
  return (
    <div role="status" className={`fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl shadow-lg text-sm font-semibold ${tone === 'ok' ? 'bg-fg text-canvas' : 'bg-danger text-white'}`}>
      {message}
    </div>
  );
}
