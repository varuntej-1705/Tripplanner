-- Quorum Trip Planner: complete idempotent setup (0001 -> 0006)
-- Paste and run this once in Supabase Dashboard -> SQL Editor for project bpgiblgysdeyshbguvec.


-- ============================================================================
-- 0001-identity-and-rooms.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Non-exposed schema for private tables (e.g. budget_limits) and RLS helper functions.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

-- profiles table
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 60),
  avatar_url TEXT,
  accent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Trigger helper kept in non-exposed `private` schema so it is never a public RPC.
CREATE OR REPLACE FUNCTION private.handle_auth_user_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name TEXT;
BEGIN
  v_name := COALESCE(
    NULLIF(left(btrim(split_part(COALESCE(NEW.email, ''), '@', 1)), 60), ''),
    'Traveller'
  );
  INSERT INTO public.profiles (id, display_name, avatar_url, accent)
  VALUES (NEW.id, v_name, NULL, 'persimmon')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.handle_auth_user_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS auth_user_insert_trigger ON auth.users;
CREATE TRIGGER auth_user_insert_trigger
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.handle_auth_user_insert();

-- trips table
CREATE TABLE IF NOT EXISTS public.trips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  destination_name TEXT NOT NULL CHECK (char_length(destination_name) BETWEEN 1 AND 120),
  destination_lat DOUBLE PRECISION CHECK (destination_lat BETWEEN -90 AND 90),
  destination_lng DOUBLE PRECISION CHECK (destination_lng BETWEEN -180 AND 180),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  approval_threshold NUMERIC(3,2) NOT NULL DEFAULT 0.50 CHECK (approval_threshold BETWEEN 0.50 AND 0.90),
  status TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('planning','active','recap','archived')),
  cover TEXT NOT NULL DEFAULT 'persimmon',
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date AND (end_date - start_date) <= 45)
);
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;

-- trip_members table
CREATE TABLE IF NOT EXISTS public.trip_members (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','planner','member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
ALTER TABLE public.trip_members ENABLE ROW LEVEL SECURITY;

-- trip_invites table (no direct table access; accessed only via SECURITY DEFINER RPCs)
CREATE TABLE IF NOT EXISTS public.trip_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('planner','member')),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  expires_at TIMESTAMPTZ NOT NULL,
  max_uses INT NOT NULL DEFAULT 10 CHECK (max_uses BETWEEN 1 AND 100),
  use_count INT NOT NULL DEFAULT 0 CHECK (use_count >= 0 AND use_count <= max_uses),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_invites ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 0002-planning-days-places-suggestions-itinerary-pace.sql
-- ============================================================================

-- days table
CREATE TABLE IF NOT EXISTS public.days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  start_time TIME NOT NULL DEFAULT '09:00',
  delay_minutes INT NOT NULL DEFAULT 0 CHECK (delay_minutes BETWEEN 0 AND 480),
  title TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (trip_id, date),
  UNIQUE (id, trip_id)
);
ALTER TABLE public.days ENABLE ROW LEVEL SECURITY;

-- places table
CREATE TABLE IF NOT EXISTS public.places (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  category TEXT NOT NULL CHECK (category IN ('sight','food','stay','transport','activity','nightlife','nature','other')),
  address TEXT,
  lat DOUBLE PRECISION CHECK (lat IS NULL OR (lat BETWEEN -90 AND 90)),
  lng DOUBLE PRECISION CHECK (lng IS NULL OR (lng BETWEEN -180 AND 180)),
  external_url TEXT,
  notes TEXT,
  indoor BOOLEAN NOT NULL DEFAULT false,
  estimated_cost_minor BIGINT CHECK (estimated_cost_minor IS NULL OR estimated_cost_minor >= 0),
  estimated_duration_minutes INT CHECK (estimated_duration_minutes IS NULL OR (estimated_duration_minutes BETWEEN 0 AND 1440)),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id)
);
ALTER TABLE public.places ENABLE ROW LEVEL SECURITY;

-- suggestions table
CREATE TABLE IF NOT EXISTS public.suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  place_id UUID NOT NULL,
  preferred_day_id UUID,
  proposed_by UUID NOT NULL REFERENCES public.profiles(id),
  pitch TEXT CHECK (pitch IS NULL OR char_length(pitch) <= 280),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','scheduled','declined','withdrawn')),
  outcome TEXT,
  scheduled_item_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id),
  FOREIGN KEY (place_id, trip_id) REFERENCES public.places(id, trip_id) ON DELETE CASCADE,
  FOREIGN KEY (preferred_day_id, trip_id) REFERENCES public.days(id, trip_id) ON DELETE SET NULL (preferred_day_id)
);
ALTER TABLE public.suggestions ENABLE ROW LEVEL SECURITY;

