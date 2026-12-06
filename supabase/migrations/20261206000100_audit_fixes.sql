-- ════════════════════════════════════════════════════════════════════════════
-- Richingness · Audit fixes (docs/AUDIT_2026-12-06.md)
--
--  M6   Admins no longer SELECT users' financial tables directly. Financial content is only
--       reachable through SECURITY DEFINER RPCs that write an audit row (admin_user_ledger,
--       admin_export_user). Staff "read everything" policies on devices/diagnostics dropped too
--       (the admin console reads them through admin_user_detail / admin_overview).
--  M7   ledger_operations: an UPDATE may only change hlc_timestamp/updated_at (idempotent
--       re-upload). Money, identity, note, exchange_rate and deleted_at are frozen. DELETE only
--       via the auth.users cascade. DELETE privilege revoked from clients.
--  M2   Stale-write guard: an UPDATE whose hlc_timestamp is older than the stored row is skipped
--       silently (BEFORE UPDATE trigger returns NULL; upserts don't error).
--  Low  audit_logs: no client INSERT; log_user_event() RPC with an allow-list instead.
--  Low  analytics_events: no direct INSERT; track_event() RPC (allow-list, size cap, rate limit,
--       server-derived is_signed_in and created_at).
--  Low  Suspension: client_diagnostics + audit_logs restricted; profile RPCs respect it;
--       suspend bans sign-in (auth.users.banned_until) and revokes sessions/refresh tokens.
--  Low  admin_delete_user accepts user id / phone as confirmation; clear error if the DB role
--       can't delete from auth.users. admin_user_ledger clamps p_limit to 1..500.
--  Low  has_support_consent() no longer executable by clients.
--  Low  Default privileges no longer grant future tables to authenticated; explicit grants.
-- Safe to re-run.
-- ════════════════════════════════════════════════════════════════════════════

-- ── M6. No direct admin/staff SELECT on user data ────────────────────────────
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts', 'budget_categories', 'ledger_operations', 'saving_goals', 'user_preferences',
    'income_sources', 'scheduled_spends', 'category_borrows', 'borrow_repayments', 'recovery_events', 'user_settings'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Admins read with consent" ON richingness.%I', t);
  END LOOP;
  -- Staff read these through admin_user_detail()/admin_overview() (SECURITY DEFINER). A direct
  -- policy also made every staff device pull all users' devices during sync (audit H2).
  FOREACH t IN ARRAY ARRAY['devices', 'client_diagnostics'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Staff read" ON richingness.%I', t);
  END LOOP;
END $$;

-- ── 9. has_support_consent: definer functions only ───────────────────────────
REVOKE ALL ON FUNCTION richingness.has_support_consent(UUID) FROM PUBLIC, anon, authenticated;

-- ── M7. Append-only ledger, for real ─────────────────────────────────────────
-- Every column except the sync bookkeeping (hlc_timestamp, updated_at — the latter is set by the
-- server anyway) must be identical on UPDATE. That freezes id, user_id, account ids, type, amount,
-- currency, exchange_rate, date, reference_id, note and deleted_at, and any column added later.
-- SECURITY DEFINER so the auth.users lookup works whoever fires it.
CREATE OR REPLACE FUNCTION richingness.ledger_append_only() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- The only legitimate delete is the ON DELETE CASCADE from auth.users: by the time the
    -- cascade reaches this row the owner is already gone.
    IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.user_id) THEN
      RAISE EXCEPTION 'ledger_operations is append-only: write a compensating entry instead of deleting %', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF (to_jsonb(NEW) - 'hlc_timestamp' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'hlc_timestamp' - 'updated_at') THEN
    RAISE EXCEPTION 'ledger_operations is append-only: % cannot be edited or deleted, add a reversing entry', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ledger_append_only ON richingness.ledger_operations;
CREATE TRIGGER ledger_append_only
  BEFORE UPDATE OR DELETE ON richingness.ledger_operations
  FOR EACH ROW EXECUTE FUNCTION richingness.ledger_append_only();

-- ── M2. Skip stale writes (older HLC than the stored row) ────────────────────
-- HLC strings are fixed-width and sort lexically; compare bytewise (COLLATE "C").
-- Returning NULL from a BEFORE UPDATE row trigger skips that row without an error, so an
-- upsert (INSERT … ON CONFLICT DO UPDATE) from an out-of-date device becomes a no-op.
-- Named aa_* so it fires before the other BEFORE UPDATE triggers (alphabetical order).
CREATE OR REPLACE FUNCTION richingness.reject_stale_hlc() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Deletes always win (matches the client's conflict rule), even from a device with an older clock.
  -- to_jsonb keeps this safe on tables without a deleted_at column (devices, user_preferences).
  IF (to_jsonb(NEW) ->> 'deleted_at') IS NOT NULL AND (to_jsonb(OLD) ->> 'deleted_at') IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.hlc_timestamp COLLATE "C" < OLD.hlc_timestamp COLLATE "C" THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts', 'budget_categories', 'ledger_operations', 'saving_goals', 'devices', 'user_preferences',
    'income_sources', 'scheduled_spends', 'category_borrows', 'borrow_repayments', 'recovery_events', 'user_settings'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS aa_reject_stale_hlc ON richingness.%I', t);
    EXECUTE format('CREATE TRIGGER aa_reject_stale_hlc BEFORE UPDATE ON richingness.%I FOR EACH ROW EXECUTE FUNCTION richingness.reject_stale_hlc()', t);
  END LOOP;
END $$;

-- ── 4. Audit log: server-written only ────────────────────────────────────────
DROP POLICY IF EXISTS "Users record own security events" ON richingness.audit_logs;

CREATE OR REPLACE FUNCTION richingness.log_user_event(action TEXT, entity_type TEXT, entity_id TEXT, changes JSONB DEFAULT '{}'::jsonb)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid       UUID  := auth.uid();
  v_action  TEXT  := lower(trim(COALESCE(log_user_event.action, '')));
  v_type    TEXT  := COALESCE(NULLIF(trim(log_user_event.entity_type), ''), 'user');
  v_entity  TEXT  := COALESCE(log_user_event.entity_id, '');
  v_changes JSONB := COALESCE(log_user_event.changes, '{}'::jsonb);
  v_email   TEXT;
  v_id      TEXT;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF NOT richingness.is_active_user() THEN RAISE EXCEPTION 'Account suspended' USING ERRCODE = '42501'; END IF;
  -- Events the server writes itself (user.signed_up, user.support_access_*, user.account_deleted)
  -- are deliberately not on this list so clients can't forge them.
  IF NOT (v_action = ANY (ARRAY[
    'user.signed_in', 'user.signed_out', 'user.password_changed', 'user.email_changed',
    'user.mfa_enabled', 'user.mfa_disabled', 'user.data_exported', 'user.backup_restored',
    'user.data_reset', 'user.device_removed'
  ])) THEN
    RAISE EXCEPTION 'Unknown user event %', v_action USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_changes) <> 'object' OR octet_length(v_changes::text) > 4096 THEN
    RAISE EXCEPTION 'changes must be a JSON object of at most 4 KB' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_type) > 64 OR char_length(v_entity) > 128 THEN
    RAISE EXCEPTION 'entity_type/entity_id too long' USING ERRCODE = '22023';
  END IF;
  -- Flood guard: at most 60 self-logged events per user per hour; extra ones are dropped.
  IF (SELECT count(*) FROM richingness.audit_logs a
      WHERE a.actor_id = uid AND a.action LIKE 'user.%' AND a."timestamp" > now() - interval '1 hour') >= 60 THEN
    RETURN NULL;
  END IF;
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = uid;
  INSERT INTO richingness.audit_logs (user_id, actor_id, actor_email, target_email, action, entity_type, entity_id, changes, device_id)
  VALUES (uid, uid, v_email, v_email, v_action, v_type, v_entity, v_changes, 'client')
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- ── 5. Analytics: RPC only ───────────────────────────────────────────────────
DROP POLICY IF EXISTS "Clients add events" ON richingness.analytics_events;
CREATE INDEX IF NOT EXISTS analytics_events_anon_time_idx ON richingness.analytics_events (anonymous_id, created_at);

