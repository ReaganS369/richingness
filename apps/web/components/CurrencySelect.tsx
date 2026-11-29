'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { POPULAR_CURRENCIES, MORE_CURRENCIES } from './ProfileSection';

const NAMES: Record<string, string> = { INR: 'Indian Rupee', USD: 'US Dollar', BTC: 'Bitcoin' };

/** True while the onboarding tour is running (OnboardingFlow marks <body data-guide-step>). */
export function useGuideActive() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const read = () => setActive(document.body.hasAttribute('data-guide-step'));
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.body, { attributes: true, attributeFilter: ['data-guide-step'] });
    return () => obs.disconnect();
  }, []);
  return active;
}

/**
 * In-app currency dropdown — looks the same on phone and desktop (no native picker),
 * and scales to a long list. During the tour only INR can be picked.
 */
export function CurrencySelect({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const options = [...POPULAR_CURRENCIES, ...MORE_CURRENCIES];
  const current = options.find((c) => c.code === value) ?? options[0];

  // Only rupees are supported for now.
  useEffect(() => {
    if (value !== 'INR') onChange('INR');
  }, [value, onChange]);

  // Close when tapping outside.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const pick = (code: string) => {
    onChange(code);
    setOpen(false);
    window.dispatchEvent(new CustomEvent('guide:currency-selected', { detail: code }));
  };

  return (
    <div ref={rootRef} data-guide-target="currency-select" className="relative rounded-xl">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`w-full min-h-[48px] flex items-center justify-between gap-3 rounded-xl border bg-canvas px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
          open ? 'border-primary' : 'border-line hover:border-line-strong'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 shrink-0 rounded-lg bg-surface-raised flex items-center justify-center font-brand text-base font-semibold text-brand">
            {current.symbol}
          </span>
          <span className="min-w-0">
            <span className="block font-brand text-sm font-semibold text-fg leading-tight">{current.code}</span>
            <span className="block text-2xs text-sage leading-tight truncate">{NAMES[current.code] ?? current.label}</span>
          </span>
        </span>
        <ChevronDown aria-hidden="true" className={`w-4 h-4 text-sage transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label="Currency"
          className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-xl"
        >
          {options.map((c) => {
            const selected = c.code === value;
            // Only rupees are supported for now (other currencies would need real conversion).
            const locked = c.code !== 'INR';
            return (
              <li key={c.code}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={locked}
                  data-guide-target={c.code === 'INR' ? 'currency-inr-btn' : undefined}
                  onClick={() => pick(c.code)}
                  className={`w-full min-h-[44px] flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    locked
                      ? 'opacity-45 cursor-not-allowed'
                      : selected
                        ? 'bg-primary/12 cursor-pointer'
                        : 'hover:bg-surface-raised cursor-pointer'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 text-center font-brand text-base font-semibold text-sage">{c.symbol}</span>
                    <span className="font-brand text-sm font-medium text-fg">{c.code}</span>
                    <span className="text-xs text-sage truncate">{NAMES[c.code] ?? ''}</span>
                  </span>
                  {selected && <Check aria-hidden="true" className="w-4 h-4 text-brand shrink-0" />}
                  {locked && <span className="text-2xs font-medium text-sage-dim shrink-0">Soon</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-2 text-2xs text-sage">Accounts are in rupees for now. More currencies are coming.</p>
    </div>
  );
}
