# 03 — Phased delivery plan

Build order follows your sequence: **foundation → auth & trips → itinerary & voting → expenses → map → Plan B & fairness → the rest → hardening**. Each phase ends with typecheck, lint, unit tests, a production build, a real browser click-through, and a short "how to check it" note. Every phase ships working UI; no placeholder buttons.

Legend: 🟩 works fully in **sample mode** without credentials · 🟦 additionally wired to Supabase and verified once credentials are provided.

## Phase 0 — Foundation & design system

- Scaffold Next.js 16 (App Router) + React 19 + TypeScript strict + Tailwind v4 + ESLint + Vitest + Playwright; pin versions; `.gitignore` ignores `.env*` except `.env.example`.
- Design tokens (Daylight / Night Train), fonts via Fontsource, grain/halftone utilities, motion presets, theme toggle with system preference + no-flash script.
- Restyled UI kit (Button, Input, Textarea, Select, Label, Checkbox, Switch, Dialog/Sheet, Tabs, Dropdown, Tooltip, Popover, Progress, Avatar, Badge, Skeleton, Alert, EmptyState, Stamp, Ribbon) on Radix primitives.
- App shell (mobile bottom tabs / desktop rail), landing page (real content, no lorem), 404/error/loading boundaries, `Providers` (TanStack Query, theme, toasts).
- Data contracts in `lib/data/contracts.ts`; sample repository skeleton + seed generator; env/config module; `.env.example`; PWA manifest + icons.
- **Done when:** landing and shell render in both themes at 390 px and 1440 px, `npm run build` and unit/page smoke tests pass, keyboard navigation and focus rings work.

## Phase 1 — Auth & trip rooms

- 🟩 Sample mode: "sign in" as any of five sample friends, dashboard of trips, create-trip wizard (name, destination search with sample results / ORS geocode in Supabase mode, dates, currency, approval threshold), trip room with tabs, member list, roles, invite-link creation/copy/revoke, join-by-link flow (simulated between sample members), trip settings.
- 🟦 Supabase: migration 0001 (profiles, trips, members, invites, days, RPCs, triggers, RLS, storage bucket), real magic-link auth (`/login`, `/auth/callback`, session refresh in `proxy.ts`), realtime member list, invite RPCs.
- **Done when:** creating a trip generates days; invite link joins a second member; role changes respected by UI and RLS; non-member cannot read the trip; unit + E2E (create trip, invite, join) pass.

## Phase 2 — Itinerary, place suggestions & voting

- 🟩 Day tickets, ordered timeline with computed times and schedule gaps, add/edit/cancel items (place, kind, duration, fixed time, anchor, indoor), dnd-kit drag-and-drop across positions with keyboard sensor and announcements, in/out participation toggles, "who's in" avatars.
- Suggestions board: add idea (place fields + pitch + preferred day), approve/object votes with animated bars, sort & tie-breaks, schedule-into-day dialog, decline/withdraw with visible outcome, empty states.
- 🟦 Migration 0002 (places, suggestions, votes, items, participants, pace, RPCs, RLS, realtime); live updates across members; optimistic mutations with rollback.
- **Done when:** two browser tabs stay in sync; reorder persists and recomputes times; voting tallies match; E2E covers suggest → vote → schedule → reorder.

## Phase 3 — Expenses (fair splitting)

- 🟩 Add expense: title, amount (parsed to minor units), payer, category, link to itinerary item, participant picker with "joined only" default, equal / exact / shares modes with live per-person preview, validation (sum must match). Balances cards, category donut (Recharts + table), expense list with edit/delete, settle-up plan (≤ n−1 transfers), "Mark as paid" / undo settlement, all-settled celebration, empty state.
- 🟦 Migration 0003 (expenses, participants, settlements, RPCs with sum checks, RLS).
- **Done when:** money unit tests (allocation, rounding, settle-up invariants) pass; changing participants updates balances; E2E adds an item-linked expense and records a settlement.

## Phase 4 — Map & travel times

- 🟩 MapLibre + recoloured OpenFreeMap light/dark styles, day selector, numbered markers, per-leg lines, stop sheet, travel-time chips between timeline items, accessible stop-list fallback, WebGL/tile error handling.
- 🟦 ORS proxy route handler (directions + geocode) with key kept server-side; `travel_legs` cache; quota/error handling with labelled haversine estimates; migration 0004 (travel_legs + weather_snapshots) and geocoding in trip creation / place search.
- **Done when:** legs show real ORS durations in Supabase mode and labelled estimates without a key; route draws in both themes; map failure degrades gracefully; tests cover leg planning and estimate maths.

## Phase 5 — Plan B engine, fairness meter, energy balance

- 🟩 Fairness card (index, per-member credited picks, boosted ribbons, planner nudges), boost ranking; energy battery per day + member warnings with reasons and fixes; pace profile editor (own only); Plan B tab with trigger cards (rain from forecast, closure/delay report dialogs, energy), proposal sheet with diff + reasons + evidence + energy before/after, live vote tally, vote/withdraw, automatic apply on threshold, applied stamp + activity feed; lazy expiry.
- 🟦 Migration 0005 (plan_proposals, votes, RPCs enforcing approval and apply, RLS, realtime); Open-Meteo route handler / server refresh with cache and 16-day horizon handling; sample forecast for sample mode.
- **Done when:** every Plan B rule has unit/golden tests; in E2E a rain proposal is approved by the required votes and applied atomically, while an unapproved proposal cannot be applied; fairness recomputes after scheduling/cancelling; energy warnings trigger for a low-energy member.

## Phase 6 — Booking vault, offline Today, recap

- 🟩 Vault list (group/private bookings, masked codes, add/edit/delete, files in sample mode stored as IndexedDB blobs), Today view (computed schedule, travel legs, today's bookings, who's in), service worker + IndexedDB snapshot, offline banner, read-only offline mode, install prompt, offline-attachment opt-in; recap page with route overview, spending charts + per-person table, stat stickers, auto-facts, story editor, photo wall with uploads/captions, print stylesheet, JSON export.
- 🟦 Migration 0006 (bookings, files, recap photos, recaps, storage policies, recap RPCs); real Storage uploads with signed URLs; `trip-photos` / `booking-files` buckets.
- **Done when:** Playwright with `context.setOffline(true)` shows today's plan from cache; private booking hidden from other members (DOM + policy test); print view renders; recap totals match balances.

## Phase 7 — Hardening & deployment

- Accessibility pass (axe-style manual + automated checks, dialogs, dnd keyboard, contrast, live regions, reduced motion), performance pass (bundle, images, map lazy-load), every error/loading/empty state reviewed, security pass (RLS policy tests via pgTAP when Supabase is available, secret scan, headers), README + runbook, Vercel project config, cron secret optional.
- **Done when:** full test suite + build green, Vercel preview deploy verified, runbook explains env vars, migrations, SMTP and limits.

## What I need from you to go live on Supabase

1. Create a free Supabase project and send/set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (safe in browser) and keep `SUPABASE_SERVICE_ROLE_KEY` only in `.env.local` / Vercel env vars.
2. Create a free HeiGIT openrouteservice token → `ORS_API_KEY` (server only).
3. In Supabase Auth → URL Configuration add `http://localhost:3000/auth/callback` and the Vercel production `/auth/callback`; configure custom SMTP before inviting real people.
4. I run the SQL migrations in order and flip `NEXT_PUBLIC_DATA_BACKEND=supabase`, then run the Supabase-backed Playwright project and pgTAP policy suite.

Until then every phase is fully usable and testable in **sample mode**, clearly labelled as sample data.
