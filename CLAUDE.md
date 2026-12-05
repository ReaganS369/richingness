# Richingness — working notes for Claude

Local-first envelope budgeting ("Give every rupee a purpose"). The shippable product is the **web app** (`apps/web`, also the mobile experience via PWA) + **Supabase sync** + the **admin console** (`/admin`).

## Commands

```bash
pnpm install                 # pnpm 9, Node ≥ 18
pnpm build                   # turbo: packages/modules (tsc) then apps/web (next build)
pnpm test                    # vitest in modules/* and packages/{sync,storage-web}
pnpm lint                    # next lint (web)
pnpm --filter web dev        # dev server (port 3000); the preview config uses 3002:
                             #   .claude/launch.json → "richingness-web"
```

Packages are consumed from their `dist/` builds: after editing anything under `packages/*` or `modules/*`, rebuild it (`pnpm --filter @repo/<name> build` or `pnpm build`) before the web app sees the change.

Env: copy `apps/web/.env.example` → `apps/web/.env.local`. Without Supabase env the app runs fully in guest/offline mode.
To look at the admin UI locally without an admin session, put `RICHINGNESS_ADMIN_PREVIEW=1` in `apps/web/.env.development.local` (honoured by `next dev` only; the database still refuses every admin call).

## Layout

- `apps/web/app/page.tsx` — single-page shell, tab state (`TabId`, deep-linked by `?tab=`). New screens go in `apps/web/components/screens/*`, not into `page.tsx`.
- `apps/web/app/store.ts` — Zustand store: all actions; persists through the repository + sync outbox. Dev builds expose it as `window.__rch`.
- `apps/web/app/admin/*` — admin console; `apps/web/middleware.ts` gates it server-side.
- `apps/web/app/appConfig.ts` (server config with offline fallback), `telemetry.ts` (anonymous events, optional Sentry).
- `modules/*` — pure domain engines with tests (budget: tree, allocation, rollover, recovery, **borrow**, **schedule**; finance: ledger, transfers, **reversal**, net worth; goals; reports).
- `packages/database` (contracts), `packages/storage-web` (Dexie), `packages/sync` (engine, HLC, conflict, Supabase adapter), `packages/identity` (auth), `packages/shared` (`formatINR`, paise helpers).
- `supabase/migrations/*` — schema `richingness`. See `docs/DATABASE.md`.
- `docs/design/mobile-wireframes/` — UX source of truth (24 screens).

## Rules

1. **Money is `bigint` paise.** Never floats in storage, sync or new logic. Format only for display with `formatINR` / `paiseToInput`. Rupee input → `rupeesToPaise`.
2. **The ledger is append-only.** Never edit or delete a ledger row; write a compensating entry (`createReversal`, `op-rev-<id>`). The DB trigger enforces this too.
3. **Business logic lives in `modules/*` or `packages/*`** with unit tests; the UI calls it. When touching a giant file (`page.tsx`, `ProfileSection.tsx`, `AccountCategoriesScreen.tsx`, `OnboardingFlow.tsx`), extract pieces — no big-bang rewrites.
4. **Every persisted change goes through the outbox.** Core tables: save via the scoped repo then `activeSyncEngine.enqueueOperation(...)`. Generic tables (income sources, bills, borrows, repayments, recovery events, settings): use `persistGeneric()` in the store. New synced fields need a column in a new migration **and** an entry in `GENERIC_COLUMNS` (adapter) or the core mapper.
5. **Never run repository reads inside a Dexie transaction you don't own.** Listeners are already deferred; keep it that way.
6. **Guest mode must work offline with no Supabase env.** Sign-in upgrades guest data (re-key + full snapshot).
7. **No service-role key in client code.** Admin privileges = RLS + audited SECURITY DEFINER functions + `middleware.ts`. Admins never write user ledgers. Financial rows are readable by admins only with the user's support-access consent.
8. **Analytics carry no personal or financial data** — event name + tiny props only, via `track()`.
9. Mobile first: check 375×812 and desktop; every screen needs empty, loading and error states; sheets use `components/ui/Sheet.tsx` (keyboard-safe). Toasts use `components/ui/Toast.tsx` (portal).
10. Conventional commits (`feat(web): …`, `fix(sync): …`). Keep `pnpm build` and `pnpm test` green.

## Where to look

- Decisions made while finishing the app: `docs/DECISIONS.md`
- Things only the owner can do (apply migrations, expose schema, first admin, deploy): `docs/HANDOFF.md`
- Architecture / schema / design tokens / roadmap: `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/DESIGN_SYSTEM.md`, `docs/ROADMAP.md`
