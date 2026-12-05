# Roadmap

## Shipped (December 2026)

- Web app = mobile experience: three tabs (History · Home · Settings), Money setup list, deep links (`?tab=`).
- Onboarding: Welcome (landing content) → Path → Sign in (email OTP / Google) → Verify → 4-step spotlight tour → Setup 4 · Alerts.
- Spend from categories, add income, transfers, budget templates (5, server-managed), goals, reports.
- Smart Recovery with repayable borrows (automatic / flexible / manual) or one-off moves; Borrowed & repayments screen.
- Bills, EMIs, subscriptions with due dates and Pay early; income rules with automatic paycheck split.
- History with filters, search, month comparison and append-only reversals.
- Home alert strip (overspent, 90% used, bill due, repayment due).
- Cloud sync for every record type, guest → cloud upgrade, sync status with retry.
- Admin console: overview metrics, users, templates & defaults, announcements & flags, audit log, support.
- PWA (installable, offline shell), privacy policy, terms, self-service export and account deletion, anonymous analytics, optional error monitoring.

## Next

- **Cleared vs pending** on accounts: a `cleared` flag on ledger rows plus a reconcile flow (wireframe *Accounts*).
- **Dedicated Envelope (category detail) screen**: left / spent of limit / days to go, Spend · Move · Edit limit · Borrow, recent entries (today these live on the category card and its sheets).
- **QuickSpend keypad** and **Assign** presets ("Cover overspending first") as in the wireframes.
- Convert `components/categoryShares.ts` / `ExpandableCategoriesTree.tsx` display math from rupee numbers to bigint paise end to end.
- Split `page.tsx`, `ProfileSection.tsx`, `AccountCategoriesScreen.tsx` further into screen components (started with `components/screens/*`).
- Realtime pull (Supabase Realtime) instead of the 15-second poll.
- E2E tests (Playwright) for onboarding, spend, recovery and the two-browser sync check.
- Merge same-named categories created on two devices before sign-in.

## Out of scope for this release (logged, not built)

- Native Expo app parity (`apps/mobile` is a stub).
- Tauri desktop builds (`apps/desktop`; would need a static export build or to load the hosted app).
- SMS / UPI transaction parsing.
- CSV import.
- Investments engine (`modules/investments`).
- AI insights (`modules/ai`).
- Push notifications (`modules/notifications`); in-app alerts exist.
