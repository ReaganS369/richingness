# Richingness — "Finish the App" Prompt

> Paste everything below the line into a fresh Claude Code session opened at the repo root
> (`E:\ReaganS369\Projects\Apps-Sites\Richingness`). Written on 2026-12-05 from a review of the codebase at commit `f4e6fac`, plus the uncommitted changes in the working tree at that time.

---

## ⚙️ RUN MODE: AUTONOMOUS, DON'T STOP UNTIL DONE
- **Work through every phase (0 → 4) in one run, without stopping to ask questions.** When a decision comes up, choose the sensible default, write it down in `docs/DECISIONS.md`, and carry on.
- Don't end your turn after one phase, and don't ask "should I continue?". Keep going until the Definition of Done is met or you are truly blocked.
- **Being truly blocked** means you need something only the user can provide, such as Supabase credentials or applying a migration to the remote project. When that happens, don't stop. Write the item into `docs/HANDOFF.md` with the exact steps for the user, build everything else around it (guest/offline mode must still work), and move on.
- Use the task list to track phases. Commit after each phase.
- **When everything is finished:** start the `richingness-web` preview, click through the main flows plus `/admin`, take screenshots at 375px and desktop width, and end with a short report covering what's done, what you verified, what's in `HANDOFF.md`, and the URL to open.

---

