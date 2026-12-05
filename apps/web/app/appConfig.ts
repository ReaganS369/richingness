'use client';

/**
 * Server-managed configuration (admin → Templates & defaults, Announcements, Feature flags).
 * Clients fetch it from richingness.app_config / announcements / feature_flags, cache it in
 * localStorage and fall back to the bundled defaults below when offline or without Supabase.
 */
import { useEffect, useState } from 'react';
import { supabase } from './store';
import { cloudReady, markCloudUnavailable } from './telemetry';

export interface AllocationTemplate {
  id: string;
  title: string;
  category: string;
  description: string;
  allocations: Array<{ name: string; percentage: number }>;
}

export interface DefaultCategoryNode {
  name: string;
  share?: number;
  priority?: 'High' | 'Medium' | 'Low';
  children?: DefaultCategoryNode[];
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'guests' | 'signed_in';
  startsAt: string | null;
  endsAt: string | null;
}

export interface AppConfig {
  templates: AllocationTemplate[];
  defaultCategoryTree: DefaultCategoryNode[];
  announcements: Announcement[];
  flags: Record<string, boolean>;
  source: 'bundled' | 'cache' | 'server';
  fetchedAt: string | null;
}

export const BUNDLED_TEMPLATES: AllocationTemplate[] = [
  {
    id: 'tmpl-503020',
    title: '50/30/20 Rule Budget',
    category: 'Balanced Lifestyle',
    description: '50% Needs (Rent, Food), 30% Wants (Hobbies, Dining), 20% Savings (Emergency, Investments).',
    allocations: [{ name: 'Needs', percentage: 50 }, { name: 'Wants', percentage: 30 }, { name: 'Savings', percentage: 20 }]
  },
  {
    id: 'tmpl-zero-based',
    title: 'Strict Zero-Based',
    category: 'Strict Discipline',
    description: 'Every single rupee is assigned a specific job. Income minus all categories equals exactly zero.',
    allocations: [{ name: 'Fixed Costs', percentage: 45 }, { name: 'Discretionary', percentage: 25 }, { name: 'Debt Payoff', percentage: 20 }, { name: 'Buffer', percentage: 10 }]
  },
  {
    id: 'tmpl-freelancer',
    title: 'Freelancer Variable Cashflow',
    category: 'Irregular Income',
    description: 'For consultants and creators: a built-in tax pool and an expense cushion.',
    allocations: [{ name: 'Operating Expenses', percentage: 35 }, { name: 'Tax Buffer', percentage: 25 }, { name: 'Owner Pay', percentage: 30 }, { name: 'Emergency Fund', percentage: 10 }]
  },
  {
    id: 'tmpl-fire',
    title: 'FIRE Aggressive',
    category: 'Early Retirement',
    description: 'Live frugally and invest the rest into index funds.',
    allocations: [{ name: 'Index Investments', percentage: 50 }, { name: 'Essential Living', percentage: 35 }, { name: 'Safety Pool', percentage: 10 }, { name: 'Joy Spending', percentage: 5 }]
  },
  {
    id: 'tmpl-602020',
    title: '60/20/20 Comfort',
    category: 'Comfortable',
    description: 'More room for essentials, with steady goals and guilt-free fun.',
    allocations: [{ name: 'Essentials', percentage: 60 }, { name: 'Goals', percentage: 20 }, { name: 'Fun', percentage: 20 }]
  }
];

export const BUNDLED_CATEGORY_TREE: DefaultCategoryNode[] = [
  { name: 'Needs', share: 50, children: [
    { name: 'Rent', priority: 'High' },
    { name: 'Food', children: [{ name: 'Groceries', priority: 'High' }, { name: 'Dining Out', priority: 'Low' }] },
    { name: 'Utilities', children: [{ name: 'Electricity', priority: 'High' }, { name: 'Internet & phone', priority: 'High' }] },
    { name: 'Transport', children: [{ name: 'Fuel', priority: 'Medium' }, { name: 'Cabs & metro', priority: 'Medium' }] }
  ] },
  { name: 'Wants', share: 30, children: [
    { name: 'Shopping', children: [{ name: 'Clothing', priority: 'Low' }, { name: 'Gadgets', priority: 'Low' }] },
    { name: 'Entertainment', priority: 'Low' },
    { name: 'Travel', priority: 'Medium' }
  ] },
  { name: 'Savings', share: 20, children: [{ name: 'Emergency Fund', priority: 'High' }, { name: 'Index SIP', priority: 'High' }] }
];

