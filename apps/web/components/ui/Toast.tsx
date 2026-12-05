'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

/** Bottom toast rendered in a portal (screens sit inside a transformed container). */
export function Toast({ message }: { message: string | null }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !message) return null;
  return createPortal(
    <div role="status" aria-live="polite" className="fixed bottom-24 md:bottom-8 left-1/2 -translate-x-1/2 z-[10030] bg-fg text-canvas text-sm font-semibold px-4 py-2 rounded-full shadow-lg max-w-[90vw] text-center">
      {message}
    </div>,
    document.body
  );
}
