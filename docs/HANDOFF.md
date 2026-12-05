# Handoff — things only you can do

Everything below is built and works locally in guest/offline mode. These steps connect it to your real Supabase project.

## 1. Apply the database migrations (required for cloud sync and admin)

The app talks to the Supabase project in `apps/web/.env.local`. Its `richingness` schema currently answers **406** (not exposed / not migrated), so the app runs in device-only mode and backs off for 6 hours after each failed probe (Settings → Sync → *Retry* clears the back-off).

1. Supabase Dashboard → **SQL Editor**, run these files in order (or `supabase db push` with the CLI linked to the project):
   1. `supabase/migrations/20260813000000_init_richingness.sql` — only if it was never applied
   2. `supabase/migrations/20261205000100_sync_all_data.sql` — new synced tables, per-user keys, append-only ledger, grants
   3. `supabase/migrations/20261205000200_admin_console.sql` — profiles, roles, admin RPCs, config, announcements, flags, analytics
2. Dashboard → **Project Settings → API → Exposed schemas**: add `richingness` and save.
3. Reload the app, sign in, and check Settings → the sync card says **Synced**.

## 2. Sync check across two browsers

1. In browser A, use the app as a guest (add an account, a bill, a borrow), then sign in with email (OTP code) or Google.
2. The guest data moves to your account and uploads (full snapshot) on the first sync.
3. Sign in with the same account in browser B (or a private window): the same accounts, bills, borrows and history appear after the first sync (≤15 s).

