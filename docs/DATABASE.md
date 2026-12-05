# Database

Two databases hold the same records: **IndexedDB** on each device (source of truth for that device) and **Supabase Postgres**, schema `richingness` (replica for sync, backup and admin). Migrations live in `supabase/migrations/` and are applied in filename order.

| Migration | What it does |
|---|---|
| `20260813000000_init_richingness.sql` | Core tables: accounts, budget_categories, ledger_operations, saving_goals, devices, user_preferences, audit_logs, owner-only RLS. |
| `20261205000100_sync_all_data.sql` | Per-user keys `(user_id, id)`, cross-row FKs dropped, server `updated_at` trigger, append-only ledger trigger, `ledger_operations.note`, new synced tables, `client_diagnostics`, sync indexes, grants. |
| `20261205000200_admin_console.sql` | `profiles` + signup trigger, role helpers, consent-gated admin reads, suspension policies, audit log changes, audited admin/user functions, `app_config`, `announcements`, `feature_flags`, `analytics_events`, seeds. |

The `richingness` schema must be listed under **Project Settings → API → Exposed schemas**.

## Conventions

- Every synced row has `user_id`, `hlc_timestamp`, `updated_at` (set by the server on every write) and `deleted_at` (soft delete). Primary key `(user_id, id)`.
- Money columns are `TEXT` holding integer paise; clients read them as `bigint`.
- Index `(user_id, updated_at)` on every synced table (pull = `updated_at > cursor`).
- RLS: the owner can do everything with their rows (`auth.uid() = user_id`), suspended owners are read-only (restrictive policies), admins may read financial rows only with the user's consent.

## Synced tables

| Table | Local (IndexedDB) | Notes |
|---|---|---|
| `accounts` | `accounts` | name, type, currency_code |
| `budget_categories` | `categories` | parent_id, budget_amount = share in basis points (percent × 100), priority, rollover_mode |
| `ledger_operations` | `ledger` | **append-only**. type INCOME/EXPENSE/TRANSFER_OUT/TRANSFER_IN/ADJUSTMENT, amount (paise, signed for ADJUSTMENT and reversals), reference_id (category / goal / transfer id), note |
| `saving_goals` | `goals` | target/current/monthly amounts |
| `income_sources` | `incomeSources` | amount, frequency, day_of_month, target_account_id, allocation_mode SPREAD (auto-split paycheck) / DIRECT_CATEGORY, last_processed_date |
| `scheduled_spends` | `scheduledSpends` | bills, EMIs, subscriptions: amount, frequency, due_day, kind, status, last_paid_date |
| `category_borrows` | `categoryBorrows` | one row per borrow / repayment / one-off move; `id` = suffix of its ledger pair; mode auto/flexible/manual |
| `borrow_repayments` | `borrowRepayments` | lender, borrower, amount, trigger manual/auto/flexible |
| `recovery_events` | `recoveryEvents` | Smart Recovery uses: category, deficit, resolution borrow/move, source, amount, mode |
| `user_settings` | `userSettings` | key/value JSON: `alertPrefs`, `unallocatedByAccount`, `budgetTemplate`, `lastFlexibleRepayMonth` |
| `devices` | `devices` | one per browser/device: platform, app_version, last_seen |
| `user_preferences` | `userPreferences` | (reserved) |

Borrowing in the ledger: `op-borrow-debit-<k>` (−amount on the lender) + `op-borrow-credit-<k>` (+amount on the borrower). Repayment = a pair in the opposite direction. One-off moves use `op-move-*` and never create a debt. Debt = net of pairs between two categories (`modules/budget/src/borrow.ts`).

Reversal: `op-rev-<original id>`, same type/account/category, opposite sign (`modules/finance/src/reversal.ts`).

## Operational / admin tables

| Table | Who reads | Who writes |
|---|---|---|
| `profiles` (user_id, display_name, role user/support/admin, status active/suspended, support_access_granted, created_at, last_seen_at) | owner, staff | trigger on signup; functions only |
| `client_diagnostics` (per device: sync_status, last_error, pending_count, app_version) | owner, staff | owner |
| `audit_logs` (+ actor_id, actor_email, target_email) | owner (own events), staff (all) | functions; owners may insert `user.*` events |
| `app_config` (key → JSON): `allocation_templates`, `default_category_tree` | everyone (anon too) | `admin_set_config` |
| `announcements` (title, body, audience, starts_at, ends_at, active) | everyone (live ones), staff (all) | `admin_upsert_announcement`, `admin_delete_announcement` |
| `feature_flags` (key, enabled) | everyone | `admin_set_flag` |
| `analytics_events` (anonymous_id, name, props, platform, is_signed_in) | staff | anyone (insert only) |

## Functions

User: `touch_last_seen()`, `update_my_display_name(text)`, `set_support_access(bool)`, `delete_my_account()`.

Role helpers (used by RLS and the middleware): `staff_role()`, `is_admin()`, `is_staff()`, `is_active_user()`, `has_support_consent(uuid)`.

Admin / support (each checks the role; writes are audited with the acting admin):

| Function | Role | Audit action |
|---|---|---|
| `admin_overview()` | staff | — |
| `admin_list_users(search, limit, offset)` | staff | — |
| `admin_user_detail(user)` | staff | — |
| `admin_support_lookup(email)` | staff | `support.lookup` |
| `admin_set_user_status(user, status, reason)` | admin | `admin.user_suspended` / `admin.user_restored` |
| `admin_set_user_role(user, role)` | admin | `admin.role_changed` |
| `admin_force_sign_out(user)` | admin | `admin.forced_sign_out` |
| `admin_export_user(user)` | admin | `admin.data_exported` |
| `admin_delete_user(user, confirm_email, reason)` | admin | `admin.user_deleted` |
| `admin_user_ledger(user, limit)` (needs consent) | admin | `support.ledger_viewed` |
| `admin_set_config(key, value, description)` | admin | `admin.config_updated` |
| `admin_upsert_announcement(…)` / `admin_delete_announcement(id)` | admin | `admin.announcement_*` |
| `admin_set_flag(key, enabled, description)` | admin | `admin.flag_changed` |

## Local-only data

- `syncOutbox`, `syncMetadata` (HLC clock state, pull cursor, `needsFullSnapshot`, `legacyLocalStorageMigrated`) in IndexedDB.
- localStorage: onboarding/tour progress, theme, anonymous analytics id, device id, cached app config, dismissed announcements/alerts.
