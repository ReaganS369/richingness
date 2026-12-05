-- ════════════════════════════════════════════════════════════════════════════
-- Richingness · Phase 3 · Admin console
--
-- Security model
--   • Roles live in richingness.profiles (user | support | admin). A profile row is created
--     for every auth user by trigger. The first admin is promoted by hand (docs/HANDOFF.md).
--   • Staff (admin + support) can READ non-financial data: profiles, devices, diagnostics,
--     audit log, aggregates. Financial rows (accounts, ledger, categories, …) are readable by
--     admins only when the user has granted support access (off by default).
--   • Every WRITE an admin makes goes through a SECURITY DEFINER function below that checks
--     the caller's role and records the action in audit_logs with actor_id = the admin.
--     Admins can never edit a user's ledger (the append-only trigger also forbids it).
--   • Suspended users keep read access to their own data but cannot write.
--   • The service-role key is never needed by the browser.
-- ════════════════════════════════════════════════════════════════════════════

-- ── Profiles ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS richingness.profiles (
    user_id                    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name               TEXT,
    role                       TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin', 'support')),
    status                     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    support_access_granted     BOOLEAN NOT NULL DEFAULT FALSE,
    support_access_granted_at  TIMESTAMPTZ,
    created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at               TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS profiles_role_idx ON richingness.profiles (role) WHERE role <> 'user';
CREATE INDEX IF NOT EXISTS profiles_last_seen_idx ON richingness.profiles (last_seen_at);
ALTER TABLE richingness.profiles ENABLE ROW LEVEL SECURITY;

-- ── Audit log: keep history after an account is deleted; record the acting admin ──
ALTER TABLE richingness.audit_logs DROP CONSTRAINT IF EXISTS audit_logs_user_id_fkey;
ALTER TABLE richingness.audit_logs ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE richingness.audit_logs ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE richingness.audit_logs ADD COLUMN IF NOT EXISTS actor_id UUID;
ALTER TABLE richingness.audit_logs ADD COLUMN IF NOT EXISTS actor_email TEXT;
ALTER TABLE richingness.audit_logs ADD COLUMN IF NOT EXISTS target_email TEXT;
ALTER TABLE richingness.audit_logs ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE richingness.audit_logs ALTER COLUMN "timestamp" SET DEFAULT now();
ALTER TABLE richingness.audit_logs ALTER COLUMN device_id SET DEFAULT 'server';
ALTER TABLE richingness.audit_logs ALTER COLUMN hlc_timestamp SET DEFAULT '';
ALTER TABLE richingness.audit_logs ALTER COLUMN changes SET DEFAULT '{}'::jsonb;
ALTER TABLE richingness.audit_logs ALTER COLUMN entity_id SET DEFAULT '';
CREATE INDEX IF NOT EXISTS audit_logs_time_idx   ON richingness.audit_logs ("timestamp" DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx  ON richingness.audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS audit_logs_user_idx   ON richingness.audit_logs (user_id);
CREATE INDEX IF NOT EXISTS audit_logs_action_idx ON richingness.audit_logs (action);

-- ── Role helpers ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION richingness.staff_role() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.role FROM richingness.profiles p
  WHERE p.user_id = auth.uid() AND p.status = 'active' AND p.role IN ('admin', 'support');
$$;

CREATE OR REPLACE FUNCTION richingness.is_admin() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(richingness.staff_role() = 'admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION richingness.is_staff() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT richingness.staff_role() IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION richingness.is_active_user() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT NOT EXISTS (SELECT 1 FROM richingness.profiles p WHERE p.user_id = auth.uid() AND p.status = 'suspended');
$$;

CREATE OR REPLACE FUNCTION richingness.has_support_consent(p_user UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT p.support_access_granted FROM richingness.profiles p WHERE p.user_id = p_user), FALSE);
$$;

-- Internal: write one audit row. Not callable by clients.
CREATE OR REPLACE FUNCTION richingness.audit(p_action TEXT, p_target UUID, p_entity_type TEXT, p_entity_id TEXT, p_changes JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO richingness.audit_logs (user_id, actor_id, actor_email, target_email, action, entity_type, entity_id, changes)
  VALUES (
    p_target,
    auth.uid(),
    (SELECT u.email FROM auth.users u WHERE u.id = auth.uid()),
    (SELECT u.email FROM auth.users u WHERE u.id = p_target),
    p_action, p_entity_type, COALESCE(p_entity_id, ''), COALESCE(p_changes, '{}'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION richingness.require_admin() RETURNS VOID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT richingness.is_admin() THEN
    RAISE EXCEPTION 'Admin role required' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION richingness.require_staff() RETURNS VOID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT richingness.is_staff() THEN
    RAISE EXCEPTION 'Staff role required' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- ── Profile row for every new auth user ──────────────────────────────────────
CREATE OR REPLACE FUNCTION richingness.handle_new_user() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO richingness.profiles (user_id, display_name, created_at)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.created_at, now())
  )
  ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO richingness.audit_logs (user_id, actor_id, target_email, action, entity_type, entity_id)
  VALUES (NEW.id, NEW.id, NEW.email, 'user.signed_up', 'user', NEW.id::text);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_richingness ON auth.users;
CREATE TRIGGER on_auth_user_created_richingness
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION richingness.handle_new_user();

-- Backfill users that signed up before this migration.
INSERT INTO richingness.profiles (user_id, display_name, created_at)
SELECT u.id, COALESCE(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', split_part(u.email, '@', 1)), u.created_at
FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;

-- ── RLS: profiles ────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Users read own profile" ON richingness.profiles;
CREATE POLICY "Users read own profile" ON richingness.profiles FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "Staff read profiles" ON richingness.profiles;
CREATE POLICY "Staff read profiles" ON richingness.profiles FOR SELECT TO authenticated USING (richingness.is_staff());
-- No INSERT/UPDATE/DELETE policies: profiles change only through the functions below.

-- ── RLS: audit log ───────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Users can manage their own audit logs" ON richingness.audit_logs;
DROP POLICY IF EXISTS "Users read own audit events" ON richingness.audit_logs;
CREATE POLICY "Users read own audit events" ON richingness.audit_logs FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "Users record own security events" ON richingness.audit_logs;
CREATE POLICY "Users record own security events" ON richingness.audit_logs FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND (actor_id IS NULL OR actor_id = auth.uid()) AND action LIKE 'user.%');
DROP POLICY IF EXISTS "Staff read audit log" ON richingness.audit_logs;
CREATE POLICY "Staff read audit log" ON richingness.audit_logs FOR SELECT TO authenticated USING (richingness.is_staff());

-- ── RLS: admin reads + suspension on user data ───────────────────────────────
DO $$
DECLARE t TEXT;
BEGIN
  -- Financial content: admins only, and only with the user's consent.
  FOREACH t IN ARRAY ARRAY[
    'accounts', 'budget_categories', 'ledger_operations', 'saving_goals', 'user_preferences',
    'income_sources', 'scheduled_spends', 'category_borrows', 'borrow_repayments', 'recovery_events', 'user_settings'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Admins read with consent" ON richingness.%I', t);
    EXECUTE format('CREATE POLICY "Admins read with consent" ON richingness.%I FOR SELECT TO authenticated USING (richingness.is_admin() AND richingness.has_support_consent(user_id))', t);
  END LOOP;

  -- Non-financial operational data: staff can read.
  FOREACH t IN ARRAY ARRAY['devices', 'client_diagnostics'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Staff read" ON richingness.%I', t);
    EXECUTE format('CREATE POLICY "Staff read" ON richingness.%I FOR SELECT TO authenticated USING (richingness.is_staff())', t);
  END LOOP;

  -- Suspended users are read-only (restrictive: combined with AND on top of owner policies).
  FOREACH t IN ARRAY ARRAY[
    'accounts', 'budget_categories', 'ledger_operations', 'saving_goals', 'devices', 'user_preferences',
    'income_sources', 'scheduled_spends', 'category_borrows', 'borrow_repayments', 'recovery_events', 'user_settings'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Suspended cannot insert" ON richingness.%I', t);
    EXECUTE format('CREATE POLICY "Suspended cannot insert" ON richingness.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (richingness.is_active_user())', t);
    EXECUTE format('DROP POLICY IF EXISTS "Suspended cannot update" ON richingness.%I', t);
    EXECUTE format('CREATE POLICY "Suspended cannot update" ON richingness.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (richingness.is_active_user())', t);
    EXECUTE format('DROP POLICY IF EXISTS "Suspended cannot delete" ON richingness.%I', t);
    EXECUTE format('CREATE POLICY "Suspended cannot delete" ON richingness.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (richingness.is_active_user())', t);
  END LOOP;
END $$;

-- ── Server-managed config, announcements, feature flags ──────────────────────
CREATE TABLE IF NOT EXISTS richingness.app_config (
    key         TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,62}$'),
    value       JSONB NOT NULL,
    description TEXT,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    CHECK (pg_column_size(value) < 262144)
);

CREATE TABLE IF NOT EXISTS richingness.announcements (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    body        TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 600),
    audience    TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'guests', 'signed_in')),
    starts_at   TIMESTAMPTZ,
    ends_at     TIMESTAMPTZ,
    active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS richingness.feature_flags (
    key          TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,62}$'),
    enabled      BOOLEAN NOT NULL DEFAULT FALSE,
    description  TEXT,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE richingness.app_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE richingness.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE richingness.feature_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone reads config" ON richingness.app_config;
CREATE POLICY "Anyone reads config" ON richingness.app_config FOR SELECT TO anon, authenticated USING (TRUE);
DROP POLICY IF EXISTS "Anyone reads live announcements" ON richingness.announcements;
CREATE POLICY "Anyone reads live announcements" ON richingness.announcements FOR SELECT TO anon, authenticated
  USING (active AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now()));
DROP POLICY IF EXISTS "Staff read all announcements" ON richingness.announcements;
CREATE POLICY "Staff read all announcements" ON richingness.announcements FOR SELECT TO authenticated USING (richingness.is_staff());
DROP POLICY IF EXISTS "Anyone reads flags" ON richingness.feature_flags;
CREATE POLICY "Anyone reads flags" ON richingness.feature_flags FOR SELECT TO anon, authenticated USING (TRUE);

-- ── Analytics events: content-free, anonymous, insert-only for clients ───────
CREATE TABLE IF NOT EXISTS richingness.analytics_events (
    id            BIGSERIAL PRIMARY KEY,
    anonymous_id  TEXT NOT NULL CHECK (char_length(anonymous_id) BETWEEN 1 AND 64),
    name          TEXT NOT NULL CHECK (name ~ '^[a-z][a-z0-9_]{1,63}$'),
    props         JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(props) < 2048),
    platform      TEXT CHECK (platform IN ('web', 'ios', 'android', 'desktop')),
    is_signed_in  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS analytics_events_name_time_idx ON richingness.analytics_events (name, created_at);
CREATE INDEX IF NOT EXISTS analytics_events_time_idx ON richingness.analytics_events (created_at);
ALTER TABLE richingness.analytics_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Clients add events" ON richingness.analytics_events;
CREATE POLICY "Clients add events" ON richingness.analytics_events FOR INSERT TO anon, authenticated
  WITH CHECK (created_at > now() - interval '1 day' AND created_at < now() + interval '1 hour');
DROP POLICY IF EXISTS "Admins read events" ON richingness.analytics_events;
CREATE POLICY "Admins read events" ON richingness.analytics_events FOR SELECT TO authenticated USING (richingness.is_staff());

-- ════════════════════════════════════════════════════════════════════════════
-- Functions for signed-in users
-- ════════════════════════════════════════════════════════════════════════════

-- Called on app start: updates last_seen_at and tells the client its role/status.
CREATE OR REPLACE FUNCTION richingness.touch_last_seen() RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r richingness.profiles;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  INSERT INTO richingness.profiles (user_id) VALUES (auth.uid()) ON CONFLICT (user_id) DO NOTHING;
  UPDATE richingness.profiles SET last_seen_at = now() WHERE user_id = auth.uid() RETURNING * INTO r;
  RETURN jsonb_build_object('role', r.role, 'status', r.status, 'support_access_granted', r.support_access_granted);
END;
$$;

CREATE OR REPLACE FUNCTION richingness.update_my_display_name(p_name TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE richingness.profiles SET display_name = left(trim(p_name), 80) WHERE user_id = auth.uid();
END;
$$;

-- Let support see transactions while debugging. Off by default; the user can revoke any time.
CREATE OR REPLACE FUNCTION richingness.set_support_access(p_granted BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  UPDATE richingness.profiles
     SET support_access_granted = p_granted,
         support_access_granted_at = CASE WHEN p_granted THEN now() ELSE NULL END
   WHERE user_id = auth.uid();
  PERFORM richingness.audit(CASE WHEN p_granted THEN 'user.support_access_granted' ELSE 'user.support_access_revoked' END, auth.uid(), 'user', auth.uid()::text, '{}'::jsonb);
END;
$$;

-- Self-service account deletion (removes the auth user; all synced rows cascade).
CREATE OR REPLACE FUNCTION richingness.delete_my_account() RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid UUID := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  PERFORM richingness.audit('user.account_deleted', uid, 'user', uid::text, jsonb_build_object('self_service', true));
  DELETE FROM auth.users WHERE id = uid;
END;
$$;

-- ════════════════════════════════════════════════════════════════════════════
-- Staff / admin functions
-- ════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION richingness.admin_overview() RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result JSONB;
BEGIN
  PERFORM richingness.require_staff();
  SELECT jsonb_build_object(
    'generated_at', now(),
    'total_users', (SELECT count(*) FROM auth.users),
    'suspended_users', (SELECT count(*) FROM richingness.profiles WHERE status = 'suspended'),
    'active_devices', jsonb_build_object(
      'dau', (SELECT count(DISTINCT anonymous_id) FROM richingness.analytics_events WHERE created_at > now() - interval '1 day'),
      'wau', (SELECT count(DISTINCT anonymous_id) FROM richingness.analytics_events WHERE created_at > now() - interval '7 days'),
      'mau', (SELECT count(DISTINCT anonymous_id) FROM richingness.analytics_events WHERE created_at > now() - interval '30 days')
    ),
    'active_accounts', jsonb_build_object(
      'dau', (SELECT count(*) FROM richingness.profiles WHERE last_seen_at > now() - interval '1 day'),
      'wau', (SELECT count(*) FROM richingness.profiles WHERE last_seen_at > now() - interval '7 days'),
      'mau', (SELECT count(*) FROM richingness.profiles WHERE last_seen_at > now() - interval '30 days')
    ),
    'signups_per_day', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('day', d, 'count', c) ORDER BY d), '[]'::jsonb)
      FROM (SELECT date_trunc('day', created_at)::date AS d, count(*) AS c FROM auth.users
            WHERE created_at > now() - interval '30 days' GROUP BY 1) s
    ),
    'conversion', jsonb_build_object(
      'new_devices', (SELECT count(DISTINCT anonymous_id) FROM richingness.analytics_events WHERE name = 'app_opened_new' AND created_at > now() - interval '30 days'),
      'converted', (SELECT count(DISTINCT anonymous_id) FROM richingness.analytics_events WHERE name = 'guest_converted' AND created_at > now() - interval '30 days'),
      'signed_in', (SELECT count(DISTINCT anonymous_id) FROM richingness.analytics_events WHERE name = 'signed_in' AND created_at > now() - interval '30 days')
    ),
    'devices_by_platform', (
      SELECT COALESCE(jsonb_object_agg(platform, c), '{}'::jsonb)
      FROM (SELECT platform, count(*) AS c FROM richingness.devices WHERE deleted_at IS NULL GROUP BY platform) s
    ),
    'sync_health', jsonb_build_object(
      'failed', (SELECT count(*) FROM richingness.client_diagnostics WHERE sync_status = 'failed' AND updated_at > now() - interval '7 days'),
      'conflict', (SELECT count(*) FROM richingness.client_diagnostics WHERE sync_status = 'conflict' AND updated_at > now() - interval '7 days'),
      'synced', (SELECT count(*) FROM richingness.client_diagnostics WHERE sync_status = 'synced' AND updated_at > now() - interval '7 days'),
      'pending_changes', (SELECT COALESCE(sum(pending_count), 0) FROM richingness.client_diagnostics WHERE updated_at > now() - interval '7 days')
    ),
    'tour', jsonb_build_object(
      'started', (SELECT count(DISTINCT anonymous_id) FROM richingness.analytics_events WHERE name = 'tour_step_viewed' AND props ->> 'step' = '1'),
      'completed', (SELECT count(DISTINCT anonymous_id) FROM richingness.analytics_events WHERE name = 'tour_completed'),
      'skipped', (SELECT count(DISTINCT anonymous_id) FROM richingness.analytics_events WHERE name = 'tour_skipped'),
      'steps', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('step', step, 'reached', c) ORDER BY step), '[]'::jsonb)
        FROM (SELECT (props ->> 'step')::int AS step, count(DISTINCT anonymous_id) AS c
              FROM richingness.analytics_events WHERE name = 'tour_step_viewed' AND props ? 'step'
              GROUP BY 1) s
      )
    )
  ) INTO result;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION richingness.admin_list_users(p_search TEXT DEFAULT NULL, p_limit INT DEFAULT 25, p_offset INT DEFAULT 0)
