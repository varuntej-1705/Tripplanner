# 01 — Identity, architecture & domain rules

## 1. Working name & identity

**QUORUM** _(working title — lives in one config constant, trivial to rename)_
Tagline: **Plan together. Split fairly. Bend, don't break.**

**Concept: "Risograph Wayfinding."** A screen-printed transit map crossed with a campaign poster: warm paper, heavy ink outlines, flat saturated spot colours, halftone grain, ticket-stub perforations and rubber stamps. Deliberately unlike the soft, photography-led look of travel apps.

| Token | Light — "Daylight" | Dark — "Night Train" |
| --- | --- | --- |
| Background | `#F3EEE2` paper | `#0F0E1C` ink-indigo |
| Surface | `#FBF7EE` | `#191730` |
| Foreground | `#16130F` | `#F5EEDC` |
| Accent "Persimmon" | `#FF5A2E` | `#FF6B3D` |
| Accent "Cobalt" | `#2547F4` | `#7C93FF` |
| Accent "Chartreuse" | `#C9E93F` | `#D8F05A` |
| Accent "Sky" | `#8FD3FF` | `#8FD3FF` |

- **Type:** Anton (display, condensed uppercase signage) · Archivo variable (body/UI) · IBM Plex Mono (data labels, times, money, stamps). Self-hosted via Fontsource npm packages — no build-time font download.
- **Shape language:** 2px ink borders, hard offset shadows (no blur), generous radii on cards, pill "sticker" badges, perforated day markers, dashed route rules, halftone corner patterns.
- **Signature components:** Wordmark "Q" drawn as a circular route arrow + ballot check; Day tickets; rubber stamps ("APPROVED", "APPLIED", "RAIN PLAN"); Fairness dial; Energy battery per day; Vote bars; diagonal "SAMPLE DATA" ribbon.
- **Motion (Motion for React):** 180–320 ms springs for tab indicator, vote bars, stamp slam, route draw-in, list reorder, sheet transitions. `prefers-reduced-motion` fallback everywhere. No decorative infinite loops.
- **Modes:** light / dark / system via a class on `<html>`; the map style follows the theme.
- **Layout:** mobile-first. Bottom tab bar on phones (Plan · Map · Money · More), left rail on desktop; bottom sheets on mobile become side dialogs on desktop. 44 px minimum touch targets.

## 2. Stack (pinned at install)

Next.js 16 App Router · React 19 · TypeScript strict · Tailwind CSS v4 (CSS-first tokens) · shadcn/ui-style components (Radix primitives, CVA, tailwind-merge) restyled from scratch · Motion · Lucide · Recharts · dnd-kit (`core`, `sortable`, `modifiers`, `utilities`) · MapLibre GL + OpenFreeMap styles · TanStack Query · React Hook Form + Zod 4 · Vitest + Testing Library · Playwright · a hand-written versioned service worker + web manifest + IndexedDB (no fragile PWA build plugin).

## 3. System shape

```
app/
  (marketing)/            landing, how it works
  (auth)/login, /auth/callback
  (app)/trips, /trips/[id]/{plan,map,money,plan-b,vault,recap,settings}, /join/[token], /offline
  api/health, api/trips/[id]/export (print/JSON), api/cron/weather
components/  ui/ (restyled primitives) · trip/ · charts/ · map/ · motion/
lib/
  domain/        PURE TypeScript rules — no IO: money, settle-up, schedule, fairness, energy, plan-b, voting, permissions
  validation/    Zod schemas shared by forms and server
  data/          contracts (interfaces) + sample/ (browser, localStorage, labelled SAMPLE DATA) + remote/ (calls server actions)
  supabase/      browser/server clients, session refresh (server-only)
  integrations/  openrouteservice, open-meteo (server-only, cached)
  offline/       IndexedDB snapshot store, service-worker registration
  config/        app name, env parsing, feature defaults
server/
  actions/       "use server" mutations & reads: auth → Zod → repository (session-bound, RLS enforced)
  repos/         Supabase implementations of the data contracts
supabase/migrations/   SQL schema, RLS, RPCs, storage policies, realtime publication
public/        manifest, icons, sw.js, map styles
tests/         unit (Vitest) · e2e (Playwright)
```