const CACHE_KEY = 'richingness_app_config_v1';

const BUNDLED: AppConfig = {
  templates: BUNDLED_TEMPLATES,
  defaultCategoryTree: BUNDLED_CATEGORY_TREE,
  announcements: [],
  flags: {},
  source: 'bundled',
  fetchedAt: null
};

function isTemplateList(v: unknown): v is AllocationTemplate[] {
  return Array.isArray(v) && v.every(t => t && typeof t.id === 'string' && typeof t.title === 'string' && Array.isArray(t.allocations));
}

function readCache(): AppConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as AppConfig;
    return { ...BUNDLED, ...c, source: 'cache' };
  } catch {
    return null;
  }
}

let inflight: Promise<AppConfig> | null = null;

export async function fetchAppConfig(): Promise<AppConfig> {
  if (!supabase || !cloudReady()) return readCache() ?? BUNDLED;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const db = supabase!.schema('richingness');
      // Probe one table first; if the schema is missing we stop before firing the rest.
      const cfg = await db.from('app_config').select('key,value');
      if (cfg.error) { markCloudUnavailable(cfg.status || cfg.error.code); throw cfg.error; }
      const [ann, flags] = await Promise.all([
        db.from('announcements').select('id,title,body,audience,starts_at,ends_at').eq('active', true),
        db.from('feature_flags').select('key,enabled')
      ]);
      const byKey = new Map((cfg.data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value]));
      const templates = byKey.get('allocation_templates');
      const tree = byKey.get('default_category_tree');
      const now = Date.now();
      const config: AppConfig = {
        templates: isTemplateList(templates) && templates.length ? templates : BUNDLED_TEMPLATES,
        defaultCategoryTree: Array.isArray(tree) && tree.length ? (tree as DefaultCategoryNode[]) : BUNDLED_CATEGORY_TREE,
        announcements: (ann.data ?? [])
          .map((a: { id: string; title: string; body: string; audience: Announcement['audience']; starts_at: string | null; ends_at: string | null }) => ({ id: a.id, title: a.title, body: a.body, audience: a.audience, startsAt: a.starts_at, endsAt: a.ends_at }))
          .filter(a => (!a.startsAt || new Date(a.startsAt).getTime() <= now) && (!a.endsAt || new Date(a.endsAt).getTime() > now)),
        flags: Object.fromEntries((flags.data ?? []).map((f: { key: string; enabled: boolean }) => [f.key, !!f.enabled])),
        source: 'server',
        fetchedAt: new Date().toISOString()
      };
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(config)); } catch { /* ignore */ }
      return config;
    } catch {
      return readCache() ?? BUNDLED;
    } finally {
      setTimeout(() => { inflight = null; }, 0);
    }
  })();
  return inflight;
}

/** Config with instant cached/bundled value, refreshed from the server in the background. */
export function useAppConfig(): AppConfig {
  const [config, setConfig] = useState<AppConfig>(BUNDLED);
  useEffect(() => {
    let alive = true;
    const cached = readCache();
    if (cached) setConfig(cached);
    fetchAppConfig().then(c => { if (alive) setConfig(c); });
    const onFocus = () => fetchAppConfig().then(c => { if (alive) setConfig(c); });
    window.addEventListener('focus', onFocus);
    return () => { alive = false; window.removeEventListener('focus', onFocus); };
  }, []);
  return config;
}

export function useFeatureFlag(key: string, fallback = false): boolean {
  const { flags } = useAppConfig();
  return key in flags ? flags[key] : fallback;
}
