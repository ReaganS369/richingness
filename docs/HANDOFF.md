# Handoff — things only you can do

Everything below is built and works locally in guest/offline mode. These steps connect it to your real Supabase project.

## 1. Apply the database migrations (required for cloud sync and admin)

The app talks to the Supabase project in `apps/web/.env.local`. Its `richingness` schema currently answers **406** (not exposed / not migrated), so the app runs in device-only mode and backs off for 6 hours after each failed probe (Settings → Sync → *Retry* clears the back-off).

1. Supabase Dashboard → **SQL Editor**, run these files in order (or `supabase db push` with the CLI linked to the project):
   1. `supabase/migrations/20260813000000_init_richingness.sql` — only if it was never applied
   2. `supabase/migrations/20261205000100_sync_all_data.sql` — new synced tables, per-user keys, append-only ledger, grants
   3. `supabase/migrations/20261205000200_admin_console.sql` — profiles, roles, admin RPCs, config, announcements, flags, analytics
   4. `supabase/migrations/20261206000100_audit_fixes.sql` — audit fixes: immutable ledger, stale-write guard, audited admin reads only, `track_event` / `log_user_event` RPCs, suspension bans sign-in
2. Dashboard → **Project Settings → API → Exposed schemas**: add `richingness` and save.
3. Reload the app, sign in, and check Settings → the sync card says **Synced**.

## 2. Sync check across two browsers

1. In browser A, use the app as a guest (add an account, a bill, a borrow), then sign in with email (OTP code) or Google.
2. The guest data moves to your account and uploads (full snapshot) on the first sync.
3. Sign in with the same account in browser B (or a private window): the same accounts, bills, borrows and history appear after the first sync (≤15 s).

## 3. Make yourself the first admin

Roles live in `richingness.profiles`. Nobody is an admin until you promote someone by hand once (after migrations are applied and you have signed in at least once):

```sql
update richingness.profiles
   set role = 'admin'
 where user_id = (select id from auth.users where email = 'YOUR-EMAIL');
```

Then sign out and back in on the web app (this refreshes the `rch-at` cookie the `/admin` middleware reads) and open `/admin`. Further admins/support agents can be promoted from **Admin → Users**.

## 4. Deploy as a Node app (not a static export)

`next.config.ts` no longer uses `output: 'export'`: the `/admin` gate is Next.js middleware, which needs a server runtime (Vercel, Netlify, Render, a Node host, …). Set these environment variables on the host:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — required for sync and admin
- `NEXT_PUBLIC_SENTRY_DSN` — optional, enables error reports
- `NEXT_PUBLIC_ANALYTICS_ENABLED=0` — optional, turns off anonymous product events
- `SUPABASE_SERVICE_ROLE_KEY` — **not needed by anything today**. All admin writes are audited database functions called with the admin's own token. Keep it out of the web host unless a future server route needs it, and never prefix it with `NEXT_PUBLIC_`.

The Tauri desktop shell (`apps/desktop`, out of scope) still points at `../web/out`; it would need `output: 'export'` in a separate build or to load the hosted URL.

## 5. Supabase Auth settings

- **Email OTP:** Authentication → Email Templates → *Magic Link*: include `{{ .Token }}` so the email shows the 6-digit code the Verify screen asks for.
- **Redirect URLs:** add `https://YOUR-DOMAIN/auth/callback` and `https://YOUR-DOMAIN/auth/update-password` (and the localhost:3002 equivalents for development).
- **Google sign-in:** enable the Google provider with your OAuth client id/secret.


## 6. Account deletion depends on your project's grants

`delete_my_account` and `admin_delete_user` run `DELETE FROM auth.users` as the `postgres` role. Supabase has tightened access to the `auth` schema over time; if your project refuses it, both functions return a clear error and you delete the user from **Authentication → Users** in the dashboard instead. Test once on staging. The same applies to suspension, which sets `auth.users.banned_until` and removes sessions — if that is refused the suspension still applies inside Richingness and the audit row notes it.