-- suggestion_votes table
CREATE TABLE IF NOT EXISTS public.suggestion_votes (
  suggestion_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  value SMALLINT NOT NULL CHECK (value IN (-1, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (suggestion_id, user_id),
  FOREIGN KEY (suggestion_id, trip_id) REFERENCES public.suggestions(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.suggestion_votes ENABLE ROW LEVEL SECURITY;

-- itinerary_items table
CREATE TABLE IF NOT EXISTS public.itinerary_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  day_id UUID NOT NULL,
  place_id UUID,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  kind TEXT NOT NULL DEFAULT 'activity' CHECK (kind IN ('activity','food','transport','stay','note')),
  position INT NOT NULL DEFAULT 0 CHECK (position >= 0),
  duration_minutes INT NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 0 AND 1440),
  fixed_start_time TIME,
  is_fixed BOOLEAN NOT NULL DEFAULT false,
  indoor BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  cost_estimate_minor BIGINT CHECK (cost_estimate_minor IS NULL OR cost_estimate_minor >= 0),
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','suggestion','plan_b')),
  source_suggestion_id UUID,
  source_user_id UUID REFERENCES public.profiles(id),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id),
  FOREIGN KEY (day_id, trip_id) REFERENCES public.days(id, trip_id) ON DELETE CASCADE,
  FOREIGN KEY (place_id, trip_id) REFERENCES public.places(id, trip_id) ON DELETE SET NULL (place_id)
);
ALTER TABLE public.itinerary_items ENABLE ROW LEVEL SECURITY;

-- itinerary_item_participants table
CREATE TABLE IF NOT EXISTS public.itinerary_item_participants (
  item_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in' CHECK (status IN ('in','out')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, user_id),
  FOREIGN KEY (item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.itinerary_item_participants ENABLE ROW LEVEL SECURITY;

-- member_pace table
CREATE TABLE IF NOT EXISTS public.member_pace (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  max_walking_minutes INT NOT NULL DEFAULT 90 CHECK (max_walking_minutes BETWEEN 30 AND 360),
  earliest_start TIME NOT NULL DEFAULT '09:00',
  latest_end TIME NOT NULL DEFAULT '22:00',
  energy_profile TEXT NOT NULL DEFAULT 'moderate' CHECK (energy_profile IN ('low','moderate','high')),
  needs_rest_breaks BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
ALTER TABLE public.member_pace ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 0003-money-expenses-settlements.sql
-- ============================================================================

-- expenses table
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  paid_by UUID NOT NULL REFERENCES public.profiles(id),
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('food','transport','stay','activity','shopping','other')),
  itinerary_item_id UUID,
  split_mode TEXT NOT NULL DEFAULT 'equal' CHECK (split_mode IN ('equal','exact','shares')),
  spent_on DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id),
  FOREIGN KEY (itinerary_item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE SET NULL (itinerary_item_id)
);
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

-- expense_participants table
CREATE TABLE IF NOT EXISTS public.expense_participants (
  expense_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  share_minor BIGINT NOT NULL CHECK (share_minor >= 0),
  weight NUMERIC CHECK (weight IS NULL OR weight > 0),
  PRIMARY KEY (expense_id, user_id),
  FOREIGN KEY (expense_id, trip_id) REFERENCES public.expenses(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.expense_participants ENABLE ROW LEVEL SECURITY;

-- settlements table
CREATE TABLE IF NOT EXISTS public.settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  from_user UUID NOT NULL REFERENCES public.profiles(id),
  to_user UUID NOT NULL REFERENCES public.profiles(id),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  method TEXT NOT NULL DEFAULT 'other',
  note TEXT,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_user <> to_user)
);
ALTER TABLE public.settlements ENABLE ROW LEVEL SECURITY;

-- private.budget_limits: NOT exposed via PostgREST or Realtime; accessed only by self-scoped RPCs.
CREATE TABLE IF NOT EXISTS private.budget_limits (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  limit_minor BIGINT NOT NULL CHECK (limit_minor > 0),
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  alert_threshold_pct INT NOT NULL DEFAULT 80 CHECK (alert_threshold_pct BETWEEN 50 AND 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
ALTER TABLE private.budget_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.budget_limits FORCE ROW LEVEL SECURITY;

-- ============================================================================
-- 0004-plan-b-proposals-votes.sql
-- ============================================================================

-- plan_proposals table
CREATE TABLE IF NOT EXISTS public.plan_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  day_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('weather','closure','delay','energy')),
  trigger JSONB NOT NULL,
  summary TEXT NOT NULL,
  rationale JSONB NOT NULL DEFAULT '[]'::jsonb,
  diff JSONB NOT NULL DEFAULT '[]'::jsonb,
  ops JSONB NOT NULL CHECK (jsonb_typeof(ops) = 'array'),
  before_snapshot JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected','withdrawn','expired')),
  threshold NUMERIC(3,2) NOT NULL CHECK (threshold BETWEEN 0.50 AND 0.90),
  eligible_count INT NOT NULL CHECK (eligible_count >= 1),
  required_approvals INT NOT NULL CHECK (required_approvals >= 1),
  proposed_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  decided_at TIMESTAMPTZ,
  applied_at TIMESTAMPTZ,
  applied_by UUID REFERENCES public.profiles(id),
  UNIQUE (id, trip_id),
  FOREIGN KEY (day_id, trip_id) REFERENCES public.days(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.plan_proposals ENABLE ROW LEVEL SECURITY;

-- proposal_votes table
CREATE TABLE IF NOT EXISTS public.proposal_votes (
  proposal_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vote TEXT NOT NULL CHECK (vote IN ('approve','reject')),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, user_id),
  FOREIGN KEY (proposal_id, trip_id) REFERENCES public.plan_proposals(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.proposal_votes ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 0005-vault-bookings-recap.sql
-- ============================================================================

-- bookings table
CREATE TABLE IF NOT EXISTS public.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('flight','train','bus','ferry','stay','car','restaurant','ticket','other')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  provider TEXT,
  confirmation_code TEXT,
  visibility TEXT NOT NULL DEFAULT 'group' CHECK (visibility IN ('group','private')),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  address TEXT,
  lat DOUBLE PRECISION CHECK (lat IS NULL OR (lat BETWEEN -90 AND 90)),
  lng DOUBLE PRECISION CHECK (lng IS NULL OR (lng BETWEEN -180 AND 180)),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at)
);
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

-- booking_files table
CREATE TABLE IF NOT EXISTS public.booking_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (booking_id, trip_id) REFERENCES public.bookings(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.booking_files ENABLE ROW LEVEL SECURITY;

-- recap_photos table
CREATE TABLE IF NOT EXISTS public.recap_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  itinerary_item_id UUID,
  storage_path TEXT NOT NULL UNIQUE,
  caption TEXT,
  taken_on DATE,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (itinerary_item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE SET NULL (itinerary_item_id)
);
ALTER TABLE public.recap_photos ENABLE ROW LEVEL SECURITY;

-- trip_recaps table
CREATE TABLE IF NOT EXISTS public.trip_recaps (
  trip_id UUID PRIMARY KEY REFERENCES public.trips(id) ON DELETE CASCADE,
  title TEXT,
  story TEXT,
  highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_recaps ENABLE ROW LEVEL SECURITY;

-- travel_legs table
CREATE TABLE IF NOT EXISTS public.travel_legs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  day_id UUID NOT NULL,
  from_item_id UUID NOT NULL,
  to_item_id UUID NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('foot','car','bike')),
  distance_m INT NOT NULL CHECK (distance_m >= 0),
  duration_s INT NOT NULL CHECK (duration_s >= 0),
  geometry JSONB,
  source TEXT NOT NULL CHECK (source IN ('ors','estimate')),
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (from_item_id, to_item_id, mode),
  FOREIGN KEY (day_id, trip_id) REFERENCES public.days(id, trip_id) ON DELETE CASCADE,
  FOREIGN KEY (from_item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE CASCADE,
  FOREIGN KEY (to_item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.travel_legs ENABLE ROW LEVEL SECURITY;

-- weather_snapshots table
CREATE TABLE IF NOT EXISTS public.weather_snapshots (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  payload JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, date)
);
ALTER TABLE public.weather_snapshots ENABLE ROW LEVEL SECURITY;

-- activity_log table
CREATE TABLE IF NOT EXISTS public.activity_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id),
  verb TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 0006-rls-helpers-policies-and-indexes.sql
-- ============================================================================

-- RLS helper functions (all in non-exposed `private` schema, SECURITY DEFINER, empty search_path).
-- Every check is bound directly to `(select auth.uid())` so callers cannot probe other users.

CREATE OR REPLACE FUNCTION private.is_trip_member(p_trip uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.trip_members tm
    WHERE tm.trip_id = p_trip
      AND tm.user_id = (SELECT auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION private.has_trip_role(p_trip uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.trip_members tm
    WHERE tm.trip_id = p_trip
      AND tm.user_id = (SELECT auth.uid())
      AND tm.role = ANY (p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION private.shares_trip_with(p_other_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.trip_members me
    JOIN public.trip_members other ON other.trip_id = me.trip_id
    WHERE me.user_id = (SELECT auth.uid())
      AND other.user_id = p_other_user
  );
$$;

CREATE OR REPLACE FUNCTION private.can_view_booking(p_booking uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.bookings b
    JOIN public.trip_members tm
      ON tm.trip_id = b.trip_id
     AND tm.user_id = (SELECT auth.uid())
    WHERE b.id = p_booking
      AND (b.visibility = 'group' OR b.created_by = (SELECT auth.uid()))
  );
$$;

-- Trigger helpers
CREATE OR REPLACE FUNCTION private.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.enforce_last_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (TG_OP = 'DELETE' AND OLD.role = 'owner')
     OR (TG_OP = 'UPDATE' AND OLD.role = 'owner' AND NEW.role <> 'owner') THEN
    -- Allow cascade deletion when the parent trip itself is being deleted.
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.trips WHERE id = OLD.trip_id) THEN
      RETURN OLD;
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM public.trip_members
      WHERE trip_id = OLD.trip_id
        AND role = 'owner'
        AND user_id <> OLD.user_id
    ) THEN
      RAISE EXCEPTION 'Every trip must keep at least one owner.';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.add_item_participants()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.itinerary_item_participants (item_id, trip_id, user_id, status)
  SELECT NEW.id, NEW.trip_id, tm.user_id, 'in'
  FROM public.trip_members tm
  WHERE tm.trip_id = NEW.trip_id
  ON CONFLICT (item_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- Grant usage on private schema only so authenticated RLS policies can invoke helper functions.
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

REVOKE ALL ON FUNCTION private.is_trip_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_trip_role(uuid, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.shares_trip_with(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_view_booking(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.touch_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.enforce_last_owner() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.add_item_participants() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION private.is_trip_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_trip_role(uuid, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION private.shares_trip_with(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_view_booking(uuid) TO authenticated;

-- Attach triggers
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles', 'trips', 'days', 'places', 'suggestions',
    'itinerary_items', 'itinerary_item_participants', 'member_pace',
    'expenses', 'bookings', 'trip_recaps'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_updated_at ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_touch_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at()',
      t
    );
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_touch_updated_at ON private.budget_limits;
CREATE TRIGGER trg_touch_updated_at
  BEFORE UPDATE ON private.budget_limits
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_enforce_last_owner ON public.trip_members;
CREATE TRIGGER trg_enforce_last_owner
  BEFORE UPDATE OR DELETE ON public.trip_members
  FOR EACH ROW EXECUTE FUNCTION private.enforce_last_owner();

DROP TRIGGER IF EXISTS trg_add_item_participants ON public.itinerary_items;
CREATE TRIGGER trg_add_item_participants
  AFTER INSERT ON public.itinerary_items
  FOR EACH ROW EXECUTE FUNCTION private.add_item_participants();

-- Explicit least-privilege grants (never expose trip_invites or private.budget_limits directly)
REVOKE ALL ON TABLE public.trip_invites FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE private.budget_limits FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trips TO authenticated;
GRANT SELECT, DELETE ON public.trip_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.days, public.places, public.suggestions,
  public.suggestion_votes, public.itinerary_items, public.member_pace,
  public.bookings, public.recap_photos TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.itinerary_item_participants, public.travel_legs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.weather_snapshots TO authenticated;
GRANT SELECT ON public.expenses, public.expense_participants, public.settlements,
  public.plan_proposals, public.proposal_votes, public.activity_log TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.booking_files TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.trip_recaps TO authenticated;

-- ── RLS Policies (all scoped with TO authenticated + (select auth.uid())) ───

-- profiles
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT private.shares_trip_with(id)));
DROP POLICY IF EXISTS profiles_insert ON public.profiles;
CREATE POLICY profiles_insert ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()));
DROP POLICY IF EXISTS profiles_update ON public.profiles;
CREATE POLICY profiles_update ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

-- trips
DROP POLICY IF EXISTS trips_select ON public.trips;
CREATE POLICY trips_select ON public.trips FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(id)));
DROP POLICY IF EXISTS trips_insert ON public.trips;
CREATE POLICY trips_insert ON public.trips FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS trips_update ON public.trips;
CREATE POLICY trips_update ON public.trips FOR UPDATE TO authenticated
  USING ((SELECT private.has_trip_role(id, ARRAY['owner','planner'])))
  WITH CHECK ((SELECT private.has_trip_role(id, ARRAY['owner','planner'])));
DROP POLICY IF EXISTS trips_delete ON public.trips;
CREATE POLICY trips_delete ON public.trips FOR DELETE TO authenticated
  USING ((SELECT private.has_trip_role(id, ARRAY['owner'])));

-- trip_members (writes go through RPCs; members can leave, owners can remove)
DROP POLICY IF EXISTS trip_members_select ON public.trip_members;
CREATE POLICY trip_members_select ON public.trip_members FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS trip_members_delete ON public.trip_members;
CREATE POLICY trip_members_delete ON public.trip_members FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner'])));

-- days
DROP POLICY IF EXISTS days_select ON public.days;
CREATE POLICY days_select ON public.days FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS days_insert ON public.days;
CREATE POLICY days_insert ON public.days FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));
DROP POLICY IF EXISTS days_update ON public.days;
CREATE POLICY days_update ON public.days FOR UPDATE TO authenticated
  USING ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])))
  WITH CHECK ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));
