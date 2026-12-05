# ADR 0004: Sync Strategy

## Status
Superseded (December 2026) — see the update at the end.

## Context
When an offline device goes online, it needs to replicate local updates to the server and pull new mutations from other clients without creating consistency issues.

## Decision
We implement a hybrid synchronization structure using **PowerSync** (for SQLite mobile storage) and **ElectricSQL** (for Web PGlite shapes). Both target a single cloud Supabase Postgres database.

- **PowerSync**: Leverages logical replication streams to sync subsets of tables to local SQLite files based on user workspace permissions.
- **ElectricSQL**: Pulls reactive shapes (filtered tables) directly into WASM PGlite caches inside web clients.
- **Outbox Queue**: Local writes are added to a `pending_operations` outbox table on the client. When online, the client pushes outstanding items in order of creation (via Hybrid Logical Clock timestamps), then clears the queue upon receiving server confirmation.

## Consequences
- **Automatic Reconnection**: Libraries auto-handle connections, retry intervals, and synchronization states (Syncing, Offline, Synced).
- **Conflict Handling**: Concurrent changes on independent data records (like budgets or categories) resolve using Last-Write-Wins based on HLC timestamps. Money entries resolve commutatively via operation log appends.


## Update — what shipped (December 2026)

PowerSync, ElectricSQL, PGlite and Drizzle were never adopted. The shipped design is:

- **Local store:** IndexedDB via Dexie (`packages/storage-web`).
- **Sync:** a custom engine (`packages/sync`): every local write is stamped with a hybrid logical clock and queued in an outbox; a background worker pulls rows with `updated_at` after the last server timestamp seen, merges them per record (delete wins, then higher HLC wins), then pushes the outbox as PostgREST upserts on `(user_id, id)`.
- **Server:** Supabase Postgres schema `richingness` with owner-only RLS, server-assigned `updated_at`, and an append-only trigger on the ledger.
- **Guest upgrade:** guest rows are re-keyed to the account and re-uploaded as a full snapshot on first sign-in.

Rationale: no extra infrastructure, works with the existing Supabase project, and the money ledger is append-only so commutative merges cover the financial data; LWW only applies to editable records (accounts, categories, bills…).
