'use client';

import { useEffect, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown } from 'lucide-react';
import { monthLabel } from './month';

/** Compact in-app month dropdown (same look on phone and desktop). */
export function MonthSelect({ value, options, onChange }: { value: string; options: string[]; onChange: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Month: ${monthLabel(value)}`}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-2 h-10 px-3.5 shrink-0 whitespace-nowrap rounded-lg bg-surface border font-brand text-label font-medium text-fg transition-colors cursor-pointer ${
          open ? 'border-primary' : 'border-line hover:border-line-strong'
        }`}
      >
        <Calendar aria-hidden="true" className="w-4 h-4 text-brand" />
        <span>{monthLabel(value)}</span>
        <ChevronDown aria-hidden="true" className={`w-4 h-4 text-sage transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label="Month"
          className="absolute right-0 top-full mt-1.5 z-30 w-52 max-h-64 overflow-y-auto rounded-lg border border-line-strong bg-surface p-1 shadow-xl"
        >
          {options.map((key) => {
            const selected = key === value;
            return (
              <li key={key}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(key);
                    setOpen(false);
                  }}
                  className={`w-full min-h-11 flex items-center justify-between rounded-md px-3 text-left text-sm transition-colors cursor-pointer ${
                    selected ? 'bg-primary/15 text-fg font-medium' : 'text-fg hover:bg-surface-raised'
                  }`}
                >
                  <span>{monthLabel(key)}</span>
                  {selected && <Check aria-hidden="true" className="w-4 h-4 text-brand" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