**Two interchangeable data backends, one UI.** `NEXT_PUBLIC_DATA_BACKEND=sample|supabase` (default `sample` until credentials arrive).

- **Sample backend** (`lib/data/sample`): a full in-browser implementation of the same contracts, persisted to `localStorage`, with cross-tab "realtime" via `BroadcastChannel`. Everything works end-to-end without any account: drag-and-drop, votes, expenses, Plan B approval, offline Today. A "SAMPLE DATA" ribbon is always visible, a "Preview as" switcher lets you experience the app as each of the five sample friends, and a reset button restores the seed. Sample forecasts, sample routes and sample photos are labelled as sample.
- **Supabase backend** (`lib/data/remote`): the same contracts call Server Actions; each action authenticates, validates with Zod and calls a repository bound to the user's Supabase session, so **RLS is the enforcement layer**. Third-party keys are only touched in server code. Realtime events simply invalidate the right TanStack Query keys.
- **UI code never imports Supabase, localStorage or fetch.** It consumes hooks (`useTrip`, `useItinerary`, `usePlanB`, …) that dispatch to the configured client.
- **One direction of dependency:** `components → hooks → data contracts → domain/validation`. Server repos may use domain; domain never imports anything but itself.

**Reads and writes.** Reads and writes go through Server Actions (typed, Zod-validated) invoked from TanStack Query `queryFn`/`mutationFn`. File uploads go straight to Supabase Storage with the user's session (Storage RLS enforced) after a server-issued metadata check. Route Handlers exist only where a URL is needed: health check, print/export view, optional daily cron, auth callback.

**Realtime.** Supabase Postgres Changes on one channel per trip (`trip:<id>`). On any event the client invalidates the matching query key; payloads are never trusted. Realtime honours RLS. Budgets are in a non-published private schema, so they never travel over Realtime.

## 4. Deterministic rules instead of AI

Scheduling, money, fairness, energy thresholds and Plan B diffs are pure functions with unit tests. **No LLM is used anywhere in the core loop.** Two optional, server-only AI helpers are listed as future extras (paste-a-confirmation-email → pre-filled booking form; draft recap story from structured facts, always user-edited). Neither can alter money, votes or schedules.

## 5. Privacy, roles & security

**Privacy of budgets (requirement 8).** `private.budget_limits` lives in the `private` schema, which PostgREST does not expose. RLS is enabled (`user_id = auth.uid()`) and the only access path is three `SECURITY DEFINER` RPCs — `get_my_budget`, `set_my_budget`, `delete_my_budget` — each scoped to `auth.uid()`. Consequences:

- No group query, Server Action, export, realtime message or storage URL can return anyone else's limit.
- The screen never shows that others have a budget (no "3 of 5 set budgets", no per-member budget icon, no sorting by budget).
- The budget sheet is only reachable from "Money → Your budget"; switching demo identity in sample mode swaps to that member's own record.
- Tests assert that a second member's payload/DOM contains no trace of the first member's limit (Playwright + unit).

