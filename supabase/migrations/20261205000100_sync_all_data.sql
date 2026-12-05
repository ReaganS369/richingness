-- ════════════════════════════════════════════════════════════════════════════
-- Richingness · Phase 2 · Make every piece of data sync
--
--  1. Per-user primary keys  (user_id, id)  — client ids are only unique per user.
--  2. Cross-row foreign keys dropped — the server is a replica of an offline-first
--     client; rows may arrive in any order. Ownership (user_id → auth.users) stays.
--  3. Server-assigned updated_at on every write — the pull cursor never depends on
--     a device clock.
--  4. Ledger is append-only at the database level too.
--  5. New synced tables: income_sources, scheduled_spends, category_borrows,
--     borrow_repayments, recovery_events, user_settings, client_diagnostics.
--  6. Grants so PostgREST can serve the schema (add `richingness` to Exposed schemas).
-- Idempotent where practical so it can be re-run on a partially migrated project.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1/2. Keys ────────────────────────────────────────────────────────────────
ALTER TABLE richingness.ledger_operations DROP CONSTRAINT IF EXISTS ledger_operations_account_id_fkey;
ALTER TABLE richingness.ledger_operations DROP CONSTRAINT IF EXISTS ledger_operations_to_account_id_fkey;
ALTER TABLE richingness.saving_goals      DROP CONSTRAINT IF EXISTS saving_goals_category_id_fkey;
ALTER TABLE richingness.budget_categories DROP CONSTRAINT IF EXISTS budget_categories_parent_id_fkey;

ALTER TABLE richingness.accounts          DROP CONSTRAINT IF EXISTS accounts_pkey;
ALTER TABLE richingness.accounts          ADD  CONSTRAINT accounts_pkey PRIMARY KEY (user_id, id);
ALTER TABLE richingness.budget_categories DROP CONSTRAINT IF EXISTS budget_categories_pkey;
ALTER TABLE richingness.budget_categories ADD  CONSTRAINT budget_categories_pkey PRIMARY KEY (user_id, id);
ALTER TABLE richingness.ledger_operations DROP CONSTRAINT IF EXISTS ledger_operations_pkey;
ALTER TABLE richingness.ledger_operations ADD  CONSTRAINT ledger_operations_pkey PRIMARY KEY (user_id, id);
ALTER TABLE richingness.saving_goals      DROP CONSTRAINT IF EXISTS saving_goals_pkey;
ALTER TABLE richingness.saving_goals      ADD  CONSTRAINT saving_goals_pkey PRIMARY KEY (user_id, id);
ALTER TABLE richingness.devices           DROP CONSTRAINT IF EXISTS devices_pkey;
ALTER TABLE richingness.devices           ADD  CONSTRAINT devices_pkey PRIMARY KEY (user_id, device_id);

-- Free-text note the user typed on a spend ("Fresh Mart"). Kept short client-side (≤120 chars).
ALTER TABLE richingness.ledger_operations ADD COLUMN IF NOT EXISTS note TEXT;
-- Devices can be soft-deleted like everything else.
ALTER TABLE richingness.devices ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- ── 5. New synced tables ─────────────────────────────────────────────────────
-- Money columns are TEXT holding integer paise (bigint on the client), like the core tables.

