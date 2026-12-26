# 00 — Competitive research & service limits

_Researched 2026-12-26. The web-search API was unavailable (HTTP 402), so every fact below was read directly from official pages on that date. Prices and quotas change — re-verify before launch._

## 1. What already exists

| Product | What it does well | Where it stops | Pricing signal (official pages) |
| --- | --- | --- | --- |
| **Wanderlog** | Closest all-in-one: day-by-day itinerary + map, real-time collaboration, place import from links/social, expense tracking & splitting, budgets, packing lists, email/booking import, route optimisation, AI assistant, offline access, flight alerts, trip journal (map + photos). Claims 8M+ trips. | Collaboration = shared editing. No group **decision** layer: no voting outcomes, no record of whose ideas made it in, no approval step before replanning. Expenses are tracked but not tied to who joined each activity. Budget is a group budget, not a private per-person limit. Offline, AI, route optimisation and attachments sit in Pro. | Free core; subscription for Pro. |
| **TripIt (+ Pro)** | Best-in-class booking aggregation (forward confirmations), flight alerts, alternate flights, risk alerts, "Go Now" leave-time, Inner Circle sharing, documents, airport maps. | An individual/organiser tool, not a group planner. Disruption is _detected_, not resolved — the group still replans in chat. No voting, fairness, shared expenses or collaborative map. | Pro **$49/year** after a 30-day trial. |
| **Splitwise** | Category-defining splitting: groups, equal/unequal splits, simplify debts, settle-up, multi-currency, charts and receipt scanning in Pro. | Finance only. Knows nothing about the itinerary, who attended what, weather or the plan. Splitting is manual on every expense. | Free core; Pro adds charts, receipts, currency conversion, itemisation. |
| **Tricount** | Free, ad-free, unlimited splitting; multi-currency; offline; payment requests; spending insights; 20M+ users. | Same gap as Splitwise: a ledger with no trip context, no map, no plan. | Free. |
| **SquadTrip** | Booking pages, deposits, automatic payment plans, reminders for retreat hosts and tour operators. | Built for sellers collecting money from travellers, not friends co-planning a trip. | Free for hosts, travellers pay a 6% fee; Premium $29/mo. |
| **The real default: WhatsApp + Google Sheets + Maps lists + polls** | Free, familiar, no signup. | One person does the work; decisions vanish in chat; polls ignore who has been overruled; nobody sees the quiet friend who stopped suggesting; budgets are guessed; a rainy Tuesday causes an hour of chaos. | Free. |

## 2. The gap we own

Every tool above optimises **the plan** or **the money**. Nobody owns **the group's decisions and the fairness of them**. Quorum is built around five things none of them do:

1. **Consent-first replanning (Plan B engine).** Rain, a reported closure, a delay or an exhausting day produce a concrete revised schedule with reasons and a before/after diff. Nothing changes until a group vote crosses the approval threshold — and the database enforces that, not the UI.
2. **Fairness meter with teeth.** Every scheduled item is credited to the member whose idea it was. The app shows the balance of choice credit and **boosts members with no pick included yet** (their open ideas sort first and win ties; Plan B prefers them as substitutes).
3. **Costs tied to attendance.** Expenses link to an itinerary item and default to the members who marked themselves "in". Balances and a settle-up plan come from integer-cent arithmetic, with a simple payment list.
4. **Private budget limits that cannot leak.** Budgets live in a non-exposed `private` schema. Only the owner can read their own row through self-scoped RPCs; no group endpoint, realtime event, count or badge can reveal that a budget exists at all.
5. **Energy balance.** A transparent rule-based load score per day (walking, activity duration, span, gaps, heat, early/late limits) checked against each member's pace profile, with concrete warnings and fixes.

Plus the table stakes done properly: live itinerary (Realtime), drag-and-drop, map routes and travel times, booking vault, offline "Today", and an end-of-trip recap.

## 3. Positioning

> **Quorum — Plan together. Split fairly. Bend, don't break.**
> For friend groups of 3–10 who want to plan a trip without the loudest person (or the group chat) deciding everything, and without a rainy day turning into a group meltdown.