**Roles.** `owner` (everything, incl. roles & deleting the trip) · `planner` (edit itinerary/days, schedule or decline suggestions, manage any expense, create/withdraw Plan B proposals, edit recap & bookings) · `member` (suggest places, vote, mark in/out on items, add & edit own expenses, report closures/delays, vote on Plan B, upload photos, view everything except others' private bookings and budgets). Invites can grant `member` or `planner`. The last owner cannot leave or be demoted (DB trigger).

**Invite links.** 128-bit random token, shown once, stored only as SHA-256 hash with expiry (default 72 h), max uses (default 10) and revocation. `/join/[token]` shows a minimal preview via RPC (`get_invite_preview`: trip name, destination, dates, inviter first name, member count) and `accept_invite` joins atomically, respecting max uses. No listing or guessing of trips is possible without a valid token.

**Other controls.** `service_role` key is confined to one `server-only` module and used only for the optional cron and signed-URL edge cases; every table has RLS enabled; `SECURITY DEFINER` functions pin `search_path = ''` and live in `private` or are explicitly granted; storage buckets are private with path-based policies; confirmations codes are masked until revealed; CSP + security headers; invite/join and AI-helper endpoints rate-limited; `.env*` ignored except `.env.example`; the service key and `ORS_API_KEY` never carry a `NEXT_PUBLIC_` prefix.

## 6. Money rules (`lib/domain/money.ts`)

- All amounts are **integer minor units** (`bigint` in Postgres, `number` in TS with a safe cap of 99,999,999.99). No floating point arithmetic ever touches money. Currency = the trip's single currency in v1 (ISO 4217, formatted with `Intl.NumberFormat`).
- **Equal split:** `base = floor(total / n)`, `r = total − base·n`. The `r` extra cents go to `r` participants starting at a rotation offset `hash(expenseId) mod n`, so the same friends are not always the ones paying the odd cent. Deterministic and testable.
- **Exact split:** user-entered amounts must sum exactly to the total.
- **Shares split:** allocate `total` proportionally to integer/decimal weights with the largest-remainder method (ties broken by rotation offset). Computed `share_minor` rows are stored, so balances are always reproducible.
- **Attendance default:** when an expense is linked to an itinerary item, the default participant set is the members with participant status `in`; it can be edited before saving (e.g. someone joined dinner but not the museum).
- **Balances:** `net[u] = Σ paid_by=u − Σ share[u] + Σ settlements.from=u − Σ settlements.to=u`. Sum of nets is always zero.
- **Settle-up:** greedy largest-debtor → largest-creditor. Every transfer zeroes at least one balance, so it produces **at most n−1 payments**, which is optimal in count for almost all real groups; true minimum-count settlement is NP-hard (subset-sum), so we state "≤ n−1 payments" rather than claiming optimality. Transfers are suggestions; "Mark as paid" records a settlement and recalculates.
- **Who paid:** members record their own payments; owners/planners may record on behalf of someone (e.g. cash). All writes go through RPCs that re-validate `Σ shares = amount`, positive amounts, participants ∈ active members, and currency = trip currency.

## 7. Schedule, travel legs & map

**Items are sequenced, times are computed.** Each day has `start_time` + `delay_minutes`; each item has `position`, `duration_minutes`, optional `fixed_start_time` (a reservation you must hit) and `is_fixed` (an anchor Plan B may never move: flights, check-in, booked slots). `computeDaySchedule(day, items, legs)` walks the ordered items:

```
start = day.start_time + delay
for each item:
  arrival  = previousEnd + travelMinutes(previous → item)
  start    = item.fixed_start_time ? max(arrival, fixed_start_time) : arrival
  end      = start + duration
  report conflict if fixed_start_time < arrival   ("won't make the 19:30 table")
```

This makes drag-and-drop meaningful without manual clock maths: reorder and the day re-times itself. It gives Plan B a single `delay` lever. It also powers the energy score and the weather window for each outdoor item.

**Travel legs.** For each consecutive pair in a day: haversine ≤ 80 m → 1 min walk, no API call. ≤ 2.5 km straight-line → ORS `foot-walking`; otherwise → ORS `driving-car`. Results (distance, duration, GeoJSON line, source) are cached in `travel_legs` keyed by `(from_item, to_item, mode)` and invalidated when either item is cancelled. Without a key, on quota errors or timeouts, the same leg is **estimated** from haversine at 4.8 km/h walking (×1.3 detour factor) or 25 km/h + 3 min driving and labelled "≈ estimate". The UI never presents an estimate as a routed leg.

**Map.** MapLibre GL with OpenFreeMap vector styles (based on OSM). We ship a recoloured "Daylight" and "Night Train" style JSON in `public/map/` that reference OpenFreeMap's tile source and keep attribution intact; `NEXT_PUBLIC_MAP_STYLE_URL` can override. Each day draws numbered stop markers and a GeoJSON line per leg (coloured by mode) with a draw-in animation; tapping a leg or a stop shows travel time, mode and source. If WebGL or tiles fail, the map card degrades to an accessible ordered stop list with times — never a blank box.

## 8. Voting & fairness (`lib/domain/fairness.ts`)

- **Suggestions.** Any member posts a place idea (name, category, indoor/outdoor, estimated cost & duration, optional preferred day, a one-line pitch). Each other member can approve (+1) or object (−1), one vote each, changeable. The board sorts by score; ties are broken by: **boosted first**, then fewest existing scheduled picks by that proposer, then oldest.
- **Outcome.** A planner/owner (or the proposer, for their own idea) schedules a suggestion onto a day → an itinerary item is created with `source_suggestion_id = suggestion.id` and `source_user_id = suggestion.proposed_by`. This is the "choice credit". Manually added activity/food items are credited to their creator. Declined or withdrawn suggestions are closed with a visible outcome.
- **Fairness meter.** For active members `i`, `c_i` = scheduled, non-cancelled items credited to `i`; `T = Σ c_i`. Index `F = 1 − ½ Σ |c_i/T − 1/n|` (0…1; 1 = every member credited equally). Labels: ≥ 0.75 **Balanced**, ≥ 0.50 **Uneven**, else **Lopsided**. `T = 0` shows "Nothing scheduled yet".
- **Boost.** A member is **boosted** when `c_i = 0` and they have at least one open suggestion. Boost is visible to everyone and explained inline:
  1. their open suggestions carry a "Boosted" ribbon and sort first on the voting board (tie-break only — raw vote scores are never altered);
  2. in Plan B's alternative ranking they get a ranking bonus of +2 positions per boosted idea;
  3. the planner sees a nudge ("Maya hasn't had a pick included yet — 2 ideas waiting").
  Boost ends automatically when one of their ideas is scheduled (or they withdraw all ideas). No hidden weights, no penalty to others.

## 9. Energy balance (`lib/domain/energy.ts`)

For each day the computed schedule yields: walking minutes (sum of foot legs), moving/transit minutes, activity minutes, day span (first start → last end), longest gap, number of stops, timed count and forecast max "feels like" temperature.

```
points = walkMin/20 + activityMin/90 + spanMin/120 + transfers×0.5 + max(0,(feelsLike−28)/4)
load   = clamp(round(points × 100 / 9), 0, 100)     // 100 = a punishing day
Easy ≤ 35 · Balanced ≤ 60 · Stretchy ≤ 80 · Tiring > 80
```

Each member's pace profile (`member_pace`, visible to the trip, edited only by that member) holds: max walking minutes/day (30–360, default 90), earliest start, latest end, energy profile (low/moderate/high — shifts the thresholds ±12), "needs a 15-min break every ~4 h" flag, and notes. Warnings are produced with reasons and fixes, e.g. _"Day 3 looks Tiring (load 86): 112 min walking, 10 h 20 m span, only one break. Ends 22:40 — past Sam's 21:00 limit. Try: move Belém to Day 4, or start 30 min later."_ Warnings never auto-change the plan; an "energy" Plan B proposal (lighter day) goes through the same approval vote.

## 10. Plan B engine (`lib/domain/plan-b.ts`)

**Triggers** (computed when a member opens the Plan B tab or presses "Check now"; cached weather ≤ 45 min):

| Trigger | Source | Rule |
| --- | --- | --- |
| Rain / storm | Open-Meteo hourly for the day at the destination | Any outdoor, non-fixed item whose computed window overlaps hours with precipitation probability ≥ 50 % or precipitation ≥ 1.5 mm or wind gusts ≥ 50 km/h. Forecast only covers 16 days — otherwise "Forecast not yet available". |
| Heat | Same forecast | Feels-like ≥ 32 °C during outdoor items → lighten / move to cooler hours (treated like rain for ranking shade/indoor). |
| Closure | **Reported by a member** ("Report closed" on an item + reason). There is no reliable free live-closure feed; the UI says so. | Affected item must be replaced or dropped. |
| Delay | **Reported by a member** on a transport/stay/activity item ("+45 min") or "start day later". | Shift the day: increase that item's duration by the delay; if a later fixed reservation is missed or the day overruns, move/drop the last flexible item that fixes it. |
| Energy | Computed load | Day load > 80 for the group, or any member limit breached → offer a lighter version. |

**Generation (pure function `buildPlanB(input)`).** Inputs: day, items + computed schedule, candidate pool (open suggestions + unscheduled places, excluding duplicates already in the trip), travel estimates, weather windows, pace profiles, trigger. Rules, in order:

1. Fixed anchors never move, cancel or change duration.
2. For each affected item (earliest first): pick the best **indoor** candidate that fits the slot (duration within ±50 % or adjustable "shortened to fit", open at that time, not already scheduled). Ranking: boosted proposer (+2) → vote score → walking distance from previous stop → cost band. If none fits, **move** the item to the best other day (lowest weather risk, lowest load, no duplicate) and slot it at the end there. If no day works, **cancel** it (reason recorded; expenses linked to it are untouched and flagged for review).
3. For delays: shift, then resolve fixed-time conflicts by moving flexible items before the anchor to another day, else shortening a flexible item, else dropping it.
4. Recompute the whole day; re-check energy; if still Tiring and the trigger was energy, drop the lowest-voted optional item.
5. Emit `diff` (human-readable ops with reasons + evidence) and `ops` (machine-applicable). No private budget data is ever an input — costs are estimates only.

**Approval (enforced in Postgres).** `required = floor(threshold × eligible) + 1` (strict majority at the default 0.50; eligible = active members). Any active member may create a proposal or vote once (approve / reject, realtime tally). The `vote_plan_proposal` RPC recomputes the tally on every vote inside the transaction:

- approvals ≥ required → status `approved`;
- rejections ≥ eligible − required + 1 → status `rejected` (mathematically cannot pass);
- proposer or owner/planner may `withdraw`; expiry closes stale proposals;
- creating a new proposal for the same day supersedes older open ones.

`apply_plan_proposal` can only run when `status = 'approved'` and `applied_at is null`; it applies `ops` in one transaction (cancel/move/patch/insert items, add participants, credit `source_user_id`, log activity) and stamps `applied_at`. **No role can unilaterally apply a proposal.** The UI shows the live tally ("3 of 5 needed"), the diff, reasons, energy before/after, and stamps "APPROVED → APPLIED" when it lands.

**Explanations.** Every change carries a structured reason code and evidence rendered as a sentence ("70 % chance of rain 14:00–17:00 (Open-Meteo, checked 12:05); Belém boat tour is outdoors; Padrão dos Descobrimentos is indoor, 2 votes, 6 min walk away"). For delays: "Train +40 min → Oceanário would start 19:45; your 20:30 table is fixed, so the last stop moves to Day 4."

## 11. Booking vault, offline Today, recap

- **Vault.** Shared bookings (flights, stays, trains, cars, restaurants, tickets) with provider, confirmation code (masked until revealed), times, address and notes. Attachments (PDF/PNG/JPEG/WebP ≤ 10 MB) go to the private `booking-files` bucket with storage RLS mirroring booking visibility. Bookings can be `group` or `private` (only the creator sees a private booking until they share it). Today's bookings surface in the Today view.
- **Offline Today.** A versioned service worker caches the app shell, hashed assets, fonts and visited pages; TanStack Query data is persisted; a purpose-built IndexedDB snapshot of **today's plan** (computed times, addresses, travel legs, today's bookings with codes only if the user opts in, "who's in") is refreshed whenever Today loads. Offline, `/today` renders the snapshot with an "Offline · saved 14:02" banner. Tiles are never bulk-prefetched (OSM/OpenFreeMap policy); only tiles already viewed appear. Attachments can be saved for offline one at a time. **Writes are disabled offline** with a visible explanation (no silent failures, no fake disabled-looking controls). Sign-out clears local snapshots.
- **Recap.** When the trip is over (or the owner marks it), `/recap` is a print-ready zine: route overview (all days), totals per person and category (Recharts donut + bars with accessible tables), stat stickers ("4 days · 38 stops · 23 km walked · €612 total"), auto-facts from the data ("Maya's 3 picks made it in", "Rain on Day 2 — 2 stops moved indoors, approved 4–1"), editable story, and a photo wall (private `trip-photos` bucket, uploads with captions and optional stop tag). Print CSS produces a clean PDF via the browser; a JSON export of the trip is available to members.

