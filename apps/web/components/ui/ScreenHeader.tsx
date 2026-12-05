'use client';

import React from 'react';
import { ChevronLeft } from 'lucide-react';

/** "‹ Settings   Title   + Add" header used by the secondary screens in the wireframes. */
export function ScreenHeader({
  backLabel,
  onBack,
  title,
  action
}: {
  backLabel: string;
  onBack: () => void;
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="space-y-1 mb-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm text-sage hover:text-fg -ml-1 py-1">
        <ChevronLeft className="w-4 h-4" />
        {backLabel}
      </button>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-title font-bold text-fg">{title}</h1>
        {action}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: React.ReactNode; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="card p-6 text-center space-y-3">
      {icon && <div className="w-11 h-11 rounded-full bg-primary/15 text-brand flex items-center justify-center mx-auto">{icon}</div>}
      <p className="font-display font-semibold text-fg">{title}</p>
      {body && <p className="text-sm text-sage max-w-xs mx-auto">{body}</p>}
      {action}
    </div>
  );
}

export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-16 rounded-2xl bg-surface-raised animate-pulse" />
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="card p-4 border-danger/30 bg-danger/5 text-sm text-danger flex items-center justify-between gap-3">
      <span>{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-outline btn-sm shrink-0">Retry</button>
      )}
    </div>
  );
}

/** Two-option segmented control ("Bills & EMIs | Income"). */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className="flex bg-canvas p-1 rounded-xl border border-line" role="tablist">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-colors ${value === id ? 'bg-line text-fg' : 'text-sage hover:text-fg'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${on ? 'bg-primary' : 'bg-line'}`}
    >
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-fg transition-all ${on ? 'left-[22px] bg-ink' : 'left-0.5'}`} />
    </button>
  );
}
