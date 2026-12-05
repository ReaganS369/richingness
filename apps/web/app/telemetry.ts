/**
 * Product analytics + error monitoring, both privacy-first.
 *
 * Analytics: tiny, content-free events ("tour_step_completed", "signed_in") keyed by a random
 * per-device id. No amounts, names, categories, emails or user ids are ever sent. The admin
 * overview metrics (DAU/WAU/MAU, conversion, onboarding funnel) are computed from these events,
 * not from anyone's financial data. Disable with NEXT_PUBLIC_ANALYTICS_ENABLED=0.
 *
 * Errors: if NEXT_PUBLIC_SENTRY_DSN is set, uncaught errors are posted to Sentry's store API with
 * the stack only (no breadcrumbs, no request data). Without the env var nothing is sent.
 */
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const ANON_KEY = 'richingness_anon_id';
const DEVICE_KEY = 'richingness_device_id';

const url = typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_SUPABASE_URL : undefined;
const anon = typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY : undefined;
const analyticsEnabled = typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_ANALYTICS_ENABLED !== '0' : true;
const sentryDsn = typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_SENTRY_DSN : undefined;

// A separate, session-less client: events must not carry the user's auth identity.
let eventsClient: SupabaseClient | null = null;
function client(): SupabaseClient | null {
  if (!url || !anon) return null;
  if (!eventsClient) {
    eventsClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'richingness-events' } });
  }
  return eventsClient;
}

function randomId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function stored(key: string): string {
  if (typeof window === 'undefined') return 'server';
  try {
    let v = localStorage.getItem(key);
    if (!v) {
      v = randomId();
      localStorage.setItem(key, v);
    }
    return v;
  } catch {
    return 'unavailable';
  }
}

export function getAnonymousId(): string {
  return stored(ANON_KEY);
}

export interface DeviceInfo {
  deviceId: string;
  platform: 'web' | 'ios' | 'android' | 'desktop';
  platformVersion: string;
  deviceName: string;
}

export function deviceInfo(): DeviceInfo {
  if (typeof navigator === 'undefined') {
    return { deviceId: 'server', platform: 'web', platformVersion: '', deviceName: 'server' };
  }
  const ua = navigator.userAgent;
  const platform: DeviceInfo['platform'] = /Android/i.test(ua) ? 'android' : /iPhone|iPad|iPod/i.test(ua) ? 'ios' : 'web';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) && platform === 'web' ? 'macOS' : platform === 'android' ? 'Android' : platform === 'ios' ? 'iOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown';
  const standalone = typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches;
  return {
    deviceId: stored(DEVICE_KEY),
    platform,
    platformVersion: `${os}${standalone ? ' · installed' : ''}`,
    deviceName: `${browser} on ${os}`
  };
}

// ── Cloud availability back-off ─────────────────────────────────────────────
// If the richingness schema is not exposed / not migrated yet, PostgREST answers 404/406.
// Remember that for a few hours so the app does not hit (and log) the same failure on every load.
const CLOUD_DOWN_KEY = 'richingness_cloud_unavailable_until';
export function cloudReady(): boolean {
  if (!url || !anon) return false;
  if (typeof window === 'undefined') return true;
  try { return Date.now() > Number(localStorage.getItem(CLOUD_DOWN_KEY) || 0); } catch { return true; }
}
export function markCloudUnavailable(status?: number | string) {
  if (typeof window === 'undefined') return;
  const s = String(status ?? '');
  if (!['404', '406', 'PGRST106', '42P01', 'PGRST205'].includes(s)) return;
  try { localStorage.setItem(CLOUD_DOWN_KEY, String(Date.now() + 6 * 60 * 60 * 1000)); } catch { /* ignore */ }
}
export function clearCloudUnavailable() {
  try { localStorage.removeItem(CLOUD_DOWN_KEY); } catch { /* ignore */ }
}

type EventProps = Record<string, string | number | boolean | null>;
const queue: Array<{ name: string; props: EventProps; at: string }> = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** Record a content-free product event. Props must never contain personal or financial data. */
export function track(name: string, props: EventProps = {}) {
  if (typeof window === 'undefined' || !analyticsEnabled) return;
  queue.push({ name, props, at: new Date().toISOString() });
  if (!flushTimer) flushTimer = setTimeout(flush, 3000);
}

async function flush() {
  flushTimer = null;
  const c = client();
  const batch = queue.splice(0, queue.length);
  if (!c || batch.length === 0 || !cloudReady()) return;
  const info = deviceInfo();
  const signedIn = (() => {
    try {
      return Object.keys(localStorage).some(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    } catch {
      return false;
    }
  })();
  try {
    const res = await c.schema('richingness').from('analytics_events').insert(
      batch.map(e => ({
        anonymous_id: getAnonymousId(),
        name: e.name,
        props: e.props,
        platform: info.platform,
        is_signed_in: signedIn,
        created_at: e.at
      }))
    );
    if (res.error) markCloudUnavailable(res.status || res.error.code);
  } catch {
    // Analytics must never break the app.
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { void flush(); });
}

// ── Error monitoring ────────────────────────────────────────────────────────
function parseDsn(dsn: string) {
  const m = dsn.match(/^https:\/\/([^@]+)@([^/]+)\/(\d+)$/);
  return m ? { key: m[1], host: m[2], project: m[3] } : null;
}

export function reportError(error: unknown, context: string = 'client') {
  if (typeof window === 'undefined' || !sentryDsn) return;
  const dsn = parseDsn(sentryDsn);
  if (!dsn) return;
  const err = error instanceof Error ? error : new Error(String(error));
  const body = {
    event_id: randomId().replace(/-/g, ''),
    timestamp: new Date().toISOString(),
    platform: 'javascript',
    level: 'error',
    tags: { context },
    exception: { values: [{ type: err.name, value: err.message.slice(0, 500), stacktrace: { frames: [] } }] },
    extra: { stack: (err.stack || '').slice(0, 4000) }
  };
  fetch(`https://${dsn.host}/api/${dsn.project}/store/?sentry_key=${dsn.key}&sentry_version=7`, {
    method: 'POST',
    body: JSON.stringify(body),
    keepalive: true
  }).catch(() => {});
}

let monitoringInstalled = false;
export function installErrorMonitoring() {
  if (monitoringInstalled || typeof window === 'undefined' || !sentryDsn) return;
  monitoringInstalled = true;
  window.addEventListener('error', e => reportError(e.error ?? e.message, 'window.onerror'));
  window.addEventListener('unhandledrejection', e => reportError(e.reason, 'unhandledrejection'));
}