DROP POLICY IF EXISTS days_delete ON public.days;
CREATE POLICY days_delete ON public.days FOR DELETE TO authenticated
  USING ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));

-- places
DROP POLICY IF EXISTS places_select ON public.places;
CREATE POLICY places_select ON public.places FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS places_insert ON public.places;
CREATE POLICY places_insert ON public.places FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS places_update ON public.places;
CREATE POLICY places_update ON public.places FOR UPDATE TO authenticated
  USING (created_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])))
  WITH CHECK (created_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));
DROP POLICY IF EXISTS places_delete ON public.places;
CREATE POLICY places_delete ON public.places FOR DELETE TO authenticated
  USING (created_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));

-- suggestions
DROP POLICY IF EXISTS suggestions_select ON public.suggestions;
CREATE POLICY suggestions_select ON public.suggestions FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS suggestions_insert ON public.suggestions;
CREATE POLICY suggestions_insert ON public.suggestions FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND proposed_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS suggestions_update ON public.suggestions;
CREATE POLICY suggestions_update ON public.suggestions FOR UPDATE TO authenticated
  USING (
    (proposed_by = (SELECT auth.uid()) AND status = 'open')
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner']))
  )
  WITH CHECK (
    (proposed_by = (SELECT auth.uid()) AND status IN ('open', 'withdrawn'))
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner']))
  );