## 4. Free-tier and usage limits (verified 2026-12-26 unless marked)

| Service | Free tier / limits | Source | What it means for us |
| --- | --- | --- | --- |
| **Supabase** | $0: 500 MB database, 50,000 MAU, 1 GB file storage, 5 GB egress (+5 GB cached), 200 peak realtime connections, 2M realtime messages/mo, max upload 50 MB, 2 active projects. Free projects **pause after 1 week of inactivity**. Pro from $25/mo. | supabase.com/pricing | Plenty for friend groups. Free pausing is a production risk — add a keep-alive or note it for launch. |
| **Vercel Hobby** | $0: 1M function invocations, 4 CPU-hours Fluid active CPU, 360 GB-hrs provisioned memory, 100 GB fast data transfer, 1M CDN requests, 5K image transformations, cron included. Pro $20/mo. | vercel.com/pricing | Fine for dev and demo. Check Vercel's fair-use terms before running a commercial deployment; move to Pro at launch. |
| **Open-Meteo** | Free tier is **non-commercial**: 600 calls/min, 5,000/hour, 10,000/day, 300,000/month. Commercial use requires a paid plan + key. Attribution (CC BY 4.0) required. | open-meteo.com/en/pricing | Cache forecasts per trip/day for 30–60 min. If the app is ever monetised, buy the plan and switch to the customer endpoint via env. |
| **OpenRouteService (HeiGIT)** | Public hosted API on OSM data. Limits found in docs: ≤50 waypoints per route, matrix ≤50×50, routes ≤6,000 km. Per-minute/daily quota is shown in the HeiGIT account console — historically ~40 req/min and 2,000 req/day; **confirm when the key is created**. | giscience.github.io/openrouteservice (Hosted API Restrictions; FAQ points quota to HeiGIT Account) | Cache every leg in `travel_legs` and reuse it. Fall back to haversine estimates when the quota is hit, labelled as estimates. |
| **OpenFreeMap** (map tiles) | Public instance: free, **no API keys, no request limits**, commercial use allowed; attribution "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" required. | openfreemap.org | Vector tiles for MapLibre, built from OSM. No tile bill, no key to leak. |
| **OSM Foundation tile server** | Free but community-funded; **bulk download and offline prefetch are prohibited**; needs identifying User-Agent/Referer and attribution. | operations.osmfoundation.org/policies/tiles | We do **not** use it as the default. Offline mode caches plan data, not tiles. Tiles only cache as the user views them. |
| **MapLibre GL JS** | Open source (BSD). | maplibre.org | No key, no quota. |
| **Supabase default SMTP** | Built-in email sender has a very low hourly cap and is meant for testing only. | Supabase docs | Before inviting real friends, configure custom SMTP (e.g. Resend free tier) in Supabase Auth settings. We will document this in the runbook. |
| **npm packages (checked 2026-12-26)** | next 16.5.3 · react 19.3.1 · typescript 7.1.2 · tailwindcss 4.3.5 · motion 15.0.3 · lucide-react 1.96.0 · recharts 3.11.3 · @dnd-kit/core 6.3.1 · @dnd-kit/sortable 10.0.0 · maplibre-gl 6.23.1 · @tanstack/react-query 5.108.10 · react-hook-form 7.94.0 · zod 4.6.7 · @supabase/supabase-js 2.121.0 · @supabase/ssr 0.12.7 · vitest 5.1.2 · @playwright/test 1.66.1 | npm registry | I will pin the versions actually installed and keep APIs aligned with them. |

## 5. Sources fetched

- wanderlog.com (homepage features & Pro list)
- tripit.com/web/pro
- splitwise.com
- tricount.com/en
- getsquadtrip.com
- supabase.com/pricing
- vercel.com/pricing
- open-meteo.com/en/pricing
- giscience.github.io/openrouteservice/hosted-api-restrictions and /frequently-asked-questions
- openfreemap.org
- operations.osmfoundation.org/policies/tiles
