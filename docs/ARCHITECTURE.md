# Architecture

Richingness is a **local-first** envelope-budgeting app. The browser (or installed PWA) is the source of truth for the person using it; Supabase is an optional replica used for backup, multi-device sync and the admin console.

```
┌──────────────────────────── apps/web (Next.js 15, App Router, server mode) ────────────────────────────┐
│  app/page.tsx  ── single-page shell, tabs: History · Home · Settings (+ accounts, goals, reports,      │
│                   recurring, borrowed, budget) driven by ?tab=                                         │
│  components/screens/*  ── Recurring, Borrowed, History            components/admin/* + app/admin/*    │
│  app/store.ts  ── Zustand store: actions call modules/*, persist via the repository + sync outbox      │
│  app/appConfig.ts ── server config (templates, default tree, announcements, flags) with offline cache  │
│  app/telemetry.ts ── anonymous product events + optional Sentry-compatible error reports               │
│  middleware.ts ── server-side /admin gate (staff_role() RPC with the user's own token)                 │
└───────────────┬───────────────────────────────────────────────┬──────────────────────────────────────┘
                │ IRepository (packages/database)               │ ISyncAdapter
     ┌──────────▼───────────┐                        ┌──────────▼──────────────────────────┐
     │ packages/storage-web │  IndexedDB via Dexie   │ packages/sync                        │
     │ core tables + generic│◄──────────────────────►│ SyncEngine: pull → merge → push      │
     │ synced collections,  │   outbox + metadata    │ HLC clocks, LWW + delete-wins merge  │
     │ guest re-key         │                        │ BackgroundSyncWorker (15 s)          │
     └──────────────────────┘                        │ SupabaseSyncAdapter (PostgREST)      │
                                                     └──────────┬──────────────────────────┘
                                                                │ HTTPS, user's JWT, RLS
                                                     ┌──────────▼──────────────────────────┐
                                                     │ Supabase Postgres · schema           │
                                                     │ `richingness` (see DATABASE.md)      │
                                                     └─────────────────────────────────────┘
```

## Layers

| Layer | Where | Responsibility |
|---|---|---|
| Domain engines | `modules/budget`, `modules/finance`, `modules/goals`, `modules/reports` | Pure, unit-tested logic: category tree and allocation, rollover, Smart Recovery suggestions, **borrowing/repayment ledger** (`borrow.ts`), **bill schedules** (`schedule.ts`), ledger balances, transfers, **append-only reversals** (`reversal.ts`), net worth, goal progress, spending summaries. No I/O. |
| Contracts | `packages/database` | Domain types, `IRepository` / `IScopedRepository`, the list of generic synced tables. |
| Local storage | `packages/storage-web` | Dexie/IndexedDB implementation. Core tables keyed by `id`, generic tables keyed by `<userKey>::<id>`. Change notifications are coalesced and delivered outside transactions. `rekeyUser()` moves guest rows to an account. |
| Sync | `packages/sync` | Outbox + HLC + conflict resolution + Supabase adapter. Pull cursor = max server `updated_at` seen. Push = upserts on `(user_id, id)`, soft deletes as updates, parents before children. |
| Identity | `packages/identity` | `AuthService` over Supabase Auth (email OTP, password, Google, reset). |
| Shared | `packages/shared` | Money helpers: `formatINR` (bigint paise → `₹1,23,456`), `paiseToInput`, rupee parsing. |
| App | `apps/web` | UI, the Zustand store, admin console, PWA. |

Placeholders not used yet: `modules/ai`, `modules/investments`, `modules/notifications`, `packages/ui`, `packages/permissions`, `packages/core`, `apps/mobile` (Expo stub), `apps/desktop` (Tauri config).

## Data flow of a write

1. A screen calls a store action (e.g. `borrowFromCategory`).
2. The action builds records with domain helpers (ids like `op-borrow-credit-<key>`), stamps them with the engine's next HLC, saves them to IndexedDB (inside a Dexie transaction for multi-row writes) and enqueues the same payload in the outbox.
3. The repository notifies listeners on the next macrotask; the store re-reads and React re-renders.
4. If signed in and the cloud schema is reachable, the background worker pulls remote changes (merging per record) and pushes the outbox. Status (`offline · syncing · synced · failed · conflict`) and pending count feed the sync pill/card.

## Rules that hold everywhere

- **Money is `bigint` paise** in storage, sync payloads (as TEXT on the server) and new code. Format only at display time (`formatINR`). Known exception: legacy Home math in `components/categoryShares.ts` uses rupee numbers for display arithmetic (see ROADMAP).
- **The ledger is append-only.** Fixes are compensating entries (`op-rev-<id>`, opposite sign). The database trigger `ledger_append_only` enforces it server-side too.
- **Business logic lives in `modules/*` / `packages/*`.** The UI calls into it.
- **Guest mode works with no Supabase env at all.** Signing in upgrades guest data (re-key + full snapshot) without loss.
- **No service-role key in the browser.** Admin privilege is enforced in Postgres (RLS + audited SECURITY DEFINER functions) and in `middleware.ts`.

## Guest → cloud upgrade

`initAuth` → `enterSignedIn()` → `upgradeGuestData(email)`:
1. legacy localStorage data is migrated into IndexedDB;
2. `WebRepository.rekeyUser('richingness_guest_user', email)` moves every row and drops the guest outbox;
3. `needsFullSnapshot` is set; on the first valid schema check the engine queues every row (soft-deleted ones as deletes);
4. the first pass pulls what the account already has and merges by id, then pushes. Works for brand-new accounts and accounts already used elsewhere.

## Admin console

`/admin/*` (Overview, Users, Templates & defaults, Announcements & flags, Audit log, Support). The middleware asks Postgres for the caller's role using their own JWT (cookie `rch-at`, mirrored from the Supabase session). Every page reads through RLS or RPCs; every write is an audited function. See DATABASE.md → *Admin*.

## PWA

`app/manifest.ts`, icons in `public/icons`, `public/sw.js` (network-first navigations with cached shell fallback, cache-first hashed assets, never caches `/admin`, `/api`, `/auth` or Supabase). Registered only in production builds.