DROP POLICY IF EXISTS suggestions_delete ON public.suggestions;
CREATE POLICY suggestions_delete ON public.suggestions FOR DELETE TO authenticated
  USING (
    (proposed_by = (SELECT auth.uid()) AND status = 'open')
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner']))
  );

-- suggestion_votes
DROP POLICY IF EXISTS suggestion_votes_select ON public.suggestion_votes;
CREATE POLICY suggestion_votes_select ON public.suggestion_votes FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS suggestion_votes_insert ON public.suggestion_votes;
CREATE POLICY suggestion_votes_insert ON public.suggestion_votes FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS suggestion_votes_update ON public.suggestion_votes;
CREATE POLICY suggestion_votes_update ON public.suggestion_votes FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)))
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS suggestion_votes_delete ON public.suggestion_votes;
CREATE POLICY suggestion_votes_delete ON public.suggestion_votes FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)));

-- itinerary_items
DROP POLICY IF EXISTS itinerary_items_select ON public.itinerary_items;
CREATE POLICY itinerary_items_select ON public.itinerary_items FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS itinerary_items_insert ON public.itinerary_items;
CREATE POLICY itinerary_items_insert ON public.itinerary_items FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));
DROP POLICY IF EXISTS itinerary_items_update ON public.itinerary_items;
CREATE POLICY itinerary_items_update ON public.itinerary_items FOR UPDATE TO authenticated
  USING ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])))
  WITH CHECK ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));
