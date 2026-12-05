'use client';

import React, { useState } from 'react';
import { Megaphone, X } from 'lucide-react';
import { useAppConfig } from '../app/appConfig';
import { useAppStore } from '../app/store';

/** In-app banner managed from Admin → Announcements. Dismissal is remembered per announcement. */
export function AnnouncementBanner() {
  const { announcements } = useAppConfig();
  const isGuest = useAppStore(s => !!s.session?.isGuest);
  const [dismissed, setDismissed] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try { return JSON.parse(localStorage.getItem('richingness_dismissed_announcements') || '[]'); } catch { return []; }
  });
  const a = announcements.find(x =>
    !dismissed.includes(x.id) && (x.audience === 'all' || (x.audience === 'guests' ? isGuest : !isGuest))
  );
  if (!a) return null;
  const close = () => {
    const next = [...dismissed, a.id];
    setDismissed(next);
    try { localStorage.setItem('richingness_dismissed_announcements', JSON.stringify(next)); } catch { /* ignore */ }
  };
  return (
    <div role="status" className="mb-4 rounded-2xl border border-primary/30 bg-primary/10 p-3 flex items-start gap-3">
      <Megaphone className="w-4 h-4 text-brand mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-fg">{a.title}</p>
        {a.body && <p className="text-xs text-sage mt-0.5">{a.body}</p>}
      </div>
      <button type="button" onClick={close} aria-label="Dismiss announcement" className="p-1 text-sage hover:text-fg"><X className="w-4 h-4" /></button>
    </div>
  );
}
