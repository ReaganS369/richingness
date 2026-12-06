# Cloud setup checklist (do this next session)

Until these steps are done, the app works only on each device (guest/offline mode). Cloud sync and Google sign-in need them. Admin moves to the **NNGTW admin** later, but run all 4 migrations anyway: sync and the security fixes depend on them.

Supabase project: `kptxpggwlchuiigiqlyt`
SQL Editor: https://supabase.com/dashboard/project/kptxpggwlchuiigiqlyt/sql/new

## Option A: let Claude do it (easiest)
Tell Claude: **"run the Supabase migrations from docs/CLOUD_SETUP.md"**. Be at your computer, because you'll need to:
1. Click to log in when the Supabase login page opens in your browser.
2. Type your **database password** in the terminal. You set it when you created the project; reset it under Project Settings → Database if you've forgotten it.

Claude then downloads the official Supabase CLI (npm `supabase`, about 30–40 MB, run with `npx`, nothing installed globally), links the project, checks what already exists, applies the migrations in order, and tests the connection.

## Option B: do it yourself in the SQL Editor
1. **Check what exists.** Run this in the SQL Editor:
   ```sql
   select table_name from information_schema.tables where table_schema = 'richingness' order by 1;
   ```
   If it returns no rows, start at file 1. If it lists `accounts`, `ledger_operations` and so on, skip file 1.
2. **Run each file in its own new query, in this order.** Wait for "Success" before starting the next one. If a file errors, stop and send the error to Claude. A failed file leaves no half-made changes.
   1. `supabase/migrations/20260813000000_init_richingness.sql` (only if step 1 returned no rows)
   2. `supabase/migrations/20261205000100_sync_all_data.sql`
   3. `supabase/migrations/20261205000200_admin_console.sql`
   4. `supabase/migrations/20261206000100_audit_fixes.sql`

## After the migrations (both options)
- [ ] **Exposed schemas:** Project Settings → Data API (or API) → Exposed schemas → add `richingness` → Save.
- [ ] **Google sign-in:**
  1. Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID (Web application).
  2. Under authorized redirect URIs, add the callback URL that Supabase shows on its Google provider page (`https://kptxpggwlchuiigiqlyt.supabase.co/auth/v1/callback`).
  3. Supabase → Authentication → Providers → Google: turn it on and paste the Client ID and Secret.
- [ ] **Redirect URLs:** Supabase → Authentication → URL Configuration:
  - Site URL: your domain, or `http://localhost:3002` for now.
  - Redirect URLs: add `http://localhost:3002/auth/callback` and `http://localhost:3002/auth/update-password`, plus the same two paths on your live domain.
- [ ] **Email code sign-in:** Authentication → Email Templates → Magic Link: add `{{ .Token }}` so the email shows the 6-digit code.
- [ ] **Storage buckets:** not needed. The app doesn't use Supabase Storage.
- [ ] **Admin:** skip for now (it's moving to NNGTW admin). When it's time, see `docs/HANDOFF.md` §3.

## Then test
Tell Claude: **"cloud setup is done, test sync and Google sign-in"**. Claude will check that the tables respond, then test sign-in and sync across two browsers.

More detail, including deployment and the account-deletion note: `docs/HANDOFF.md`.
