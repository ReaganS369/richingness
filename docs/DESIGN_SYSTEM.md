# Design System

Source of truth: `apps/web/app/global.css` (Tailwind v4 `@theme` tokens) and the final low-fi mobile wireframes in `docs/design/mobile-wireframes/` (open `Main.dc.html` etc. through any static server). Brand sheets: `Brand-Logo`, `Brand-Palette`, `Brand-TypeSystem` in the same folder.

## Typography

| Role | Font | Token | Used for |
|---|---|---|---|
| Titles | **Parkinsans** 500/600/700 | `--font-display`, `font-display` | headings, screen titles, card titles |
| Reading | **Red Hat Text** 400/500/600 | `--font-body` | body copy, labels, hints |
| Brand | **Prompt** 400–700 | `--font-brand`, `font-brand`, `.num-display` | logo, money amounts (tabular), buttons |

Scale: `text-2xs` 11/16 · `text-label` 13/18 · `text-body` 15/22 · `text-heading` 20/26 · `text-title` 28/34.

## Colour (dark first)

| Token | Value | Use |
|---|---|---|
| `canvas` | `#11150F` | brand black, app background |
| `surface` / `surface-raised` | `#171C14` / `#1E2419` | cards / sheets, hover |
| `line` / `line-strong` | `#2A2F25` / `#3A4130` | borders, dividers |
| `fg` | `#EEF3E3` | brand white text |
| `sage` / `sage-dim` | `#9CA88A` / `#848F75` | secondary text |
| `primary` (= `brand`) | `#A3C559` | olive green: primary actions, positive money, active tab pill |
| `accent` (= `alert`) | `#F58A1F` | orange: warnings, due soon, money you owe |
| `danger` | `#F0655A` | overspent, destructive |
| `ink` | `#11150F` | text on green |

A light theme exists (`.theme-light`) and is toggled in Settings → Appearance.

## Components and patterns

- **Buttons**: `.btn` + `.btn-primary` / `.btn-outline` / `.btn-danger`, `.btn-sm`. 48 px tall, 12 px corners, Prompt 600.
- **Fields**: `.field`, `.field-label`.
- **Cards**: `.card` (surface, 1 px line, rounded-2xl).
- **Sheets**: `components/ui/Sheet.tsx` — bottom sheet on mobile, dialog on desktop, follows the visual viewport so it stays above the on-screen keyboard, Esc closes.
- **Screen header**: `components/ui/ScreenHeader.tsx` (‹ Back · Title · action), plus `EmptyState`, `LoadingRows`, `ErrorState`, `Segmented`, `Toggle`.
- **Toast**: `components/ui/Toast.tsx` (portal; screens sit inside a transformed container).
- **Sync status**: `SyncPill` (headers) and `SyncStatusCard` (Settings) — offline · syncing · synced · failed · conflict, with Retry.
- **Alert strip**: one line at the bottom of Home, most urgent first, dismissible, one-tap action.
- **Admin**: `components/admin/AdminUI.tsx` — `PageHeader`, `StatCard`, `DataTable`, `FilterBar`, `SearchInput`, `Pagination`, `Badge`, `ErrorBox`. Desktop-first, same tokens.

Every screen has empty, loading and error states. Money is always formatted with `formatINR` (Indian grouping, paise only when non-zero).
