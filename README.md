# Quorum — group trip planner

**Plan together. Split fairly. Bend, don't break.**

A group trip planner where friends plan together, split costs fairly and adapt when plans go wrong.

> **Status: proposal awaiting approval.** Nothing has been built yet. Read the plan, then approve or request changes.

## Read the proposal

1. [Competitive research & service limits](docs/00-research.md)
2. [Identity, architecture & domain rules](docs/01-architecture.md)
3. [Database schema, RLS & RPC design](docs/02-schema.md)
4. [Phased delivery plan](docs/03-plan.md)

## Key points

- **Name:** Quorum (working title) — visual concept "Risograph Wayfinding": paper, ink, bold spot colours, rubber stamps, route lines, light "Daylight" and dark "Night Train" themes.
- **Stack:** Next.js 16 App Router · React 19 · TypeScript · Tailwind v4 · restyled shadcn/ui-style Radix components · Motion · Lucide · Recharts · dnd-kit · MapLibre + OpenFreeMap (OSM) · TanStack Query · React Hook Form + Zod · Vitest · Playwright · Supabase (Postgres, Auth, Realtime, Storage, RLS everywhere) · OpenRouteService · Open-Meteo · Vercel.
- **Until Supabase credentials arrive:** the app runs on a clearly labelled **sample backend** with the same data contracts, persisted in the browser so every feature works end-to-end. SQL migrations are written in parallel; `.env.example` lists every value.
- **Rules, not AI:** money, fairness, energy, scheduling and Plan B are deterministic, unit-tested functions.
- **Approval gate:** Plan B proposals are applied only after the group vote crosses the threshold, enforced inside Postgres.
- **Budgets:** stored in a non-exposed `private` schema, readable only by their owner through self-scoped RPCs.

## Build order (after approval)

Phase 0 foundation → 1 auth & trips → 2 itinerary & voting → 3 expenses → 4 map → 5 Plan B, fairness & energy → 6 vault, offline Today & recap → 7 hardening & deployment.
