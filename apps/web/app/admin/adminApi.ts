'use client';

/**
 * Typed wrappers around the admin RPCs in supabase/migrations/20261205000200_admin_console.sql.
 * Every call runs with the signed-in admin's own token; the database checks the role and writes
 * the audit log. Nothing here uses (or could use) the service-role key.
 */
import { supabase } from '../store';

export interface AdminOverview {
  generated_at: string;
  total_users: number;
  suspended_users: number;
  active_devices: { dau: number; wau: number; mau: number };
  active_accounts: { dau: number; wau: number; mau: number };
  signups_per_day: Array<{ day: string; count: number }>;
  conversion: { new_devices: number; converted: number; signed_in: number };
  devices_by_platform: Record<string, number>;
  sync_health: { failed: number; conflict: number; synced: number; pending_changes: number };
  tour: { started: number; completed: number; skipped: number; steps: Array<{ step: number; reached: number }> };
}

export interface AdminUserRow {
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: 'user' | 'admin' | 'support';
  status: 'active' | 'suspended';
  created_at: string;
  last_seen_at: string | null;
  device_count: number;
  total_count: number;
}

export interface AdminUserDetail {
  user_id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed: boolean;
  providers: string[];
  profile: { display_name: string | null; role: string; status: string; support_access_granted: boolean; last_seen_at: string | null } | null;
  devices: Array<{ device_id: string; platform: string; name: string; app_version: string; platform_version: string; last_seen: string }>;
  diagnostics: Array<{ device_id: string; platform: string; app_version: string; sync_status: string; last_error: string | null; pending_count: number; updated_at: string }>;
  counts: Record<string, number>;
  recent_audit: Array<{ action: string; actor_email: string | null; timestamp: string; changes: Record<string, unknown> }>;
}

export interface AuditRow {
  id: string;
  user_id: string | null;
  actor_id: string | null;
  actor_email: string | null;
  target_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  changes: Record<string, unknown>;
  timestamp: string;
}

export interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'guests' | 'signed_in';
  starts_at: string | null;
  ends_at: string | null;
  active: boolean;
  created_at: string;
}

export interface FlagRow { key: string; enabled: boolean; description: string | null; updated_at: string }
export interface ConfigRow { key: string; value: unknown; description: string | null; updated_at: string; updated_by: string | null }

function db() {
  if (!supabase) throw new Error('Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / ANON_KEY).');
  return supabase.schema('richingness');
}

/** Turn PostgREST errors into something an admin can act on. */
export function friendlyError(message: string): string {
  if (/invalid schema|schema must be one of|PGRST106/i.test(message)) {
    return 'The cloud database is not set up yet: apply the migrations and add richingness to Exposed schemas (docs/HANDOFF.md §1).';
  }
  if (/could not find the function|does not exist/i.test(message)) {
    return 'This needs the latest database migrations (supabase/migrations/20261205000200_admin_console.sql and 20261206000100_audit_fixes.sql).';
  }
  if (/role required|permission denied|42501/i.test(message)) {
    return 'Your account does not have permission for this. Ask an admin to change your role.';
  }
  return message;
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new Error(friendlyError(error.message));
  return data as T;
}

export const adminApi = {
  overview: () => rpc<AdminOverview>('admin_overview'),
  listUsers: (search: string, limit: number, offset: number) =>
    rpc<AdminUserRow[]>('admin_list_users', { p_search: search || null, p_limit: limit, p_offset: offset }),
  userDetail: (userId: string) => rpc<AdminUserDetail>('admin_user_detail', { p_user: userId }),
  setStatus: (userId: string, status: 'active' | 'suspended', reason?: string) =>
    rpc<void>('admin_set_user_status', { p_user: userId, p_status: status, p_reason: reason ?? null }),
  setRole: (userId: string, role: 'user' | 'admin' | 'support') => rpc<void>('admin_set_user_role', { p_user: userId, p_role: role }),
  forceSignOut: (userId: string) => rpc<number>('admin_force_sign_out', { p_user: userId }),
  exportUser: (userId: string) => rpc<Record<string, unknown>>('admin_export_user', { p_user: userId }),
  /** `confirm` is the user's email, phone number or user id (phone-only accounts have no email). */
  deleteUser: (userId: string, confirm: string, reason?: string) =>
    rpc<void>('admin_delete_user', { p_user: userId, p_confirm_email: confirm, p_reason: reason ?? null }),
  userLedger: (userId: string) => rpc<Array<Record<string, unknown>>>('admin_user_ledger', { p_user: userId, p_limit: 100 }),
  supportLookup: (email: string) => rpc<AdminUserDetail | null>('admin_support_lookup', { p_email: email }),
  setConfig: (key: string, value: unknown, description?: string) =>
    rpc<void>('admin_set_config', { p_key: key, p_value: value, p_description: description ?? null }),
  upsertAnnouncement: (a: Partial<AnnouncementRow> & { title: string }) =>
    rpc<string>('admin_upsert_announcement', {
      p_id: a.id ?? null, p_title: a.title, p_body: a.body ?? '', p_audience: a.audience ?? 'all',
      p_starts_at: a.starts_at ?? null, p_ends_at: a.ends_at ?? null, p_active: a.active ?? true
    }),
  deleteAnnouncement: (id: string) => rpc<void>('admin_delete_announcement', { p_id: id }),
  setFlag: (key: string, enabled: boolean, description?: string) =>
    rpc<void>('admin_set_flag', { p_key: key, p_enabled: enabled, p_description: description ?? null }),

  async config(): Promise<ConfigRow[]> {
    const { data, error } = await db().from('app_config').select('*').order('key');
    if (error) throw new Error(friendlyError(error.message));
    return data as ConfigRow[];
  },
  async announcements(): Promise<AnnouncementRow[]> {
    const { data, error } = await db().from('announcements').select('*').order('created_at', { ascending: false });
    if (error) throw new Error(friendlyError(error.message));
    return data as AnnouncementRow[];
  },
  async flags(): Promise<FlagRow[]> {
    const { data, error } = await db().from('feature_flags').select('*').order('key');
    if (error) throw new Error(friendlyError(error.message));
    return data as FlagRow[];
  },
  async audit(filters: { action?: string; actor?: string; target?: string; since?: string }, limit: number, offset: number): Promise<{ rows: AuditRow[]; total: number }> {
    let q = db().from('audit_logs').select('id,user_id,actor_id,actor_email,target_email,action,entity_type,entity_id,changes,timestamp', { count: 'exact' })
      .order('timestamp', { ascending: false })
      .range(offset, offset + limit - 1);
    if (filters.action) q = q.ilike('action', `%${filters.action}%`);
    if (filters.actor) q = q.ilike('actor_email', `%${filters.actor}%`);
    if (filters.target) q = q.ilike('target_email', `%${filters.target}%`);
    if (filters.since) q = q.gte('timestamp', filters.since);
    const { data, error, count } = await q;
    if (error) throw new Error(friendlyError(error.message));
    return { rows: (data ?? []) as AuditRow[], total: count ?? 0 };
  },
  async whoAmI(): Promise<{ email: string | null; role: string | null }> {
    if (!supabase) return { email: null, role: null };
    const { data } = await supabase.auth.getSession();
    const role = await rpc<string | null>('staff_role').catch(() => null);
    return { email: data.session?.user.email ?? null, role };
  }
};

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
