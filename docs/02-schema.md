# 02 — Database schema, RLS & RPC design

Postgres 15+ (Supabase). Migrations live in `supabase/migrations/` and are written in Phase 1 (auth & trips) and extended in later phases. Every table has `ENABLE ROW LEVEL SECURITY`. All enums are `text` + `CHECK` constraints (easy to extend), all ids `uuid` (`gen_random_uuid()`), all timestamps `timestamptz`, all money `bigint` minor units. `updated_at` is maintained by one trigger. Child tables carry `trip_id` and reference parents through **composite foreign keys** `(parent_id, trip_id)` so rows from different trips can never be linked.

## 1. Helper functions (schema `private`, `SECURITY DEFINER`, `search_path = ''`)

| Function | Purpose |
| --- | --- |
| `private.is_trip_member(p_trip uuid, p_user uuid default auth.uid())` | `exists` in `trip_members`; used in nearly every policy. |
| `private.trip_role(p_trip uuid, p_user uuid default auth.uid())` | `owner` / `planner` / `member` / null. |
| `private.has_trip_role(p_trip uuid, p_roles text[])` | Role check for write policies. |
| `private.can_view_booking(p_booking uuid)` | Member and (`visibility='group'` or `created_by = auth.uid()`). |
| `private.touch_updated_at()` | Trigger. |
| `private.enforce_last_owner()` | Trigger: blocks demoting/removing the final owner. |
| `private.add_item_participants()` | Trigger: on new itinerary item, insert every active member as `in`. |

`EXECUTE` is revoked from `public, anon`; granted to `authenticated` where needed. Public RPCs (`private.*` wrappers) are the only write path for invites, expenses, settlements, proposals and budgets.

## 2. Tables

### 2.1 Identity & rooms

```sql
profiles (
  id uuid PK references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  avatar_url text, accent text,                 -- accent: sticker colour key
  created_at timestamptz default now(), updated_at timestamptz default now()
)
-- trigger on auth.users insert: create profile from email local-part

trips (
  id uuid PK default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  destination_name text not null,
  destination_lat double precision check (between -90 and 90),
  destination_lng double precision check (between -180 and 180),
  timezone text not null default 'UTC',         -- IANA, e.g. Europe/Lisbon
  start_date date not null, end_date date not null,
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  approval_threshold numeric(3,2) not null default 0.50 check (between 0.50 and 0.90),
  status text not null default 'planning' check (in ('planning','active','recap','archived')),
  cover text not null default 'persimmon',      -- cover theme key
  created_by uuid not null references profiles(id),
  created_at timestamptz default now(), updated_at timestamptz default now(),
  check (end_date >= start_date and end_date - start_date <= 45)
)

trip_members (
  trip_id uuid references trips on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  role text not null default 'member' check (in ('owner','planner','member')),
  joined_at timestamptz default now(),
  PK (trip_id, user_id)
)

trip_invites (                                  -- no direct table access; RPC only
  id uuid PK default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  token_hash text not null unique,              -- sha256(random 128-bit token)
  role text not null default 'member' check (in ('planner','member')),
  created_by uuid not null references profiles(id),
  expires_at timestamptz not null,
  max_uses int not null default 10 check (between 1 and 100),
  use_count int not null default 0,
  revoked_at timestamptz, created_at timestamptz default now()
)
```

`create_trip` RPC inserts the trip, the owner membership, the `days` rows for every date in range, a default `member_pace` row for the owner, and an `activity_log` entry, atomically.

### 2.2 Planning: days, places, suggestions, itinerary, pace