RETURNS TABLE (user_id UUID, email TEXT, display_name TEXT, role TEXT, status TEXT, created_at TIMESTAMPTZ, last_seen_at TIMESTAMPTZ, device_count INT, total_count BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM richingness.require_staff();
  RETURN QUERY
  SELECT u.id,
         u.email::text,
         p.display_name,
         COALESCE(p.role, 'user'),
         COALESCE(p.status, 'active'),
         u.created_at,
         GREATEST(p.last_seen_at, u.last_sign_in_at),
         (SELECT count(*)::int FROM richingness.devices d WHERE d.user_id = u.id AND d.deleted_at IS NULL),
         count(*) OVER ()
  FROM auth.users u
  LEFT JOIN richingness.profiles p ON p.user_id = u.id
  WHERE p_search IS NULL OR p_search = ''
     OR u.email ILIKE '%' || p_search || '%'
     OR p.display_name ILIKE '%' || p_search || '%'
     OR u.id::text = p_search
  ORDER BY u.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100) OFFSET GREATEST(p_offset, 0);
END;
$$;

CREATE OR REPLACE FUNCTION richingness.admin_user_detail(p_user UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result JSONB;
BEGIN
  PERFORM richingness.require_staff();
  SELECT jsonb_build_object(
    'user_id', u.id,
    'email', u.email,
    'created_at', u.created_at,
    'last_sign_in_at', u.last_sign_in_at,
    'email_confirmed', u.email_confirmed_at IS NOT NULL,
    'providers', COALESCE(u.raw_app_meta_data -> 'providers', '[]'::jsonb),
    'profile', to_jsonb(p),
    'devices', (SELECT COALESCE(jsonb_agg(jsonb_build_object('device_id', d.device_id, 'platform', d.platform, 'name', d.device_name, 'app_version', d.app_version, 'platform_version', d.platform_version, 'last_seen', d.last_seen) ORDER BY d.last_seen DESC), '[]'::jsonb)
                FROM richingness.devices d WHERE d.user_id = u.id AND d.deleted_at IS NULL),
    'diagnostics', (SELECT COALESCE(jsonb_agg(to_jsonb(c) - 'user_id' ORDER BY c.updated_at DESC), '[]'::jsonb)
                    FROM richingness.client_diagnostics c WHERE c.user_id = u.id),
    'counts', jsonb_build_object(
      'accounts', (SELECT count(*) FROM richingness.accounts a WHERE a.user_id = u.id AND a.deleted_at IS NULL),
      'categories', (SELECT count(*) FROM richingness.budget_categories c WHERE c.user_id = u.id AND c.deleted_at IS NULL),
      'transactions', (SELECT count(*) FROM richingness.ledger_operations l WHERE l.user_id = u.id AND l.deleted_at IS NULL),
      'goals', (SELECT count(*) FROM richingness.saving_goals g WHERE g.user_id = u.id AND g.deleted_at IS NULL),
      'bills', (SELECT count(*) FROM richingness.scheduled_spends s WHERE s.user_id = u.id AND s.deleted_at IS NULL),
      'income_rules', (SELECT count(*) FROM richingness.income_sources i WHERE i.user_id = u.id AND i.deleted_at IS NULL)
    ),
    'recent_audit', (SELECT COALESCE(jsonb_agg(x ORDER BY x."timestamp" DESC), '[]'::jsonb) FROM (
                       SELECT a.action, a.actor_email, a."timestamp", a.changes FROM richingness.audit_logs a
                       WHERE a.user_id = u.id ORDER BY a."timestamp" DESC LIMIT 15) x)
  ) INTO result
  FROM auth.users u LEFT JOIN richingness.profiles p ON p.user_id = u.id
  WHERE u.id = p_user;
  IF result IS NULL THEN RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002'; END IF;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION richingness.admin_set_user_status(p_user UUID, p_status TEXT, p_reason TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_status TEXT;
BEGIN
  PERFORM richingness.require_admin();
  IF p_status NOT IN ('active', 'suspended') THEN RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023'; END IF;
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'You cannot change your own status' USING ERRCODE = '42501'; END IF;
  INSERT INTO richingness.profiles (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  SELECT status INTO old_status FROM richingness.profiles WHERE user_id = p_user;
  UPDATE richingness.profiles SET status = p_status WHERE user_id = p_user;
  IF p_status = 'suspended' THEN
    DELETE FROM auth.sessions WHERE user_id = p_user; -- refresh tokens cascade
  END IF;
  PERFORM richingness.audit(CASE WHEN p_status = 'suspended' THEN 'admin.user_suspended' ELSE 'admin.user_restored' END,
                            p_user, 'user', p_user::text, jsonb_build_object('from', old_status, 'to', p_status, 'reason', p_reason));
END;
$$;

CREATE OR REPLACE FUNCTION richingness.admin_set_user_role(p_user UUID, p_role TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_role TEXT;
BEGIN
  PERFORM richingness.require_admin();
  IF p_role NOT IN ('user', 'admin', 'support') THEN RAISE EXCEPTION 'Invalid role' USING ERRCODE = '22023'; END IF;
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'You cannot change your own role' USING ERRCODE = '42501'; END IF;
  INSERT INTO richingness.profiles (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  SELECT role INTO old_role FROM richingness.profiles WHERE user_id = p_user;
  UPDATE richingness.profiles SET role = p_role WHERE user_id = p_user;
  PERFORM richingness.audit('admin.role_changed', p_user, 'user', p_user::text, jsonb_build_object('from', old_role, 'to', p_role));
END;
$$;

CREATE OR REPLACE FUNCTION richingness.admin_force_sign_out(p_user UUID) RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n INT;
BEGIN
  PERFORM richingness.require_admin();
  DELETE FROM auth.sessions WHERE user_id = p_user;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM richingness.audit('admin.forced_sign_out', p_user, 'user', p_user::text, jsonb_build_object('sessions_revoked', n));
  RETURN n;
END;
$$;

-- GDPR-style export of everything stored for a user. Audited.
CREATE OR REPLACE FUNCTION richingness.admin_export_user(p_user UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result JSONB;
BEGIN
  PERFORM richingness.require_admin();
  SELECT jsonb_build_object(
    'exported_at', now(),
    'user', (SELECT jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at) FROM auth.users u WHERE u.id = p_user),
    'profile', (SELECT to_jsonb(p) FROM richingness.profiles p WHERE p.user_id = p_user),
    'accounts', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.accounts x WHERE x.user_id = p_user),
    'categories', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.budget_categories x WHERE x.user_id = p_user),
    'ledger', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id' ORDER BY x.date), '[]'::jsonb) FROM richingness.ledger_operations x WHERE x.user_id = p_user),
    'goals', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.saving_goals x WHERE x.user_id = p_user),
    'income_sources', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.income_sources x WHERE x.user_id = p_user),
    'scheduled_spends', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.scheduled_spends x WHERE x.user_id = p_user),
    'category_borrows', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.category_borrows x WHERE x.user_id = p_user),
    'borrow_repayments', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.borrow_repayments x WHERE x.user_id = p_user),
    'recovery_events', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.recovery_events x WHERE x.user_id = p_user),
    'user_settings', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.user_settings x WHERE x.user_id = p_user),
    'devices', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) FROM richingness.devices x WHERE x.user_id = p_user)
  ) INTO result;
  PERFORM richingness.audit('admin.data_exported', p_user, 'user', p_user::text, '{}'::jsonb);
  RETURN result;
