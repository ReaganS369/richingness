# Decisions log

Choices made while finishing the app autonomously (Dec 2026). Each entry: what, why, how to revisit.

## Phase 0 — Stabilise

- **D-001 · Uncommitted auth work was kept and committed as-is.** It built cleanly and was coherent (real Supabase session restore in `initAuth`, PKCE code exchange on `/auth/callback`, forgot-password + "check your email" states). Commit `feat(auth): …`.
- **D-002 · Unit tests were never wired into `pnpm test`.** Test files existed in `modules/{budget,finance,goals,reports}` and `packages/sync` but no package had a `test` script, so Turbo ran nothing. Added `"test": "vitest run"` and excluded `*.test.ts` from each package's `tsc` build.
- **D-003 · Design sources live in `docs/design/`.** The wireframe zip is extracted to `docs/design/mobile-wireframes/` (open with any static server). The old `extracted_assets/` onboarding screenshots moved to `docs/design/onboarding-reference/`. The zip itself and `apps/mobile/.expo/` are git-ignored.