You are finishing **Richingness**, a local-first personal finance app built around envelope budgeting ("Give Every Rupee a Purpose"). The target for today is a version we can ship: the **web app** (which is also the mobile experience, since it's responsive), **cloud sync**, and a new **admin console**. Work through the phases below in order. Commit at the end of each phase using conventional commits (`feat(web): …`, `fix(sync): …`), and keep `pnpm build` and `pnpm test` passing.

## 1. What exists today (verified, don't re-discover)

**Monorepo:** Turborepo + pnpm 9. `apps/web` (Next.js 15 App Router, React 18, Zustand, Tailwind v4, Dexie/IndexedDB, Supabase JS), `apps/mobile` (Expo 52 **stub only**: one 40-line screen), `apps/desktop` (Tauri config only). `packages/*` holds infrastructure, and `modules/*` holds pure domain engines.

**Web app is nearly all in a few big files:**
- `apps/web/app/page.tsx` (~2000 lines): a single-page shell with tab state `TabId = dashboard | accounts | budget | transactions | goals | reports | settings`, switched with `activeTab === …` blocks. Bottom nav on mobile.
- `apps/web/app/store.ts` (~1400 lines): the Zustand store. Supabase client, guest session (`richingness_guest_user`), `SyncEngine` + `BackgroundSyncWorker` (15s), plus all actions: accounts, transactions, categories, allocations, recovery, borrow, goals, income sources, scheduled spends, export/import, and resets.
- `components/ProfileSection.tsx` (~3900 lines), `AccountCategoriesScreen.tsx` (~2000), `OnboardingFlow.tsx` (~1700, the 4-step spotlight tour), `ExpandableCategoriesTree.tsx` (~1250), `AuthScreen.tsx`, `auth/callback`, `auth/update-password`.
- Money is held as integer paise in `bigint`. IDs are client UUID v7.

**Working engines (unit-tested):** `modules/budget` (allocation, tree, rollover, recovery), `modules/finance` (ledger, cashflow, networth, currency), `modules/goals`, `modules/reports`. `packages/sync` (HLC, outbox, conflict, engine, worker, `supabaseAdapter.ts`), `packages/storage-web` (IndexedDB repo), `packages/identity` (Supabase `AuthService`).

**Empty placeholders:** `modules/ai`, `modules/investments`, `modules/notifications` (each is just `VERSION = '0.0.0'`), `packages/ui`, `packages/permissions`, `packages/core`.

**Supabase:** one migration, `supabase/migrations/20260813000000_init_richingness.sql`. It creates schema `richingness` with `accounts`, `budget_categories`, `ledger_operations`, `saving_goals`, `devices`, `user_preferences`, `audit_logs`, and each table has an RLS policy that lets only its owner (`auth.uid() = user_id`) read or write it. The schema must be listed under "Exposed schemas" in the Supabase API settings.

**Known gaps found in review:**
1. **Income sources and scheduled spends (recurring/EMIs) live only in `localStorage`.** They never sync and have no Supabase tables. The same goes for `richingness_unallocated_by_account_v1`, borrow/repayment records and recovery events. Check whether each one reaches the outbox.
2. **There's no admin anywhere.** No roles, no `profiles` table, no admin routes.
3. **The mobile wireframes are not built as a native app.** The final low-fi mobile design is in `Richingness — Mobile CLAUDE-project.zip` (24 screens, listed below). Extract it to `docs/design/mobile-wireframes/` and use it as the UX source of truth.
4. **The brand changed.** Commit `f4e6fac` brought in a new brand. The wireframe export's type system is **Parkinsans · Red Hat Text · Prompt**, which differs from `docs/richingness_brand_and_product_blueprint.md` (Outfit/Inter/JetBrains Mono). Treat the latest code and the zip as correct, and update the docs to match.
5. **Uncommitted work is in progress** in `auth/callback/page.tsx`, `store.ts`, `OnboardingFlow.tsx` and `ProfileSection.tsx`. Read `git diff` first. Finish it or commit it before you start anything else, and don't throw it away.
6. The docs (`ARCHITECTURE.md`, `ROADMAP.md`) describe PGlite/ElectricSQL/PowerSync/Drizzle, but none of that is used. What actually runs is IndexedDB, the custom HLC outbox and Supabase.

**Wireframe screens (zip):** Home (`Main`), History, Settings, QuickSpend (spend from a category, the main spend path), Spend, Deposit (add income), Assign (plan your income), Transfer, Recovery, Envelope (category detail), Goals, Accounts, Recurring (bills), Borrowed (borrowing and repayments), Categories, Welcome, Path, SignIn, Verify (OTP code), Setup 1–4 (first account → categories → income → alerts), and a TabBar with three tabs: **History · Home · Settings**.

## 2. Ground rules

- **Read before you change anything.** Run `git status` and `git diff`, and read `store.ts` in full before editing it.
- **Money stays as `bigint` paise end to end.** No floats. Format only at display time.
- **The ledger is append-only.** To correct an entry, write a compensating entry. Never edit or delete a ledger row.
- **Business logic goes in `modules/*` or `packages/*`**, and the UI calls into it. Whenever you touch a giant file, pull pieces out of it, but don't do a big-bang rewrite.
- **Guest mode must keep working offline with no Supabase env.** Signing in must upgrade the guest's data to the cloud without losing anything.
- **Verify in the browser:** `.claude/launch.json` → `richingness-web` on port 3002. Check both a mobile viewport (375×812) and desktop. Check the console for errors and test each flow by actually clicking through it.
- **Never put the Supabase service-role key in client code.** Admin privilege is enforced in the database (RLS / security-definer RPCs) and in server-only route handlers.

## 3. Phases

### Phase 0: Stabilise (do first)
- Review and finish or commit the uncommitted changes.
- Get `pnpm install && pnpm build && pnpm test` green across the monorepo, then fix type errors and lint.
- Add `.env.example` files for web, covering `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and the server-only `SUPABASE_SERVICE_ROLE_KEY`. Make sure `.gitignore` excludes `.env.local`, `apps/mobile/.expo/`, `extracted_assets/` and the zip, or move those somewhere deliberate.

### Phase 1: Finish the core user flows against the wireframes
For each wireframe screen, compare it with the current web implementation and close the gaps. In particular:
- **Navigation:** three tabs, History · Home · Settings, plus the Accounts, Goals, Recurring, Borrowed, Categories and Reports screens reachable from Home or Settings, as the wireframes show. Keep deep links (`?tab=`) working.
- **Onboarding:** Welcome → Path (guest or sign in) → SignIn → Verify (email OTP) → Setup 1–4. Setup 4 (alerts) is new. Keep the existing spotlight tour working.
- **Spend paths:** QuickSpend from a category as the primary path, Spend, Deposit, Assign/plan income (templates), Transfer.
- **Recovery and Borrowed:** Smart Recovery when a category is short. Borrowing between categories is either repayable (auto, flexible or manual repayment) or non-repayable, and it gets a full repayment screen with history.
- **Recurring:** bills, EMIs and subscriptions with due dates and Pay Early. Paychecks get auto-allocation rules.
- **Goals, History (filters/search), Envelope detail, Accounts** (cleared vs pending).
- Every screen needs empty, loading and error states. Modals must stay usable with the mobile keyboard open.

### Phase 2: Make every piece of data sync
- Add a new migration with tables for `income_sources`, `scheduled_spends`, `category_borrows` (and repayments), `recovery_events`, `budget_allocations`/periods (if allocations aren't already covered by categories), and `profiles` (see Phase 3). Every table gets the same sync columns (`hlc_timestamp`, `updated_at`, `deleted_at`), owner-only RLS, and indexes on `user_id` and `updated_at`.
- Move income sources and scheduled spends off `localStorage` into the IndexedDB repo and the sync outbox. Map them in `supabaseAdapter.ts`.
- Guest → cloud upgrade: on first sign-in, re-key the guest's local rows to the real `user_id` and push them. Handle both cases: an account that is already in use on another device, and a device that has never signed in.
- Show sync status (offline, syncing, synced, failed, conflict) in the UI with a retry button.
- Add sync tests in `packages/sync` for the new tables and for the guest-upgrade path.

### Phase 3: Admin console (new)
Build it as a protected route group inside the web app, `apps/web/app/admin/*`. That's quickest. Split it into its own app later if that becomes necessary.

**Data and security**
- Add a `richingness.profiles` table (`user_id` PK, `display_name`, `role` of `'user' | 'admin' | 'support'`, `status` of `'active' | 'suspended'`, `created_at`, `last_seen_at`). Create a profile row automatically on signup with an `auth.users` insert trigger.
- Add a helper `richingness.is_admin()` (security definer, checks `profiles.role`), plus RLS policies that let admins **read** across users. Admin writes go only through audited RPCs or server route handlers that use the service role and record every action in `audit_logs`, with `actor_id` set to the admin.
- Admins must never be able to edit a user's ledger. They may read aggregates, and they may suspend, restore, delete accounts (on GDPR-style requests), or export a user's data.
- Gate it in middleware: send anyone who isn't an admin from `/admin` back to `/`. Do the check server-side, never with a client flag.

**Screens**
1. **Overview:** total users, DAU/WAU/MAU, new signups per day, guest→signed-in conversion, devices by platform, sync health (failed/conflict counts), and onboarding tour completion/drop-off by step.
2. **Users:** a searchable, paginated table (email, name, role, status, created, last seen, number of devices). The detail view shows the user's profile, devices, sync status, and aggregate counts (accounts, categories, transactions). Actions: suspend/restore, change role, force sign-out, export data, delete account (with a typed confirmation).
3. **Templates and defaults:** manage the built-in allocation templates (50/30/20, Strict Zero-Based, Freelancer, FIRE, 60/20/20) and the default category tree as **server-managed config** (`app_config` table) that clients fetch and cache, falling back to the bundled defaults when offline.
4. **Announcements / feature flags:** in-app banners (title, body, audience, active window) and simple boolean flags, read by the client.
5. **Audit log:** a filterable view of `audit_logs`, covering both admin actions and user security events.
6. **Support:** look a user up by email and see their sync errors and app versions to help with debugging. No access to transaction contents unless the user has granted consent (leave a flag for that, off by default).

Style the admin console with the same design tokens, desktop-first, built from shared table and filter components.

### Phase 4: Launch readiness
- Keep the app at `/`, and make the Welcome screen do the landing page's job: the promise, how it works, local-first privacy, and the sign-up CTA.
- PWA: manifest, icons, an offline service worker, and installable on Android and iOS.
- Privacy policy and terms pages, account deletion that users can do themselves, and data export (it already exists, so check that it covers the new tables).
- Error monitoring hook (Sentry or similar, behind an env flag), plus basic analytics events for the admin overview metrics, so those stats aren't computed from users' personal data.
- Update `docs/*.md` to match reality (stack, schema, brand fonts, admin), then add a `CLAUDE.md` at the repo root with commands, architecture and rules.

### Out of scope today (log in `docs/ROADMAP.md`, don't build)
Native Expo app parity, Tauri desktop builds, SMS/UPI parsing, CSV import, the investments engine, AI insights, push notifications.

## 4. Definition of done
- `pnpm build` and `pnpm test` pass, with no console errors on any screen.
- Every wireframe screen has a working equivalent at 375px and on desktop.
- A guest can onboard, budget, spend, borrow, recover and repay fully offline, then sign in and see the same data on a second browser.
- An admin user can sign in to `/admin`, see the metrics, manage a user, edit a template that a client then picks up, and see every one of those actions in the audit log. A non-admin gets redirected, and RLS blocks them even when they call the API directly.
- Each phase is committed, and the docs are updated.

At the end, report what's done, what you verified and how, and anything left over, with file links.