END;
$$;

-- Delete an account on request. The caller must type the user's email to confirm.
CREATE OR REPLACE FUNCTION richingness.admin_delete_user(p_user UUID, p_confirm_email TEXT, p_reason TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE target_email TEXT;
BEGIN
  PERFORM richingness.require_admin();
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'Use self-service deletion for your own account' USING ERRCODE = '42501'; END IF;
  SELECT email INTO target_email FROM auth.users WHERE id = p_user;
  IF target_email IS NULL THEN RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002'; END IF;
  IF lower(trim(p_confirm_email)) <> lower(target_email) THEN
    RAISE EXCEPTION 'Confirmation email does not match' USING ERRCODE = '22023';
  END IF;
  PERFORM richingness.audit('admin.user_deleted', p_user, 'user', p_user::text, jsonb_build_object('reason', p_reason));
  DELETE FROM auth.users WHERE id = p_user;
END;
$$;

-- Read a user's transactions while debugging — only if they granted support access. Audited.
CREATE OR REPLACE FUNCTION richingness.admin_user_ledger(p_user UUID, p_limit INT DEFAULT 100) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result JSONB;
BEGIN
  PERFORM richingness.require_admin();
  IF NOT richingness.has_support_consent(p_user) THEN
    RAISE EXCEPTION 'The user has not granted support access' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id' ORDER BY x.date DESC), '[]'::jsonb) INTO result
  FROM (SELECT * FROM richingness.ledger_operations WHERE user_id = p_user ORDER BY date DESC LIMIT LEAST(p_limit, 500)) x;
  PERFORM richingness.audit('support.ledger_viewed', p_user, 'user', p_user::text, jsonb_build_object('rows', jsonb_array_length(result)));
  RETURN result;
END;
$$;

-- Support: find a user by email and see sync errors + app versions. No financial content.
CREATE OR REPLACE FUNCTION richingness.admin_support_lookup(p_email TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid UUID;
BEGIN
  PERFORM richingness.require_staff();
  SELECT id INTO uid FROM auth.users WHERE lower(email) = lower(trim(p_email));
  IF uid IS NULL THEN RETURN NULL; END IF;
  PERFORM richingness.audit('support.lookup', uid, 'user', uid::text, '{}'::jsonb);
  RETURN richingness.admin_user_detail(uid);
END;
$$;

CREATE OR REPLACE FUNCTION richingness.admin_set_config(p_key TEXT, p_value JSONB, p_description TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_value JSONB;
BEGIN
  PERFORM richingness.require_admin();
  SELECT value INTO old_value FROM richingness.app_config WHERE key = p_key;
  INSERT INTO richingness.app_config (key, value, description, updated_at, updated_by)
  VALUES (p_key, p_value, p_description, now(), auth.uid())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, description = COALESCE(EXCLUDED.description, richingness.app_config.description), updated_at = now(), updated_by = auth.uid();
  PERFORM richingness.audit('admin.config_updated', NULL, 'app_config', p_key, jsonb_build_object('before', old_value, 'after', p_value));
END;
$$;

CREATE OR REPLACE FUNCTION richingness.admin_upsert_announcement(
  p_id UUID, p_title TEXT, p_body TEXT, p_audience TEXT, p_starts_at TIMESTAMPTZ, p_ends_at TIMESTAMPTZ, p_active BOOLEAN
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE new_id UUID;
BEGIN
  PERFORM richingness.require_admin();
  IF p_id IS NULL THEN
    INSERT INTO richingness.announcements (title, body, audience, starts_at, ends_at, active, created_by)
    VALUES (p_title, COALESCE(p_body, ''), COALESCE(p_audience, 'all'), p_starts_at, p_ends_at, COALESCE(p_active, TRUE), auth.uid())
    RETURNING id INTO new_id;
    PERFORM richingness.audit('admin.announcement_created', NULL, 'announcement', new_id::text, jsonb_build_object('title', p_title, 'audience', p_audience));
  ELSE
    UPDATE richingness.announcements
       SET title = p_title, body = COALESCE(p_body, ''), audience = COALESCE(p_audience, 'all'), starts_at = p_starts_at,
           ends_at = p_ends_at, active = COALESCE(p_active, TRUE), updated_at = now()
     WHERE id = p_id RETURNING id INTO new_id;
    IF new_id IS NULL THEN RAISE EXCEPTION 'Announcement not found' USING ERRCODE = 'P0002'; END IF;
    PERFORM richingness.audit('admin.announcement_updated', NULL, 'announcement', new_id::text, jsonb_build_object('title', p_title, 'active', p_active));
  END IF;
  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION richingness.admin_delete_announcement(p_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM richingness.require_admin();
  DELETE FROM richingness.announcements WHERE id = p_id;
  PERFORM richingness.audit('admin.announcement_deleted', NULL, 'announcement', p_id::text, '{}'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION richingness.admin_set_flag(p_key TEXT, p_enabled BOOLEAN, p_description TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_enabled BOOLEAN;
BEGIN
  PERFORM richingness.require_admin();
  SELECT enabled INTO old_enabled FROM richingness.feature_flags WHERE key = p_key;
  INSERT INTO richingness.feature_flags (key, enabled, description, updated_at, updated_by)
  VALUES (p_key, p_enabled, p_description, now(), auth.uid())
  ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, description = COALESCE(EXCLUDED.description, richingness.feature_flags.description), updated_at = now(), updated_by = auth.uid();
  PERFORM richingness.audit('admin.flag_changed', NULL, 'feature_flag', p_key, jsonb_build_object('from', old_enabled, 'to', p_enabled));
END;
$$;

-- ── Privileges: functions are private unless granted below ───────────────────
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA richingness FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  richingness.staff_role(), richingness.is_admin(), richingness.is_staff(), richingness.is_active_user(),
  richingness.has_support_consent(UUID),
  richingness.touch_last_seen(), richingness.update_my_display_name(TEXT), richingness.set_support_access(BOOLEAN),
  richingness.delete_my_account(),
  richingness.admin_overview(), richingness.admin_list_users(TEXT, INT, INT), richingness.admin_user_detail(UUID),
  richingness.admin_set_user_status(UUID, TEXT, TEXT), richingness.admin_set_user_role(UUID, TEXT),
  richingness.admin_force_sign_out(UUID), richingness.admin_export_user(UUID), richingness.admin_delete_user(UUID, TEXT, TEXT),
  richingness.admin_user_ledger(UUID, INT), richingness.admin_support_lookup(TEXT),
  richingness.admin_set_config(TEXT, JSONB, TEXT),
  richingness.admin_upsert_announcement(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN),
  richingness.admin_delete_announcement(UUID), richingness.admin_set_flag(TEXT, BOOLEAN, TEXT)
TO authenticated;
-- Triggers run regardless of EXECUTE grants; keep the trigger helpers callable by the system only.
GRANT EXECUTE ON FUNCTION richingness.touch_updated_at(), richingness.ledger_append_only() TO authenticated, service_role;

GRANT SELECT ON richingness.app_config, richingness.announcements, richingness.feature_flags TO anon, authenticated;
GRANT INSERT ON richingness.analytics_events TO anon, authenticated;
GRANT SELECT ON richingness.analytics_events TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE richingness.analytics_events_id_seq TO anon, authenticated;
GRANT SELECT ON richingness.profiles TO authenticated;
GRANT ALL ON richingness.profiles, richingness.app_config, richingness.announcements, richingness.feature_flags, richingness.analytics_events TO service_role;

-- ── Seed server-managed defaults (clients fall back to bundled copies offline) ──
INSERT INTO richingness.app_config (key, value, description) VALUES
('allocation_templates', '[
  {"id":"tmpl-503020","title":"50/30/20 Rule Budget","category":"Balanced Lifestyle","description":"50% Needs (Rent, Food), 30% Wants (Hobbies, Dining), 20% Savings (Emergency, Investments).","allocations":[{"name":"Needs","percentage":50},{"name":"Wants","percentage":30},{"name":"Savings","percentage":20}]},
  {"id":"tmpl-zero-based","title":"Strict Zero-Based","category":"Strict Discipline","description":"Every single rupee is assigned a specific job. Income minus all categories equals exactly zero.","allocations":[{"name":"Fixed Costs","percentage":45},{"name":"Discretionary","percentage":25},{"name":"Debt Payoff","percentage":20},{"name":"Buffer","percentage":10}]},
  {"id":"tmpl-freelancer","title":"Freelancer Variable Cashflow","category":"Irregular Income","description":"For consultants and creators: a built-in tax pool and an expense cushion.","allocations":[{"name":"Operating Expenses","percentage":35},{"name":"Tax Buffer","percentage":25},{"name":"Owner Pay","percentage":30},{"name":"Emergency Fund","percentage":10}]},
  {"id":"tmpl-fire","title":"FIRE Aggressive","category":"Early Retirement","description":"Live frugally and invest the rest into index funds.","allocations":[{"name":"Index Investments","percentage":50},{"name":"Essential Living","percentage":35},{"name":"Safety Pool","percentage":10},{"name":"Joy Spending","percentage":5}]},
  {"id":"tmpl-602020","title":"60/20/20 Comfort","category":"Comfortable","description":"More room for essentials, with steady goals and guilt-free fun.","allocations":[{"name":"Essentials","percentage":60},{"name":"Goals","percentage":20},{"name":"Fun","percentage":20}]}
]'::jsonb, 'Budget templates shown in Settings → Budget template and the setup tour'),
('default_category_tree', '[
  {"name":"Needs","share":50,"children":[{"name":"Rent","priority":"High"},{"name":"Food","children":[{"name":"Groceries","priority":"High"},{"name":"Dining Out","priority":"Low"}]},{"name":"Utilities","children":[{"name":"Electricity","priority":"High"},{"name":"Internet & phone","priority":"High"}]},{"name":"Transport","children":[{"name":"Fuel","priority":"Medium"},{"name":"Cabs & metro","priority":"Medium"}]}]},
  {"name":"Wants","share":30,"children":[{"name":"Shopping","children":[{"name":"Clothing","priority":"Low"},{"name":"Gadgets","priority":"Low"}]},{"name":"Entertainment","priority":"Low"},{"name":"Travel","priority":"Medium"}]},
  {"name":"Savings","share":20,"children":[{"name":"Emergency Fund","priority":"High"},{"name":"Index SIP","priority":"High"}]}
]'::jsonb, 'Starting category tree suggested to new users')
ON CONFLICT (key) DO NOTHING;

INSERT INTO richingness.feature_flags (key, enabled, description) VALUES
  ('smart_recovery', TRUE, 'Offer Smart Recovery when a category is overspent'),
  ('alerts_strip', TRUE, 'Show the alert strip at the bottom of Home'),
  ('reports_beta', FALSE, 'Show the experimental reports screen')
ON CONFLICT (key) DO NOTHING;