## 12. Testing strategy

- **Vitest unit (pure domain):** money allocation invariants (sum preserved, remainder rotation, exact validation, largest remainder), settle-up invariants (zero-sum, ≤ n−1 transfers, settles every balance), `computeDaySchedule` (fixed times, conflicts, delays, DST-safe date arithmetic), fairness index & boost rules, energy load & member warnings, Plan B generation for each trigger (golden scenarios + invariants: fixed anchors untouched, no duplicates, diff explains every op), vote threshold maths (including even/odd groups and thresholds), Zod schemas, sample repository CRUD, ICS/print helpers.
- **Vitest component (Testing Library):** forms validate and show accessible errors; vote buttons update optimistically and roll back on failure; private budget UI only renders the current user's value.
- **Playwright E2E (sample mode, no external services):** landing → demo trip; create trip; invite/join (sample simulation); add suggestion + vote + schedule; drag-and-drop reorder with keyboard; add expense linked to an item → balances → settle-up; generate rain Plan B → vote → threshold reached → applied; fairness boost appears for a member with no picks; switch preview member and assert the first member's budget string is absent from DOM and storage namespacing; go offline → Today shows snapshot; recap + print view; mobile viewport; light/dark; reduced motion. Separate project runs against Supabase when credentials exist.
- **Database policy tests:** pgTAP suite (`supabase/tests/database/*.sql`) runnable with `supabase test db` once a local/linked instance exists: member A cannot read B's budget, cannot vote twice, cannot apply an unapproved proposal, cannot read private bookings, non-members see nothing, invite limits hold.
- **Quality gates per phase:** `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`; Playwright at the end of UI-bearing phases. I will also run the app in a real browser and click through the phase's flows before reporting.

