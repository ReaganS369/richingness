'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/**
 * Bottom sheet on mobile, centred dialog on desktop. Tracks the visual viewport so the sheet
 * shrinks above the on-screen keyboard instead of being hidden behind it.
 */
export function Sheet({
  title,
  onClose,
  children,
  footer,
  labelledBy
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  labelledBy?: string;
}) {
  const [mounted, setMounted] = useState(false);
  const [vp, setVp] = useState<{ h: number; top: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const titleId = labelledBy ?? `sheet-${title.replace(/\W+/g, '-').toLowerCase()}`;

  useEffect(() => {
    setMounted(true);
    const update = () => {
      const v = window.visualViewport;
      if (v) setVp({ h: v.height, top: v.offsetTop });
    };
    update();
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, []);

  if (!mounted) return null;

  return createPortal(
    <div
      className="fixed inset-x-0 z-[10020] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm animate-fade-in sm:p-4"
      style={vp ? { top: vp.top, height: vp.h } : { top: 0, bottom: 0 }}
      onClick={() => closeRef.current()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full sm:max-w-md bg-surface border border-line rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-full"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-line shrink-0">
          <h2 id={titleId} className="font-display font-semibold text-lg text-fg">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 -mr-2 rounded-lg text-sage hover:text-fg hover:bg-surface-raised">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="px-5 py-4 overflow-y-auto overscroll-contain flex-1 min-h-0">{children}</div>
        {footer && <div className="px-5 pt-3 pb-5 border-t border-line shrink-0">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}