DROP POLICY IF EXISTS itinerary_items_delete ON public.itinerary_items;
CREATE POLICY itinerary_items_delete ON public.itinerary_items FOR DELETE TO authenticated
  USING ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));

-- itinerary_item_participants
DROP POLICY IF EXISTS item_participants_select ON public.itinerary_item_participants;
CREATE POLICY item_participants_select ON public.itinerary_item_participants FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS item_participants_insert ON public.itinerary_item_participants;
CREATE POLICY item_participants_insert ON public.itinerary_item_participants FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));
DROP POLICY IF EXISTS item_participants_update ON public.itinerary_item_participants;
CREATE POLICY item_participants_update ON public.itinerary_item_participants FOR UPDATE TO authenticated
  USING (
    (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)))
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner']))
  )
  WITH CHECK (
    (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)))
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner']))
  );

-- member_pace
DROP POLICY IF EXISTS member_pace_select ON public.member_pace;
CREATE POLICY member_pace_select ON public.member_pace FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS member_pace_insert ON public.member_pace;
CREATE POLICY member_pace_insert ON public.member_pace FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS member_pace_update ON public.member_pace;
CREATE POLICY member_pace_update ON public.member_pace FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)))
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS member_pace_delete ON public.member_pace;
CREATE POLICY member_pace_delete ON public.member_pace FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)));

-- Read-only shared tables (writes performed strictly via RPCs)
DROP POLICY IF EXISTS expenses_select ON public.expenses;
CREATE POLICY expenses_select ON public.expenses FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS expense_participants_select ON public.expense_participants;
CREATE POLICY expense_participants_select ON public.expense_participants FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS settlements_select ON public.settlements;
CREATE POLICY settlements_select ON public.settlements FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS plan_proposals_select ON public.plan_proposals;
CREATE POLICY plan_proposals_select ON public.plan_proposals FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS proposal_votes_select ON public.proposal_votes;
CREATE POLICY proposal_votes_select ON public.proposal_votes FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS activity_log_select ON public.activity_log;
CREATE POLICY activity_log_select ON public.activity_log FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

-- private.budget_limits (defense in depth: caller can only read/write their own row)
DROP POLICY IF EXISTS budget_limits_self_select ON private.budget_limits;
CREATE POLICY budget_limits_self_select ON private.budget_limits FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS budget_limits_self_insert ON private.budget_limits;
CREATE POLICY budget_limits_self_insert ON private.budget_limits FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS budget_limits_self_update ON private.budget_limits;
CREATE POLICY budget_limits_self_update ON private.budget_limits FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS budget_limits_self_delete ON private.budget_limits;
CREATE POLICY budget_limits_self_delete ON private.budget_limits FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- bookings (private rows remain invisible even to owners/planners)
DROP POLICY IF EXISTS bookings_select ON public.bookings;
CREATE POLICY bookings_select ON public.bookings FOR SELECT TO authenticated
  USING (
    (SELECT private.is_trip_member(trip_id))
    AND (visibility = 'group' OR created_by = (SELECT auth.uid()))
  );