## 13. Configuration & credentials

`.env.example` (committed) — copy to `.env.local` (git-ignored):

| Variable | Where it comes from | Secret? |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally; production URL on Vercel | no |
| `NEXT_PUBLIC_DATA_BACKEND` | `sample` (default) or `supabase` | no |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → Data API → Project URL | no |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API Keys → `anon` / publishable key | no (safe in browser, RLS protects data) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → `service_role` / secret key | **YES — server only, never `NEXT_PUBLIC_`** |
| `ORS_API_KEY` | openrouteservice.org → sign up / HeiGIT account → Tokens | **YES — server only** |
| `OPEN_METEO_API_KEY` | optional; only if you buy a commercial Open-Meteo plan | **YES — server only** |
| `NEXT_PUBLIC_MAP_STYLE_URL` | optional override; defaults to our bundled OpenFreeMap-based styles | no |
| `CRON_SECRET` | optional random string for the daily weather cron | **YES — server only** |

**When you are ready to connect, send me / set these:**

1. `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase Dashboard → your project → Project Settings → Data API / API Keys.
2. `SUPABASE_SERVICE_ROLE_KEY` — same screen, secret key. Put it only in `.env.local` and Vercel env vars; never paste it into chat or a commit.
3. `ORS_API_KEY` — HeiGIT account → Tokens (free plan).
4. In Supabase Auth → URL Configuration: Site URL = your app URL; Redirect URLs include `http://localhost:3000/auth/callback` and `https://<your-domain>/auth/callback`.
5. Before real friends use magic links: Auth → SMTP Settings → custom SMTP (Resend/Postmark/etc.).