CREATE TABLE IF NOT EXISTS richingness.income_sources (
    id                  TEXT NOT NULL,
    user_id             UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    amount              TEXT NOT NULL,
    frequency           TEXT NOT NULL CHECK (frequency IN ('ONE_TIME', 'MONTHLY', 'BI_WEEKLY', 'WEEKLY')),
    day_of_month        INTEGER CHECK (day_of_month BETWEEN 1 AND 31),
    target_account_id   TEXT,
    allocation_mode     TEXT NOT NULL CHECK (allocation_mode IN ('SPREAD', 'DIRECT_CATEGORY')),
    target_category_id  TEXT,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    last_processed_date TIMESTAMPTZ,
    hlc_timestamp       TEXT NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at          TIMESTAMPTZ,
    PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS richingness.scheduled_spends (
    id              TEXT NOT NULL,
    user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    amount          TEXT NOT NULL,
    frequency       TEXT NOT NULL CHECK (frequency IN ('MONTHLY', 'QUARTERLY', 'YEARLY', 'ONE_TIME')),
    due_day         INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
    account_id      TEXT,
    category_id     TEXT,
    status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAID', 'PAID_EARLY')),
    kind            TEXT CHECK (kind IN ('BILL', 'EMI', 'SUBSCRIPTION')),
    start_date      TIMESTAMPTZ,
    last_paid_date  TIMESTAMPTZ,
    next_due_date   TEXT, -- legacy display string from v1 clients
    hlc_timestamp   TEXT NOT NULL,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at      TIMESTAMPTZ,
    PRIMARY KEY (user_id, id)
);

-- One row per borrow / repayment / one-off move between categories. The money itself is the
-- pair of ADJUSTMENT rows in ledger_operations whose ids end with this row's id.
CREATE TABLE IF NOT EXISTS richingness.category_borrows (
    id                TEXT NOT NULL,
    user_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    from_category_id  TEXT NOT NULL,
    to_category_id    TEXT NOT NULL,
    amount            TEXT NOT NULL,
    kind              TEXT NOT NULL CHECK (kind IN ('borrow', 'repayment', 'move')),
    mode              TEXT CHECK (mode IN ('auto', 'flexible', 'manual')),
    source            TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    hlc_timestamp     TEXT NOT NULL,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at        TIMESTAMPTZ,
    PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS richingness.borrow_repayments (
    id                    TEXT NOT NULL,
    user_id               UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    lender_category_id    TEXT NOT NULL,
    borrower_category_id  TEXT NOT NULL,
    amount                TEXT NOT NULL,
    trigger               TEXT NOT NULL CHECK (trigger IN ('manual', 'auto', 'flexible')),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    hlc_timestamp         TEXT NOT NULL,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at            TIMESTAMPTZ,
    PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS richingness.recovery_events (
    id                  TEXT NOT NULL,
    user_id             UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    category_id         TEXT NOT NULL,
    deficit             TEXT NOT NULL,
    resolution          TEXT NOT NULL CHECK (resolution IN ('borrow', 'move')),
    source_category_id  TEXT NOT NULL,
    amount              TEXT NOT NULL,
    mode                TEXT CHECK (mode IN ('auto', 'flexible', 'manual')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    hlc_timestamp       TEXT NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at          TIMESTAMPTZ,
    PRIMARY KEY (user_id, id)
);

-- Small synced key/value settings: alert prefs, money parked per account, chosen template…
CREATE TABLE IF NOT EXISTS richingness.user_settings (
    id             TEXT NOT NULL,
    user_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    value          JSONB,
    hlc_timestamp  TEXT NOT NULL,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at     TIMESTAMPTZ,
    PRIMARY KEY (user_id, id),
    CHECK (pg_column_size(value) < 65536)
);

-- Content-free health report per device, for Admin → Support. Never holds financial data.
CREATE TABLE IF NOT EXISTS richingness.client_diagnostics (
    user_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    device_id      TEXT NOT NULL,
    platform       TEXT NOT NULL,
    app_version    TEXT NOT NULL,
    sync_status    TEXT NOT NULL,
    last_error     TEXT CHECK (char_length(last_error) <= 500),
    pending_count  INTEGER NOT NULL DEFAULT 0,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, device_id)
);

-- ── Indexes: every sync table is read by (user_id, updated_at > cursor) ───────
CREATE INDEX IF NOT EXISTS accounts_user_updated_idx            ON richingness.accounts (user_id, updated_at);
CREATE INDEX IF NOT EXISTS budget_categories_user_updated_idx   ON richingness.budget_categories (user_id, updated_at);
CREATE INDEX IF NOT EXISTS ledger_operations_user_updated_idx   ON richingness.ledger_operations (user_id, updated_at);
CREATE INDEX IF NOT EXISTS saving_goals_user_updated_idx        ON richingness.saving_goals (user_id, updated_at);
CREATE INDEX IF NOT EXISTS devices_user_updated_idx             ON richingness.devices (user_id, updated_at);
CREATE INDEX IF NOT EXISTS income_sources_user_updated_idx      ON richingness.income_sources (user_id, updated_at);
CREATE INDEX IF NOT EXISTS scheduled_spends_user_updated_idx    ON richingness.scheduled_spends (user_id, updated_at);
CREATE INDEX IF NOT EXISTS category_borrows_user_updated_idx    ON richingness.category_borrows (user_id, updated_at);
CREATE INDEX IF NOT EXISTS borrow_repayments_user_updated_idx   ON richingness.borrow_repayments (user_id, updated_at);
CREATE INDEX IF NOT EXISTS recovery_events_user_updated_idx     ON richingness.recovery_events (user_id, updated_at);
CREATE INDEX IF NOT EXISTS user_settings_user_updated_idx       ON richingness.user_settings (user_id, updated_at);
CREATE INDEX IF NOT EXISTS client_diagnostics_status_idx        ON richingness.client_diagnostics (sync_status, updated_at);

-- ── 3. Server clock for the pull cursor ──────────────────────────────────────
CREATE OR REPLACE FUNCTION richingness.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts', 'budget_categories', 'ledger_operations', 'saving_goals', 'devices', 'user_preferences',
    'income_sources', 'scheduled_spends', 'category_borrows', 'borrow_repayments', 'recovery_events',
    'user_settings', 'client_diagnostics'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON richingness.%I', t || '_touch_updated_at', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON richingness.%I FOR EACH ROW EXECUTE FUNCTION richingness.touch_updated_at()', t || '_touch_updated_at', t);
  END LOOP;
END $$;

-- ── 4. Append-only ledger ────────────────────────────────────────────────────
-- Corrections are compensating entries (op-rev-*). A row's money facts never change once
-- written; re-uploads of the same row are allowed (idempotent sync). Rows only disappear
-- when their owner's account is deleted (cascade from auth.users).
CREATE OR REPLACE FUNCTION richingness.ledger_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM auth.users WHERE id = OLD.user_id) THEN
      RAISE EXCEPTION 'ledger_operations is append-only: write a compensating entry instead of deleting %', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.account_id IS DISTINCT FROM OLD.account_id
     OR NEW.to_account_id IS DISTINCT FROM OLD.to_account_id
     OR NEW.reference_id IS DISTINCT FROM OLD.reference_id
     OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
     OR NEW.date IS DISTINCT FROM OLD.date THEN
    RAISE EXCEPTION 'ledger_operations is append-only: % cannot be edited, add a reversing entry', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ledger_append_only ON richingness.ledger_operations;
CREATE TRIGGER ledger_append_only
  BEFORE UPDATE OR DELETE ON richingness.ledger_operations
  FOR EACH ROW EXECUTE FUNCTION richingness.ledger_append_only();

-- ── Owner-only RLS for the new tables ────────────────────────────────────────
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'income_sources', 'scheduled_spends', 'category_borrows', 'borrow_repayments', 'recovery_events',
    'user_settings', 'client_diagnostics'
  ] LOOP
    EXECUTE format('ALTER TABLE richingness.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Owner manages own rows" ON richingness.%I', t);
    EXECUTE format('CREATE POLICY "Owner manages own rows" ON richingness.%I FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)', t);
  END LOOP;
END $$;

-- ── 6. Grants (PostgREST needs them; RLS still decides which rows) ───────────
GRANT USAGE ON SCHEMA richingness TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA richingness TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA richingness TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA richingness TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA richingness GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA richingness GRANT ALL ON TABLES TO service_role;