```sql
days (
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade,
  date date not null, start_time time not null default '09:00', delay_minutes int not null default 0 check (between 0 and 480),
  title text, notes text, created_at timestamptz default now(),
  UNIQUE (trip_id, date), UNIQUE (id, trip_id)
)

places (
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade,
  name text not null, category text not null check (in ('sight','food','stay','transport','activity','nightlife','nature','other')),
  address text, lat double precision, lng double precision,
  external_url text, notes text, indoor boolean not null default false,
  estimated_cost_minor bigint check (>= 0), estimated_duration_minutes int check (between 0 and 1440),
  created_by uuid not null references profiles(id), created_at timestamptz default now(),
  UNIQUE (id, trip_id)
)

suggestions (
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade,
  place_id uuid not null, preferred_day_id uuid, proposed_by uuid not null references profiles(id),
  pitch text check (char_length(pitch) <= 280),
  status text not null default 'open' check (in ('open','scheduled','declined','withdrawn')),
  outcome text,                                 -- "Scheduled Tue · Day 2" / decline reason
  scheduled_item_id uuid, created_at timestamptz default now(), updated_at timestamptz default now(),
  UNIQUE (id, trip_id),
  FK (place_id, trip_id) references places(id, trip_id),
  FK (preferred_day_id, trip_id) references days(id, trip_id)
)

suggestion_votes (
  suggestion_id uuid references suggestions on delete cascade, trip_id uuid not null,
  user_id uuid references profiles(id) on delete cascade, value smallint not null check (value in (-1, 1)),
  created_at timestamptz default now(), PK (suggestion_id, user_id),
  FK (suggestion_id, trip_id) references suggestions(id, trip_id)
)

itinerary_items (
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade,
  day_id uuid not null, place_id uuid,
  title text not null, kind text not null default 'activity' check (in ('activity','food','transport','stay','note')),
  position int not null default 0,              -- order within the day
  duration_minutes int not null default 60 check (between 0 and 1440),
  fixed_start_time time,                        -- optional "must start at" reservation time (local)
  is_fixed boolean not null default false,      -- anchor Plan B may never move/cancel
  indoor boolean not null default false, notes text,
  cost_estimate_minor bigint check (>= 0),
  status text not null default 'confirmed' check (in ('confirmed','cancelled')),
  source text not null default 'manual' check (in ('manual','suggestion','plan_b')),
  source_suggestion_id uuid, source_user_id uuid references profiles(id),  -- credit for fairness
  created_by uuid not null references profiles(id),
  created_at timestamptz default now(), updated_at timestamptz default now(),
  UNIQUE (id, trip_id),
  FK (day_id, trip_id) references days(id, trip_id),
  FK (place_id, trip_id) references places(id, trip_id)
)

itinerary_item_participants (
  item_id uuid references itinerary_items on delete cascade, trip_id uuid not null,
  user_id uuid references profiles(id) on delete cascade,
  status text not null default 'in' check (in ('in','out')), updated_at timestamptz default now(),
  PK (item_id, user_id), FK (item_id, trip_id) references itinerary_items(id, trip_id)
)

member_pace (                                   -- "pace profile": visible to the trip, editable only by owner
  trip_id uuid references trips on delete cascade, user_id uuid references profiles(id) on delete cascade,
  max_walking_minutes int not null default 90 check (between 30 and 360),
  earliest_start time not null default '09:00', latest_end time not null default '22:00',
  energy_profile text not null default 'moderate' check (in ('low','moderate','high')),
  needs_rest_breaks boolean not null default true, notes text, updated_at timestamptz default now(),
  PK (trip_id, user_id)
)
```

Times are **local to the trip timezone**; the schedule is computed by `computeDaySchedule`, never stored as wall-clock timestamps (only bookings store `timestamptz`). Indexes: `itinerary_items (day_id, position) where status='confirmed'`, `suggestions (trip_id, status)`, `suggestion_votes (suggestion_id)`.

### 2.3 Money

```sql
expenses (
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  amount_minor bigint not null check (amount_minor > 0),
  paid_by uuid not null references profiles(id),
  category text not null default 'other' check (in ('food','transport','stay','activity','shopping','other')),
  itinerary_item_id uuid, split_mode text not null default 'equal' check (in ('equal','exact','shares')),
  spent_on date not null default current_date, notes text,
  created_by uuid not null references profiles(id), created_at timestamptz default now(), updated_at timestamptz default now(),
  UNIQUE (id, trip_id), FK (itinerary_item_id, trip_id) references itinerary_items(id, trip_id)
)

expense_participants (                          -- written only by expense RPCs; readable by trip members
  expense_id uuid references expenses on delete cascade, trip_id uuid not null,
  user_id uuid references profiles(id) on delete cascade,
  share_minor bigint not null check (share_minor >= 0), weight numeric check (weight > 0),
  PK (expense_id, user_id), FK (expense_id, trip_id) references expenses(id, trip_id)
)

settlements (                                   -- RPC only for writes
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade,
  from_user uuid not null references profiles(id), to_user uuid not null references profiles(id),
  amount_minor bigint not null check (amount_minor > 0), method text not null default 'other',
  note text, created_by uuid not null references profiles(id), settled_at timestamptz not null default now(),
  check (from_user <> to_user)
)

-- schema "private" — NOT exposed through PostgREST, never added to realtime publication
private.budget_limits (
  trip_id uuid references public.trips on delete cascade, user_id uuid references public.profiles(id) on delete cascade,
  limit_minor bigint not null check (limit_minor > 0), currency text not null,
  alert_threshold_pct int not null default 80 check (between 50 and 100), updated_at timestamptz default now(),
  PK (trip_id, user_id)
)
```