Then I run the migrations in `supabase/migrations/` (Supabase CLI `db push` or SQL editor in order) and flip `NEXT_PUBLIC_DATA_BACKEND=supabase`. Place them in `.env.local` for local dev and in Vercel → Project → Settings → Environment Variables (Production + Preview) for deployment. `.env*` files are git-ignored; keys are never hardcoded.

**Degradation rules.** Missing ORS key → estimated legs, clearly labelled. ORS 429/5xx → cached leg if present, else estimate; a single retry after `Retry-After`. Weather failure → Plan B shows "weather unavailable, try again" and manual triggers still work. OpenFreeMap failure → fallback style URL / stop list. Supabase unreachable → query error states with Retry. Sample mode needs no keys at all.

## 14. Non-goals for v1 (explicit)

Real payment rails (we record settlements, we do not move money) · live flight/train APIs (delay is reported by members) · multi-currency conversion inside a trip (one currency per trip) · native apps · public recap pages (recap is member-only + print/PDF/JSON export) · chat (group already has one) · editing while offline · LLM features.

## 15. Assumptions I will proceed with unless you object

- Working name **Quorum**; single-currency trips; strict-majority approval default (configurable 50–90 %); closures and delays are member-reported; expenses can split equal / exact / by shares; English UI only; sample mode is the default until credentials arrive.