DROP POLICY IF EXISTS bookings_insert ON public.bookings;
CREATE POLICY bookings_insert ON public.bookings FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS bookings_update ON public.bookings;
CREATE POLICY bookings_update ON public.bookings FOR UPDATE TO authenticated
  USING (
    created_by = (SELECT auth.uid())
    OR (visibility = 'group' AND (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])))
  )
  WITH CHECK (
    created_by = (SELECT auth.uid())
    OR (visibility = 'group' AND (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])))
  );
DROP POLICY IF EXISTS bookings_delete ON public.bookings;
CREATE POLICY bookings_delete ON public.bookings FOR DELETE TO authenticated
  USING (
    created_by = (SELECT auth.uid())
    OR (visibility = 'group' AND (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])))
  );

-- booking_files
DROP POLICY IF EXISTS booking_files_select ON public.booking_files;
CREATE POLICY booking_files_select ON public.booking_files FOR SELECT TO authenticated
  USING ((SELECT private.can_view_booking(booking_id)));
DROP POLICY IF EXISTS booking_files_insert ON public.booking_files;
CREATE POLICY booking_files_insert ON public.booking_files FOR INSERT TO authenticated
  WITH CHECK (uploaded_by = (SELECT auth.uid()) AND (SELECT private.can_view_booking(booking_id)));
DROP POLICY IF EXISTS booking_files_delete ON public.booking_files;
CREATE POLICY booking_files_delete ON public.booking_files FOR DELETE TO authenticated
  USING (
    uploaded_by = (SELECT auth.uid())
    OR (
      (SELECT private.can_view_booking(booking_id))
      AND (SELECT private.has_trip_role(trip_id, ARRAY['owner','planner']))
    )
  );

-- recap_photos
DROP POLICY IF EXISTS recap_photos_select ON public.recap_photos;
CREATE POLICY recap_photos_select ON public.recap_photos FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS recap_photos_insert ON public.recap_photos;
CREATE POLICY recap_photos_insert ON public.recap_photos FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND uploaded_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS recap_photos_update ON public.recap_photos;
CREATE POLICY recap_photos_update ON public.recap_photos FOR UPDATE TO authenticated
  USING (uploaded_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner'])))
  WITH CHECK (uploaded_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner'])));
DROP POLICY IF EXISTS recap_photos_delete ON public.recap_photos;
CREATE POLICY recap_photos_delete ON public.recap_photos FOR DELETE TO authenticated
  USING (uploaded_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner'])));

-- trip_recaps
DROP POLICY IF EXISTS trip_recaps_select ON public.trip_recaps;
CREATE POLICY trip_recaps_select ON public.trip_recaps FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS trip_recaps_insert ON public.trip_recaps;
CREATE POLICY trip_recaps_insert ON public.trip_recaps FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));
DROP POLICY IF EXISTS trip_recaps_update ON public.trip_recaps;
CREATE POLICY trip_recaps_update ON public.trip_recaps FOR UPDATE TO authenticated
  USING ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])))
  WITH CHECK ((SELECT private.has_trip_role(trip_id, ARRAY['owner','planner'])));

-- travel_legs & weather_snapshots (caches)
DROP POLICY IF EXISTS travel_legs_select ON public.travel_legs;
CREATE POLICY travel_legs_select ON public.travel_legs FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS travel_legs_insert ON public.travel_legs;
CREATE POLICY travel_legs_insert ON public.travel_legs FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS travel_legs_update ON public.travel_legs;
CREATE POLICY travel_legs_update ON public.travel_legs FOR UPDATE TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)))
  WITH CHECK ((SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS weather_snapshots_select ON public.weather_snapshots;
CREATE POLICY weather_snapshots_select ON public.weather_snapshots FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS weather_snapshots_insert ON public.weather_snapshots;
CREATE POLICY weather_snapshots_insert ON public.weather_snapshots FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)));
DROP POLICY IF EXISTS weather_snapshots_update ON public.weather_snapshots;
CREATE POLICY weather_snapshots_update ON public.weather_snapshots FOR UPDATE TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)))
  WITH CHECK ((SELECT private.is_trip_member(trip_id)));

-- ── Indexes for foreign keys, cascades, and RLS lookups ─────────────────────

