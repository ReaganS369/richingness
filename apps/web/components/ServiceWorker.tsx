'use client';

import { useEffect } from 'react';

/** Registers the offline service worker in production builds (dev keeps HMR clean). */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    // A per-build version in the script URL makes the browser install a new worker on each deploy;
    // the new worker then drops the previous build's caches (see public/sw.js).
    const build = process.env.NEXT_PUBLIC_BUILD_ID || process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || buildIdFromPage() || 'dev';
    const register = () => navigator.serviceWorker.register(`/sw.js?v=${encodeURIComponent(build.slice(0, 40))}`, { scope: '/' }).catch(() => {});
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);
  return null;
}

/**
 * Next.js's build id, read from the page's own script URLs (/_next/static/<buildId>/_buildManifest.js).
 * Used when no build id was provided through the environment.
 */
function buildIdFromPage(): string | null {
  for (const el of Array.from(document.querySelectorAll('script[src]'))) {
    const m = /\/_next\/static\/([^/]+)\/_(?:buildManifest|ssgManifest)\.js/.exec((el as HTMLScriptElement).src);
    if (m && m[1] !== 'chunks') return m[1];
  }
  // App Router pages may not load the build manifest; the hashed runtime chunk changes every build too.
  for (const el of Array.from(document.querySelectorAll('script[src]'))) {
    const m = /\/_next\/static\/chunks\/(?:webpack|main-app)-([0-9a-f]{6,})\.js/.exec((el as HTMLScriptElement).src);
    if (m) return m[1];
  }
  return null;
}
