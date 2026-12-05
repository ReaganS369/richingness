# API

There are no custom edge functions. Clients talk to **Supabase PostgREST** directly with the signed-in user's JWT; row-level security and SECURITY DEFINER functions in schema `richingness` decide what is allowed. (An earlier draft described `/sync/pull` and `/sync/push` edge functions; they were never built.)

All requests use the `richingness` schema (`supabase.schema('richingness')`, i.e. `Accept-Profile` / `Content-Profile: richingness`).

## Sync (packages/sync/src/supabaseAdapter.ts)

**Pull** — for each synced table:

```
GET /rest/v1/<table>?updated_at=gt.<cursor>&order=updated_at.asc&limit=5000
```

`<cursor>` is the largest `updated_at` the device has received (server time). Rows are mapped to camelCase; money columns (TEXT paise) become `bigint`.

**Push** — for each outbox operation, in HLC order, parents before children:

- insert / update / delete with a full record → `POST /rest/v1/<table>?on_conflict=user_id,id` (upsert), body in snake_case with `user_id` from the session, `hlc_timestamp`, `deleted_at`.
- delete with only an id → `PATCH /rest/v1/<table>?user_id=eq.<uid>&id=eq.<id>` setting `deleted_at`, `hlc_timestamp`.

Generic tables only send their known columns (`GENERIC_COLUMNS`). Failed operations stay in the outbox with `attempts + 1`.

## RPCs

Called as `POST /rest/v1/rpc/<name>` (or `supabase.schema('richingness').rpc(name, args)`). Full list with roles and audit actions: `docs/DATABASE.md → Functions`.

| Caller | Functions |
|---|---|
| Any signed-in user | `touch_last_seen`, `update_my_display_name`, `set_support_access`, `delete_my_account` |
| Middleware / RLS | `staff_role`, `is_admin`, `is_staff`, `is_active_user`, `has_support_consent` |
| Staff | `admin_overview`, `admin_list_users`, `admin_user_detail`, `admin_support_lookup` |
| Admin | `admin_set_user_status`, `admin_set_user_role`, `admin_force_sign_out`, `admin_export_user`, `admin_delete_user`, `admin_user_ledger`, `admin_set_config`, `admin_upsert_announcement`, `admin_delete_announcement`, `admin_set_flag` |

## Public reads (anon key)

- `GET app_config` — `allocation_templates`, `default_category_tree` (clients cache; bundled fallback offline).
- `GET announcements` — only live ones (active and inside the time window).
- `GET feature_flags`.
- `POST analytics_events` — insert-only anonymous events `{ anonymous_id, name, props, platform, is_signed_in, created_at }`.

## Client diagnostics

Signed-in clients upsert `client_diagnostics` (`on_conflict=user_id,device_id`) with sync status, last error (≤500 chars), pending count and app version — at most every 5 minutes while healthy, immediately on failure.

## Admin gate

`apps/web/middleware.ts` reads cookie `rch-at` (the Supabase access token, mirrored by the app) and calls `rpc/staff_role` with it. `admin` → all `/admin` pages; `support` → `/admin/users`, `/admin/support`; anything else → redirect to `/?admin=denied`.