CREATE INDEX IF NOT EXISTS trip_members_user_id_idx ON public.trip_members (user_id);
CREATE INDEX IF NOT EXISTS trips_created_by_idx ON public.trips (created_by);
CREATE INDEX IF NOT EXISTS trip_invites_trip_id_idx ON public.trip_invites (trip_id);
CREATE INDEX IF NOT EXISTS places_trip_id_idx ON public.places (trip_id);
CREATE INDEX IF NOT EXISTS places_created_by_idx ON public.places (created_by);
CREATE INDEX IF NOT EXISTS suggestions_trip_status_idx ON public.suggestions (trip_id, status);
CREATE INDEX IF NOT EXISTS suggestions_place_id_idx ON public.suggestions (place_id);
CREATE INDEX IF NOT EXISTS suggestions_proposed_by_idx ON public.suggestions (proposed_by);
CREATE INDEX IF NOT EXISTS suggestion_votes_trip_id_idx ON public.suggestion_votes (trip_id);
CREATE INDEX IF NOT EXISTS suggestion_votes_user_id_idx ON public.suggestion_votes (user_id);
CREATE INDEX IF NOT EXISTS itinerary_items_trip_id_idx ON public.itinerary_items (trip_id);
CREATE INDEX IF NOT EXISTS itinerary_items_day_pos_idx ON public.itinerary_items (day_id, position) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS itinerary_items_place_id_idx ON public.itinerary_items (place_id);
CREATE INDEX IF NOT EXISTS item_participants_trip_id_idx ON public.itinerary_item_participants (trip_id);
CREATE INDEX IF NOT EXISTS item_participants_user_id_idx ON public.itinerary_item_participants (user_id);
CREATE INDEX IF NOT EXISTS member_pace_user_id_idx ON public.member_pace (user_id);
CREATE INDEX IF NOT EXISTS expenses_trip_spent_idx ON public.expenses (trip_id, spent_on);
CREATE INDEX IF NOT EXISTS expenses_paid_by_idx ON public.expenses (paid_by);
CREATE INDEX IF NOT EXISTS expenses_item_id_idx ON public.expenses (itinerary_item_id);
CREATE INDEX IF NOT EXISTS expense_participants_trip_id_idx ON public.expense_participants (trip_id);
CREATE INDEX IF NOT EXISTS expense_participants_user_id_idx ON public.expense_participants (user_id);
CREATE INDEX IF NOT EXISTS settlements_trip_id_idx ON public.settlements (trip_id);
CREATE INDEX IF NOT EXISTS settlements_from_user_idx ON public.settlements (from_user);
CREATE INDEX IF NOT EXISTS settlements_to_user_idx ON public.settlements (to_user);
CREATE INDEX IF NOT EXISTS plan_proposals_trip_day_status_idx ON public.plan_proposals (trip_id, day_id, status);
CREATE INDEX IF NOT EXISTS proposal_votes_trip_id_idx ON public.proposal_votes (trip_id);
CREATE INDEX IF NOT EXISTS bookings_trip_starts_idx ON public.bookings (trip_id, starts_at);
CREATE INDEX IF NOT EXISTS bookings_created_by_idx ON public.bookings (created_by);
CREATE INDEX IF NOT EXISTS booking_files_booking_id_idx ON public.booking_files (booking_id);
CREATE INDEX IF NOT EXISTS booking_files_trip_id_idx ON public.booking_files (trip_id);
CREATE INDEX IF NOT EXISTS recap_photos_trip_id_idx ON public.recap_photos (trip_id);
CREATE INDEX IF NOT EXISTS recap_photos_item_id_idx ON public.recap_photos (itinerary_item_id);
CREATE INDEX IF NOT EXISTS travel_legs_day_id_idx ON public.travel_legs (day_id);
CREATE INDEX IF NOT EXISTS travel_legs_trip_id_idx ON public.travel_legs (trip_id);
CREATE INDEX IF NOT EXISTS activity_log_trip_created_idx ON public.activity_log (trip_id, created_at DESC);

-- Backfill profiles for users who signed up before the auth trigger was installed.
INSERT INTO public.profiles (id, display_name, avatar_url, accent)
SELECT
  u.id,
  COALESCE(
    NULLIF(left(btrim(COALESCE(u.raw_user_meta_data->>'display_name', u.raw_user_meta_data->>'full_name', '')), 60), ''),
    NULLIF(left(btrim(split_part(COALESCE(u.email, ''), '@', 1)), 60), ''),
    'Traveller'
  ),
  NULLIF(u.raw_user_meta_data->>'avatar_url', ''),
  'persimmon'
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- ── Core SECURITY DEFINER RPCs (strict auth.uid() checks) ───────────────────