Invariants enforced in `create_expense` / `update_expense` RPCs: amount > 0; `Σ share_minor = amount_minor`; every participant is an active trip member; `paid_by` is the caller unless caller is owner/planner; currency is the trip currency; an item link belongs to the same trip. `delete_expense` allowed for creator or owner/planner. A member who joins after an expense exists is simply not a participant.

### 2.4 Plan B

```sql
plan_proposals (
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade,
  day_id uuid not null, kind text not null check (in ('weather','closure','delay','energy')),
  trigger jsonb not null,                       -- structured trigger + evidence (forecast window, reported delay…)
  summary text not null, rationale jsonb not null,   -- [{code, text, evidence}]
  diff jsonb not null,                          -- human-readable before/after per change
  ops jsonb not null check (jsonb_typeof(ops) = 'array'),        -- machine ops, see below
  before_snapshot jsonb not null,               -- day items + schedule at proposal time
  status text not null default 'open' check (in ('open','approved','rejected','withdrawn','expired')),
  threshold numeric(3,2) not null, eligible_count int not null, required_approvals int not null,
  proposed_by uuid not null references profiles(id), created_at timestamptz default now(),
  expires_at timestamptz not null, decided_at timestamptz, applied_at timestamptz, applied_by uuid references profiles(id),
  UNIQUE (id, trip_id), FK (day_id, trip_id) references days(id, trip_id)
)

proposal_votes (
  proposal_id uuid references plan_proposals on delete cascade, trip_id uuid not null,
  user_id uuid references profiles(id) on delete cascade,
  vote text not null check (vote in ('approve','reject')), comment text,
  created_at timestamptz default now(), PK (proposal_id, user_id),
  FK (proposal_id, trip_id) references plan_proposals(id, trip_id)
)
```

`ops` vocabulary (executed by `apply_plan_proposal`, every target validated to belong to the trip):

| op | fields | effect |
| --- | --- | --- |
| `patch` | `item_id`, `patch {day_id?, position?, duration_minutes?, title?, notes?, fixed_start_time?, indoor?}` | update a flexible item (never `is_fixed` unless `is_fixed=false`) |
| `cancel` | `item_id`, `reason` | set status `cancelled` (keeps history; linked expenses stay and are flagged in UI) |
| `insert` | `item {day_id, place_id, title, kind, position, duration_minutes, indoor, cost_estimate_minor, notes}`, `source_user_id?` | append/replace via new item with `source='plan_b'`; participants auto-added; suggestion (if any) marked scheduled |
| `delay_day` | `day_id`, `minutes` | increase `days.delay_minutes` (start later / transport delay affecting the whole day) |

Deleting is never part of apply: `cancel` keeps the audit trail and fairness recalculates only on confirmed items. `create_plan_proposal` (any active member) supersedes older `open` proposals for the same day, computes `eligible_count` (active members) and `required_approvals = floor(threshold × eligible) + 1`, and stores `expires_at` (client-proposed, server-capped). `vote_plan_proposal` records/updates the caller's vote and, in the same transaction, flips the status to `approved` or `rejected` when the threshold maths says so. `withdraw_plan_proposal` (proposer, planner, owner). `apply_plan_proposal` (any member) requires `status='approved' and applied_at is null`, runs all ops, marks suggestions scheduled, writes `activity_log`, and stamps `applied_at/applied_by`.

### 2.5 Vault, recap, caches, audit