-- Silently drops anything invalid or over the limit: analytics must never break the app.
CREATE OR REPLACE FUNCTION richingness.track_event(p_anonymous_id TEXT, p_name TEXT, p_props JSONB DEFAULT '{}'::jsonb, p_platform TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_props    JSONB := COALESCE(p_props, '{}'::jsonb);
  v_platform TEXT  := CASE WHEN p_platform IN ('web', 'ios', 'android', 'desktop') THEN p_platform END;
BEGIN
  IF p_anonymous_id IS NULL OR char_length(p_anonymous_id) NOT BETWEEN 1 AND 64 THEN RETURN; END IF;
  IF p_name IS NULL OR NOT (p_name = ANY (ARRAY[
    'app_opened', 'app_opened_new', 'signed_in', 'guest_converted', 'guest_upgraded',
    'tour_step_viewed', 'tour_completed', 'tour_skipped',
    'income_deposited', 'bill_paid_early', 'recovery_used', 'data_exported', 'account_deleted'
  ])) THEN RETURN; END IF;
  IF jsonb_typeof(v_props) <> 'object' OR octet_length(v_props::text) > 1024 THEN RETURN; END IF;
  -- Per-device limit: 200 events per rolling hour.
  IF (SELECT count(*) FROM richingness.analytics_events e
      WHERE e.anonymous_id = p_anonymous_id AND e.created_at > now() - interval '1 hour') >= 200 THEN
    RETURN;
  END IF;
  -- Global circuit breaker against rotating anonymous ids.
  IF (SELECT count(*) FROM richingness.analytics_events e WHERE e.created_at > now() - interval '1 minute') >= 6000 THEN
    RETURN;
  END IF;
  INSERT INTO richingness.analytics_events (anonymous_id, name, props, platform, is_signed_in, created_at)
  VALUES (p_anonymous_id, p_name, v_props, v_platform, auth.uid() IS NOT NULL, now());
END;
$$;

-- ── 6. Suspension ────────────────────────────────────────────────────────────
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['client_diagnostics', 'audit_logs'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Suspended cannot insert" ON richingness.%I', t);
    EXECUTE format('CREATE POLICY "Suspended cannot insert" ON richingness.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (richingness.is_active_user())', t);
    EXECUTE format('DROP POLICY IF EXISTS "Suspended cannot update" ON richingness.%I', t);
    EXECUTE format('CREATE POLICY "Suspended cannot update" ON richingness.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (richingness.is_active_user())', t);
    EXECUTE format('DROP POLICY IF EXISTS "Suspended cannot delete" ON richingness.%I', t);
    EXECUTE format('CREATE POLICY "Suspended cannot delete" ON richingness.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (richingness.is_active_user())', t);
  END LOOP;
END $$;

-- Still returns role/status so a suspended client learns it is suspended; only active users
-- bump last_seen_at.
CREATE OR REPLACE FUNCTION richingness.touch_last_seen() RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r richingness.profiles;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  INSERT INTO richingness.profiles (user_id) VALUES (auth.uid()) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO r FROM richingness.profiles WHERE user_id = auth.uid();
  IF r.status = 'active' THEN
    UPDATE richingness.profiles SET last_seen_at = now() WHERE user_id = auth.uid() RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('role', r.role, 'status', r.status, 'support_access_granted', r.support_access_granted);
END;
$$;

CREATE OR REPLACE FUNCTION richingness.update_my_display_name(p_name TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF NOT richingness.is_active_user() THEN RAISE EXCEPTION 'Account suspended' USING ERRCODE = '42501'; END IF;
  UPDATE richingness.profiles SET display_name = left(trim(p_name), 80) WHERE user_id = auth.uid();
END;
$$;

-- A suspended user may still revoke access (privacy-protective) but cannot grant it.
CREATE OR REPLACE FUNCTION richingness.set_support_access(p_granted BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF p_granted IS NULL THEN RAISE EXCEPTION 'p_granted is required' USING ERRCODE = '22023'; END IF;
  IF p_granted AND NOT richingness.is_active_user() THEN
    RAISE EXCEPTION 'Account suspended' USING ERRCODE = '42501';
  END IF;
  UPDATE richingness.profiles
     SET support_access_granted = p_granted,
         support_access_granted_at = CASE WHEN p_granted THEN now() ELSE NULL END
   WHERE user_id = auth.uid();
  PERFORM richingness.audit(CASE WHEN p_granted THEN 'user.support_access_granted' ELSE 'user.support_access_revoked' END, auth.uid(), 'user', auth.uid()::text, '{}'::jsonb);
END;
$$;

-- Suspend = read-only data + no sign-in + every session revoked. Restore lifts the ban.
-- Each auth.* write is in its own block: if the migration role lacks rights on auth.* the
-- profile status still changes and the audit row records what could not be applied.
CREATE OR REPLACE FUNCTION richingness.admin_set_user_status(p_user UUID, p_status TEXT, p_reason TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  old_status TEXT;
  ban_ok     BOOLEAN := TRUE;
  sessions_n INT := 0;
  revoke_ok  BOOLEAN := TRUE;
BEGIN
  PERFORM richingness.require_admin();
  IF p_status NOT IN ('active', 'suspended') THEN RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023'; END IF;
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'You cannot change your own status' USING ERRCODE = '42501'; END IF;
  INSERT INTO richingness.profiles (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  SELECT status INTO old_status FROM richingness.profiles WHERE user_id = p_user;
  UPDATE richingness.profiles SET status = p_status WHERE user_id = p_user;

  BEGIN
    UPDATE auth.users
       SET banned_until = CASE WHEN p_status = 'suspended' THEN now() + interval '100 years' ELSE NULL END
     WHERE id = p_user;
  EXCEPTION WHEN insufficient_privilege OR undefined_column THEN
    ban_ok := FALSE;
  END;

  IF p_status = 'suspended' THEN
    BEGIN
      DELETE FROM auth.refresh_tokens WHERE user_id = p_user::text;
      DELETE FROM auth.sessions WHERE user_id = p_user;
      GET DIAGNOSTICS sessions_n = ROW_COUNT;
    EXCEPTION WHEN insufficient_privilege OR undefined_table THEN
      revoke_ok := FALSE;
    END;
  END IF;

  PERFORM richingness.audit(
    CASE WHEN p_status = 'suspended' THEN 'admin.user_suspended' ELSE 'admin.user_restored' END,
    p_user, 'user', p_user::text,
    jsonb_build_object('from', old_status, 'to', p_status, 'reason', p_reason,
                       'sign_in_ban_applied', ban_ok,
                       'sessions_revoked', CASE WHEN p_status = 'suspended' THEN to_jsonb(CASE WHEN revoke_ok THEN sessions_n END) ELSE 'null'::jsonb END));
END;
$$;

-- ── 8. Deleting users ────────────────────────────────────────────────────────
-- Same signature as before (callers unchanged). p_confirm_email may be the user's email, phone
-- number (digits compared) or user id, so phone-only accounts can be deleted.
CREATE OR REPLACE FUNCTION richingness.admin_delete_user(p_user UUID, p_confirm_email TEXT, p_reason TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  t_email TEXT;
  t_phone TEXT;
  c       TEXT := lower(trim(COALESCE(p_confirm_email, '')));
  c_digits TEXT;
  t_digits TEXT;
BEGIN
  PERFORM richingness.require_admin();
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'Use self-service deletion for your own account' USING ERRCODE = '42501'; END IF;
  SELECT u.email, u.phone INTO t_email, t_phone FROM auth.users u WHERE u.id = p_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002'; END IF;
  c_digits := regexp_replace(c, '[^0-9]', '', 'g');
  t_digits := regexp_replace(COALESCE(t_phone, ''), '[^0-9]', '', 'g');
  IF c = '' OR NOT (
       c = lower(p_user::text)
    OR (COALESCE(t_email, '') <> '' AND c = lower(t_email))
    OR (t_digits <> '' AND c_digits = t_digits)
  ) THEN
    RAISE EXCEPTION 'Confirmation does not match the user''s email, phone or id' USING ERRCODE = '22023';
  END IF;
  PERFORM richingness.audit('admin.user_deleted', p_user, 'user', p_user::text,
                            jsonb_build_object('reason', p_reason, 'phone_account', COALESCE(t_email, '') = ''));
  BEGIN
    DELETE FROM auth.users WHERE id = p_user;
  EXCEPTION WHEN insufficient_privilege THEN
    -- Not 42501 on purpose: the admin UI maps 42501 to a generic "no permission" message.
    RAISE EXCEPTION 'The database role that owns this function cannot delete from auth.users on this project. Delete user % in Supabase Dashboard > Authentication > Users (synced data cascades).', p_user
      USING ERRCODE = 'P0001';
  END;
END;
$$;

CREATE OR REPLACE FUNCTION richingness.delete_my_account() RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid UUID := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  PERFORM richingness.audit('user.account_deleted', uid, 'user', uid::text, jsonb_build_object('self_service', true));
  BEGIN
    DELETE FROM auth.users WHERE id = uid;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION 'Account deletion is not enabled on this server yet. Please contact support from Settings > Help & Support.'
      USING ERRCODE = 'P0001';
  END;
END;
$$;

-- ── 10. admin_user_ledger: clamp p_limit to 1..500 ───────────────────────────
CREATE OR REPLACE FUNCTION richingness.admin_user_ledger(p_user UUID, p_limit INT DEFAULT 100) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  result JSONB;
  lim    INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
BEGIN
  PERFORM richingness.require_admin();
  IF NOT richingness.has_support_consent(p_user) THEN
    RAISE EXCEPTION 'The user has not granted support access' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'user_id' ORDER BY x.date DESC), '[]'::jsonb) INTO result
  FROM (SELECT * FROM richingness.ledger_operations WHERE user_id = p_user ORDER BY date DESC LIMIT lim) x;
  PERFORM richingness.audit('support.ledger_viewed', p_user, 'user', p_user::text,
                            jsonb_build_object('rows', jsonb_array_length(result), 'limit', lim));
  RETURN result;
END;
$$;

-- ── Function privileges (new functions default to EXECUTE for PUBLIC) ────────
REVOKE ALL ON FUNCTION richingness.log_user_event(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION richingness.track_event(TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION richingness.reject_stale_hlc() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION richingness.log_user_event(TEXT, TEXT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION richingness.track_event(TEXT, TEXT, JSONB, TEXT) TO anon, authenticated;
-- Trigger helpers (calling them directly just errors).
GRANT EXECUTE ON FUNCTION richingness.reject_stale_hlc(), richingness.ledger_append_only() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION richingness.log_user_event(TEXT, TEXT, TEXT, JSONB), richingness.track_event(TEXT, TEXT, JSONB, TEXT) TO service_role;

-- ── 11. Table privileges: explicit, least privilege ──────────────────────────
-- Future tables are no longer readable/writable by signed-in users until granted on purpose.
ALTER DEFAULT PRIVILEGES IN SCHEMA richingness REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM authenticated;

REVOKE ALL ON ALL TABLES IN SCHEMA richingness FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA richingness FROM anon, authenticated;

-- Synced user data (RLS: owner only; suspended users read-only).
GRANT SELECT, INSERT, UPDATE, DELETE ON
  richingness.accounts, richingness.budget_categories, richingness.saving_goals, richingness.devices,
  richingness.user_preferences, richingness.income_sources, richingness.scheduled_spends,
  richingness.category_borrows, richingness.borrow_repayments, richingness.recovery_events,
  richingness.user_settings, richingness.client_diagnostics
TO authenticated;
-- Ledger: append-only, never deleted by clients (soft deletes are refused by the trigger too).
GRANT SELECT, INSERT, UPDATE ON richingness.ledger_operations TO authenticated;
-- Read-only for clients; writes go through SECURITY DEFINER functions.
GRANT SELECT ON richingness.audit_logs, richingness.profiles, richingness.analytics_events TO authenticated;
GRANT SELECT ON richingness.app_config, richingness.announcements, richingness.feature_flags TO anon, authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA richingness TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA richingness TO service_role;