CREATE OR REPLACE FUNCTION public.create_trip(p_trip jsonb)
RETURNS public.trips
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_name TEXT;
  v_dest TEXT;
  v_lat DOUBLE PRECISION;
  v_lng DOUBLE PRECISION;
  v_tz TEXT;
  v_start DATE;
  v_end DATE;
  v_currency TEXT;
  v_threshold NUMERIC(3,2);
  v_cover TEXT;
  v_trip public.trips;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;

  -- Ensure a profile row exists if the user signed up before the trigger ran.
  INSERT INTO public.profiles (id, display_name, avatar_url, accent)
  SELECT
    u.id,
    COALESCE(
      NULLIF(left(btrim(COALESCE(u.raw_user_meta_data->>'display_name', u.raw_user_meta_data->>'full_name', '')), 60), ''),
      NULLIF(left(btrim(split_part(COALESCE(u.email, ''), '@', 1)), 60), ''),
      'Traveller'
    ),
    NULLIF(u.raw_user_meta_data->>'avatar_url', ''),
    'persimmon'
  FROM auth.users u
  WHERE u.id = v_uid
  ON CONFLICT (id) DO NOTHING;

  v_name := btrim(COALESCE(p_trip->>'name', ''));
  v_dest := btrim(COALESCE(p_trip->>'destinationName', p_trip->>'destination_name', ''));
  v_lat := NULLIF(COALESCE(p_trip->>'destinationLat', p_trip->>'destination_lat', ''), '')::double precision;
  v_lng := NULLIF(COALESCE(p_trip->>'destinationLng', p_trip->>'destination_lng', ''), '')::double precision;
  v_tz := COALESCE(NULLIF(btrim(p_trip->>'timezone'), ''), 'Asia/Kolkata');
  v_start := COALESCE(p_trip->>'startDate', p_trip->>'start_date')::date;
  v_end := COALESCE(p_trip->>'endDate', p_trip->>'end_date')::date;
  v_currency := upper(COALESCE(NULLIF(btrim(p_trip->>'currency'), ''), 'INR'));
  v_threshold := COALESCE(NULLIF(COALESCE(p_trip->>'approvalThreshold', p_trip->>'approval_threshold', ''), '')::numeric(3,2), 0.50);
  v_cover := COALESCE(NULLIF(btrim(p_trip->>'cover'), ''), 'persimmon');

  IF char_length(v_name) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION 'Trip name must be between 2 and 80 characters.';
  END IF;
  IF char_length(v_dest) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Destination name must be between 2 and 120 characters.';
  END IF;
  IF v_end < v_start OR (v_end - v_start) > 45 THEN
    RAISE EXCEPTION 'Trips must span between 1 and 46 inclusive days.';
  END IF;

  INSERT INTO public.trips (
    name, destination_name, destination_lat, destination_lng, timezone,
    start_date, end_date, currency, approval_threshold, cover, created_by
  ) VALUES (
    v_name, v_dest, v_lat, v_lng, v_tz,
    v_start, v_end, v_currency, v_threshold, v_cover, v_uid
  )
  RETURNING * INTO v_trip;

  INSERT INTO public.trip_members (trip_id, user_id, role)
  VALUES (v_trip.id, v_uid, 'owner');

  INSERT INTO public.member_pace (trip_id, user_id)
  VALUES (v_trip.id, v_uid)
  ON CONFLICT (trip_id, user_id) DO NOTHING;

  INSERT INTO public.days (trip_id, date)
  SELECT v_trip.id, gs::date
  FROM generate_series(v_start, v_end, interval '1 day') AS gs;

  INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
  VALUES (v_trip.id, v_uid, 'created', 'trip', v_trip.id, 'Created ' || v_trip.name);

  RETURN v_trip;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_member_role(p_trip_id uuid, p_user_id uuid, p_role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.has_trip_role(p_trip_id, ARRAY['owner'])) THEN
    RAISE EXCEPTION 'Only trip owners can change member roles.';
  END IF;
  IF p_role NOT IN ('owner','planner','member') THEN
    RAISE EXCEPTION 'Invalid role.';
  END IF;
  UPDATE public.trip_members
  SET role = p_role
  WHERE trip_id = p_trip_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found on this trip.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_trip(p_trip_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  DELETE FROM public.trip_members
  WHERE trip_id = p_trip_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You are not a member of this trip.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_budget(p_trip_id uuid)
RETURNS TABLE (trip_id uuid, user_id uuid, limit_minor bigint, currency text, alert_threshold_pct int, updated_at timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT b.trip_id, b.user_id, b.limit_minor, b.currency, b.alert_threshold_pct, b.updated_at
  FROM private.budget_limits b
  WHERE b.trip_id = p_trip_id
    AND b.user_id = (SELECT auth.uid())
    AND (SELECT private.is_trip_member(p_trip_id));
$$;

CREATE OR REPLACE FUNCTION public.set_my_budget(
  p_trip_id uuid,
  p_limit_minor bigint,
  p_currency text,
  p_alert_threshold_pct int DEFAULT 80
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT (SELECT private.is_trip_member(p_trip_id)) THEN
    RAISE EXCEPTION 'Join this trip to set a private budget.';
  END IF;
  INSERT INTO private.budget_limits (trip_id, user_id, limit_minor, currency, alert_threshold_pct)
  VALUES (p_trip_id, v_uid, p_limit_minor, upper(btrim(p_currency)), p_alert_threshold_pct)
  ON CONFLICT (trip_id, user_id) DO UPDATE
    SET limit_minor = EXCLUDED.limit_minor,
        currency = EXCLUDED.currency,
        alert_threshold_pct = EXCLUDED.alert_threshold_pct,
        updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_my_budget(p_trip_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  DELETE FROM private.budget_limits
  WHERE trip_id = p_trip_id AND user_id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.create_trip(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_member_role(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leave_trip(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_budget(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_budget(uuid, bigint, text, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_my_budget(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_trip(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_member_role(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_trip(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_budget(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_budget(uuid, bigint, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_budget(uuid) TO authenticated;

-- Tell PostgREST to reload its schema cache immediately so new tables & RPCs are visible.
NOTIFY pgrst, 'reload schema';