```sql
bookings (
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade,
  kind text not null check (in ('flight','train','bus','ferry','stay','car','restaurant','ticket','other')),
  title text not null, provider text, confirmation_code text,
  visibility text not null default 'group' check (in ('group','private')),
  starts_at timestamptz, ends_at timestamptz, address text, lat double precision, lng double precision, notes text,
  created_by uuid not null references profiles(id), created_at timestamptz default now(), updated_at timestamptz default now(),
  UNIQUE (id, trip_id), check (ends_at is null or starts_at is null or ends_at >= starts_at)
)

booking_files (
  id uuid PK default gen_random_uuid(), booking_id uuid not null references bookings on delete cascade,
  trip_id uuid not null, storage_path text not null unique, file_name text not null, mime_type text not null,
  size_bytes int not null check (size_bytes <= 10485760), uploaded_by uuid not null references profiles(id),
  created_at timestamptz default now(), FK (booking_id, trip_id) references bookings(id, trip_id)
)

recap_photos (
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade,
  itinerary_item_id uuid, storage_path text not null unique, caption text,
  taken_on date, uploaded_by uuid not null references profiles(id), created_at timestamptz default now(),
  FK (itinerary_item_id, trip_id) references itinerary_items(id, trip_id)
)

trip_recaps (                                   -- one per trip
  trip_id uuid PK references trips on delete cascade, title text, story text,
  highlights jsonb not null default '[]', updated_by uuid references profiles(id), updated_at timestamptz default now()
)

travel_legs (                                   -- cache of routed or estimated legs between consecutive items
  id uuid PK default gen_random_uuid(), trip_id uuid not null references trips on delete cascade, day_id uuid not null,
  from_item_id uuid not null references itinerary_items on delete cascade,
  to_item_id uuid not null references itinerary_items on delete cascade,
  mode text not null check (in ('foot','car','bike')), distance_m int not null, duration_s int not null,
  geometry jsonb, source text not null check (in ('ors','estimate')), fetched_at timestamptz default now(),
  UNIQUE (from_item_id, to_item_id, mode), FK (day_id, trip_id) references days(id, trip_id)
)

weather_snapshots (                             -- cache per trip/day, server-filled
  trip_id uuid references trips on delete cascade, date date not null,
  payload jsonb not null, fetched_at timestamptz not null default now(), PK (trip_id, date)
)

activity_log (
  id bigint generated always as identity PK, trip_id uuid not null references trips on delete cascade,
  actor_id uuid references profiles(id), verb text not null, entity_type text not null, entity_id uuid,
  summary text not null, payload jsonb not null default '{}', created_at timestamptz default now()
)
```

Indexes: `bookings (trip_id, starts_at)`, `recap_photos (trip_id)`, `activity_log (trip_id, created_at desc)`, `expenses (trip_id, spent_on)`, `settlements (trip_id)`, `plan_proposals (trip_id, day_id, status)`, `travel_legs (day_id)`.

## 3. RLS policy matrix

`M` = active trip member · `P` = owner or planner on that trip · `O` = owner · `C` = row creator/owner (`auth.uid()`). All others denied by default.

| Table | SELECT | INSERT | UPDATE | DELETE |
| --- | --- | --- | --- | --- |
| `profiles` | self **or** shares a trip with caller (`private.shares_trip_with`) | self (trigger covers signup) | self | — (cascade from auth) |
| `trips` | M | `created_by = auth.uid()` (via `create_trip` RPC) | P | O |
| `trip_members` | M | RPC only (`accept_invite`); owner may add via `add_member` RPC | O (`set_member_role`, last-owner trigger) | self (leave; blocked for last owner) or O |
| `trip_invites` | — (no direct access) | RPC `create_invite` (P) | — | — |
| `days` | M | P | P | P |
| `places` | M | M | C or P | C (if unreferenced) or P |
| `suggestions` | M | M (`proposed_by = auth.uid()`) | C (text fields while open) or P (status, outcome) | C while open, or P |
| `suggestion_votes` | M | C, voter is member, value ±1 | C | C |
| `itinerary_items` | M | P | P | P |
| `itinerary_item_participants` | M | trigger only (or P fixing) | self (`status` only) or P | — |
| `member_pace` | M | self | self | self |
| `expenses` | M | RPC `create_expense` | RPC `update_expense` (C or P) | RPC `delete_expense` (C or P) |
| `expense_participants` | M | RPC only | RPC only | RPC only (cascade) |
| `settlements` | M | RPC `record_settlement` (from = self, or P) | — | RPC `delete_settlement` (C or P) |
| `private.budget_limits` | `user_id = auth.uid()` | RPC `set_my_budget` | RPC `set_my_budget` | RPC `delete_my_budget` |
| `plan_proposals` | M | RPC `create_plan_proposal` (M) | RPC only (vote/withdraw/expire/apply) | — |
| `proposal_votes` | M | RPC `vote_plan_proposal` | RPC `vote_plan_proposal` | — |
| `bookings` | M **and** (group or creator) | C (visibility private must have `created_by = auth.uid()`) | C or P (group only for P) | C or P |
| `booking_files` | `private.can_view_booking(booking_id)` | C and `can_view_booking` | — | C or P |
| `recap_photos` | M | M (`uploaded_by = auth.uid()`) | C or O | C or O |
| `trip_recaps` | M | — | P | — |
| `travel_legs` | M | M (server action, cache) | M | P, or cascade |
| `weather_snapshots` | M | M (server action, cache) | M | — |
| `activity_log` | M | RPC only (`private.log_activity`) | — | — |

Extra checks worth calling out: `suggestion_votes` insert policy includes `private.is_trip_member(trip_id)` and the suggestion must belong to that trip (composite FK); `bookings` private rows are invisible even to owners/planners; `trip_members` has no direct INSERT policy, so the only way in is a valid invite token or being the trip creator.

## 4. RPC catalogue (all `SECURITY DEFINER`, `search_path = ''`, granted to `authenticated`)

| RPC | Caller | Returns |
| --- | --- | --- |
| `create_trip(p_trip jsonb)` | authenticated | `trips` row (creates owner membership, days, default pace, log) |
| `create_invite(p_trip_id, p_role, p_expires_in_hours default 72, p_max_uses default 10)` | owner/planner | `{id, token, expires_at}` — token shown once |
| `revoke_invite(p_invite_id)` | owner/planner | void |
| `get_invite_preview(p_token)` | any authenticated (or anon) | minimal `{trip_name, destination, start_date, end_date, inviter, member_count}` or null |
| `accept_invite(p_token)` | authenticated | `trip_id` (idempotent; respects expiry/uses/revocation) |
| `set_member_role(p_trip_id, p_user_id, p_role)` | owner | void (last-owner guard) |
| `leave_trip(p_trip_id)` | member | void (last-owner guard) |
| `update_trip_settings(p_trip_id, p_patch jsonb)` | owner/planner | `trips` |
| `schedule_suggestion(p_suggestion_id, p_day_id, p_position, p_duration_minutes, p_fixed_start_time)` | owner/planner | `itinerary_items` (credits proposer, marks suggestion scheduled, logs) |
| `set_suggestion_status(p_suggestion_id, p_status, p_outcome)` | owner/planner (or proposer withdraw) | void |
| `reorder_day(p_day_id, p_item_ids uuid[])` | owner/planner | void (rewrites `position`) |
| `create_expense(p_payload jsonb)` / `update_expense(p_expense_id, p_payload jsonb)` / `delete_expense(p_expense_id)` | member (C or P for edit) | `expenses` / void; validates shares |
| `record_settlement(p_trip_id, p_from_user, p_to_user, p_amount_minor, p_method, p_note)` / `delete_settlement(p_id)` | member (from = self unless P) | `settlements` / void |
| `create_plan_proposal(p_payload jsonb)` | member | `plan_proposals` |
| `vote_plan_proposal(p_proposal_id, p_vote)` | member | `{status, approvals, rejections, eligible, required}` |
| `withdraw_plan_proposal(p_proposal_id)` | proposer / P | void |
| `apply_plan_proposal(p_proposal_id)` | member (only if approved, not yet applied) | `{applied_at, created_item_ids}` |
| `expire_plan_proposals(p_trip_id)` | member | void (lazy expiry when the tab loads) |
| `get_my_budget(p_trip_id)` / `set_my_budget(p_trip_id, p_limit_minor, p_alert_threshold_pct)` / `delete_my_budget(p_trip_id)` | self only | budget row for caller / void |
| `log_activity(p_trip_id, p_verb, p_entity_type, p_entity_id, p_summary, p_payload)` | member | void (stamps `actor_id = auth.uid()`) |

## 5. Storage buckets (all private)

| Bucket | Path convention | Limits | Policies |
| --- | --- | --- | --- |
| `booking-files` | `{trip_id}/{booking_id}/{uuid}.{ext}` | 10 MB; `application/pdf`, `image/png`, `image/jpeg`, `image/webp` | SELECT/INSERT/DELETE only when `private.can_view_booking(second folder segment)`; uploader must equal `auth.uid()` via row in `booking_files`. |
| `trip-photos` | `{trip_id}/{uuid}.{ext}` | 10 MB; images | SELECT/INSERT/DELETE when `private.is_trip_member(first folder segment)`; deletes by uploader or owner. |
| `avatars` | `{user_id}/{uuid}.{ext}` | 2 MB; images | public read bucket (avatar URL only); write own folder. |

Uploads go directly from the browser with the user's JWT (Storage RLS applies); downloads use short-lived signed URLs (60 s) created on demand. Buckets are excluded from the service worker cache except explicit "save offline".

## 6. Realtime publication

`supabase_realtime` publication: `trips, trip_members, days, places, suggestions, suggestion_votes, itinerary_items, itinerary_item_participants, member_pace, expenses, expense_participants, settlements, plan_proposals, proposal_votes, bookings, booking_files, recap_photos, trip_recaps, travel_legs, weather_snapshots, activity_log`. **Never** `private.budget_limits`, **never** `trip_invites`. Client subscribes with `postgres_changes` filtered by `trip_id=eq.<id>` on a single channel and invalidates query keys; RLS is evaluated per subscriber.

