-- Quorum Trip Planner: complete idempotent setup (0001 -> 0007)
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

-- ============================================================================
-- 0007-trip-rooms-join-codes-and-friends.sql
-- ============================================================================

-- 0007: Trip rooms with 8-character join codes, join requests, saved friends,
-- trip invitations, and private contact/phone protection.
--
-- Security invariants:
--   1. Every table (public & private) has Row Level Security enabled.
--   2. Invite codes live ONLY in `private.trip_join_codes` (never on `public.trips`).
--   3. Phone numbers live ONLY in `private.profile_contacts` (never on `public.profiles`)
--      and are returned to friends ONLY when `show_phone = true`.
--   4. Failed join-code attempts are logged in `private.join_code_attempts` and
--      rate-limited server-side (5 wrong attempts per 10 minutes per user or IP hash).
--   5. `public.profiles` only exposes yourself, trip mates, friends, pending trip
--      applicants (to the trip owner), and pending invitation counterparties.
--   6. Every SECURITY DEFINER RPC uses `SET search_path = ''`, checks `(SELECT auth.uid())`,
--      revokes EXECUTE from PUBLIC & anon, and grants EXECUTE only to authenticated.

-- ── 1. Extend public.profiles with non-sensitive travel preferences ─────────

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS home_city TEXT,
  ADD COLUMN IF NOT EXISTS food_preference TEXT NOT NULL DEFAULT 'any',
  ADD COLUMN IF NOT EXISTS travel_interests TEXT[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_home_city_len_chk'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_home_city_len_chk
      CHECK (home_city IS NULL OR char_length(home_city) <= 80);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_food_preference_chk'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_food_preference_chk
      CHECK (food_preference IN ('any', 'veg', 'non_veg', 'vegan', 'jain', 'eggetarian', 'halal'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_travel_interests_len_chk'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_travel_interests_len_chk
      CHECK (cardinality(travel_interests) <= 8);
  END IF;
END $$;

-- ── 2. Private tables (zero direct API access) ──────────────────────────────

CREATE TABLE IF NOT EXISTS private.profile_contacts (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  phone_number TEXT CHECK (phone_number IS NULL OR char_length(phone_number) <= 24),
  show_phone BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE private.profile_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.profile_contacts FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS private.trip_join_codes (
  trip_id UUID PRIMARY KEY REFERENCES public.trips(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  code_hash TEXT NOT NULL UNIQUE,
  enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE private.trip_join_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.trip_join_codes FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS private.join_code_attempts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  ip_hash TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE private.join_code_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.join_code_attempts FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE private.profile_contacts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE private.trip_join_codes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE private.join_code_attempts FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS profile_contacts_self_select ON private.profile_contacts;
CREATE POLICY profile_contacts_self_select ON private.profile_contacts FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS profile_contacts_self_insert ON private.profile_contacts;
CREATE POLICY profile_contacts_self_insert ON private.profile_contacts FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS profile_contacts_self_update ON private.profile_contacts;
CREATE POLICY profile_contacts_self_update ON private.profile_contacts FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS profile_contacts_self_delete ON private.profile_contacts;
CREATE POLICY profile_contacts_self_delete ON private.profile_contacts FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- ── 3. Public room & social tables (RLS enabled) ────────────────────────────

CREATE TABLE IF NOT EXISTS public.join_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.join_requests ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS join_requests_pending_uniq
  ON public.join_requests (trip_id, user_id)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (requester_id <> addressee_id)
);
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_uniq
  ON public.friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));

CREATE TABLE IF NOT EXISTS public.invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  inviter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invitee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ,
  CHECK (inviter_id <> invitee_id)
);
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS invitations_pending_uniq
  ON public.invitations (trip_id, invitee_id)
  WHERE status = 'pending';

-- Foreign key & lookup indexes
CREATE INDEX IF NOT EXISTS join_requests_trip_status_idx ON public.join_requests (trip_id, status);
CREATE INDEX IF NOT EXISTS join_requests_user_id_idx ON public.join_requests (user_id);
CREATE INDEX IF NOT EXISTS join_requests_reviewed_by_idx ON public.join_requests (reviewed_by);
CREATE INDEX IF NOT EXISTS friendships_requester_idx ON public.friendships (requester_id, status);
CREATE INDEX IF NOT EXISTS friendships_addressee_idx ON public.friendships (addressee_id, status);
CREATE INDEX IF NOT EXISTS invitations_trip_status_idx ON public.invitations (trip_id, status);
CREATE INDEX IF NOT EXISTS invitations_inviter_idx ON public.invitations (inviter_id);
CREATE INDEX IF NOT EXISTS invitations_invitee_status_idx ON public.invitations (invitee_id, status);
CREATE INDEX IF NOT EXISTS join_code_attempts_user_time_idx ON private.join_code_attempts (user_id, attempted_at DESC);
CREATE INDEX IF NOT EXISTS join_code_attempts_ip_time_idx ON private.join_code_attempts (ip_hash, attempted_at DESC);

-- Triggers
DROP TRIGGER IF EXISTS trg_touch_updated_at ON private.profile_contacts;
CREATE TRIGGER trg_touch_updated_at
  BEFORE UPDATE ON private.profile_contacts
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_touch_updated_at ON private.trip_join_codes;
CREATE TRIGGER trg_touch_updated_at
  BEFORE UPDATE ON private.trip_join_codes
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_touch_updated_at ON public.friendships;
CREATE TRIGGER trg_touch_updated_at
  BEFORE UPDATE ON public.friendships
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

-- Read-only table grants (all mutations happen via SECURITY DEFINER RPCs below)
REVOKE ALL ON TABLE public.join_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.friendships FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.invitations FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.join_requests TO authenticated;
GRANT SELECT ON TABLE public.friendships TO authenticated;
GRANT SELECT ON TABLE public.invitations TO authenticated;

-- ── 4. Private helper functions ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.generate_join_code()
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_alphabet CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes BYTEA := pg_catalog.sha256(
    pg_catalog.convert_to(pg_catalog.gen_random_uuid()::text || pg_catalog.clock_timestamp()::text, 'UTF8')
  );
  v_code TEXT := '';
  v_i INT;
BEGIN
  FOR v_i IN 0..7 LOOP
    v_code := v_code || pg_catalog.substr(v_alphabet, (pg_catalog.get_byte(v_bytes, v_i) % 32) + 1, 1);
  END LOOP;
  RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION private.hash_join_code(p_code TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(upper(btrim(COALESCE(p_code, ''))), 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION private.ensure_trip_join_code(p_trip_id UUID, p_regenerate BOOLEAN DEFAULT false)
RETURNS TABLE (code TEXT, enabled BOOLEAN, updated_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing private.trip_join_codes;
  v_code TEXT;
  v_hash TEXT;
  v_tries INT := 0;
BEGIN
  IF NOT p_regenerate THEN
    SELECT * INTO v_existing FROM private.trip_join_codes WHERE trip_id = p_trip_id;
    IF FOUND THEN
      RETURN QUERY SELECT v_existing.code, v_existing.enabled, v_existing.updated_at;
      RETURN;
    END IF;
  END IF;

  LOOP
    v_tries := v_tries + 1;
    IF v_tries > 32 THEN
      RAISE EXCEPTION 'Could not generate a unique join code. Please try again.';
    END IF;
    v_code := private.generate_join_code();
    v_hash := private.hash_join_code(v_code);
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM private.trip_join_codes c WHERE c.code = v_code OR c.code_hash = v_hash
    );
  END LOOP;

  INSERT INTO private.trip_join_codes (trip_id, code, code_hash, enabled)
  VALUES (p_trip_id, v_code, v_hash, true)
  ON CONFLICT (trip_id) DO UPDATE
    SET code = EXCLUDED.code,
        code_hash = EXCLUDED.code_hash,
        enabled = true,
        updated_at = pg_catalog.now()
  RETURNING * INTO v_existing;

  RETURN QUERY SELECT v_existing.code, v_existing.enabled, v_existing.updated_at;
END;
$$;

CREATE OR REPLACE FUNCTION private.has_friendship_with(p_other_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.friendships f
    WHERE (f.requester_id = (SELECT auth.uid()) AND f.addressee_id = p_other_user)
       OR (f.addressee_id = (SELECT auth.uid()) AND f.requester_id = p_other_user)
  );
$$;

CREATE OR REPLACE FUNCTION private.is_accepted_friend(p_other_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.friendships f
    WHERE f.status = 'accepted'
      AND (
        (f.requester_id = (SELECT auth.uid()) AND f.addressee_id = p_other_user)
        OR (f.addressee_id = (SELECT auth.uid()) AND f.requester_id = p_other_user)
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.is_pending_applicant_for_my_owned_trip(p_other_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.join_requests jr
    JOIN public.trip_members tm
      ON tm.trip_id = jr.trip_id
     AND tm.user_id = (SELECT auth.uid())
     AND tm.role = 'owner'
    WHERE jr.user_id = p_other_user
      AND jr.status = 'pending'
  );
$$;

CREATE OR REPLACE FUNCTION private.has_invitation_with(p_other_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.invitations i
    WHERE (i.inviter_id = (SELECT auth.uid()) AND i.invitee_id = p_other_user)
       OR (i.invitee_id = (SELECT auth.uid()) AND i.inviter_id = p_other_user)
  );
$$;

REVOKE ALL ON FUNCTION private.generate_join_code() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.hash_join_code(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ensure_trip_join_code(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.has_friendship_with(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_accepted_friend(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_pending_applicant_for_my_owned_trip(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_invitation_with(UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.has_friendship_with(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_accepted_friend(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_pending_applicant_for_my_owned_trip(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_invitation_with(UUID) TO authenticated;

-- ── 5. RLS policies ─────────────────────────────────────────────────────────

DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (SELECT private.shares_trip_with(id))
    OR (SELECT private.has_friendship_with(id))
    OR (SELECT private.is_pending_applicant_for_my_owned_trip(id))
    OR (SELECT private.has_invitation_with(id))
  );

DROP POLICY IF EXISTS join_requests_select ON public.join_requests;
CREATE POLICY join_requests_select ON public.join_requests FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner']))
  );

DROP POLICY IF EXISTS friendships_select ON public.friendships;
CREATE POLICY friendships_select ON public.friendships FOR SELECT TO authenticated
  USING (
    requester_id = (SELECT auth.uid())
    OR addressee_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS invitations_select ON public.invitations;
CREATE POLICY invitations_select ON public.invitations FOR SELECT TO authenticated
  USING (
    invitee_id = (SELECT auth.uid())
    OR inviter_id = (SELECT auth.uid())
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner']))
  );

-- ── 6. Update create_trip to generate a unique 8-character join code ────────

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
      NULLIF(left(btrim(split_part(COALESCE(u.email, ''), '@', 1)), 60), ''),
      'Traveller'
    ),
    NULL,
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
  FROM pg_catalog.generate_series(v_start, v_end, interval '1 day') AS gs;

  PERFORM private.ensure_trip_join_code(v_trip.id, false);

  INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
  VALUES (v_trip.id, v_uid, 'created', 'trip', v_trip.id, 'Created ' || v_trip.name);

  RETURN v_trip;
END;
$$;

-- Backfill join codes for existing trips created before migration 0007.
DO $$
DECLARE
  v_trip_id UUID;
BEGIN
  FOR v_trip_id IN
    SELECT t.id
    FROM public.trips t
    LEFT JOIN private.trip_join_codes c ON c.trip_id = t.id
    WHERE c.trip_id IS NULL
  LOOP
    PERFORM private.ensure_trip_join_code(v_trip_id, false);
  END LOOP;
END $$;

-- ── 7. Join code & join request RPCs ────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_trip_join_code(p_trip_id UUID)
RETURNS TABLE (trip_id UUID, code TEXT, enabled BOOLEAN, updated_at TIMESTAMPTZ)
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
  IF NOT (SELECT private.has_trip_role(p_trip_id, ARRAY['owner'])) THEN
    RAISE EXCEPTION 'Only the trip admin can view the join code.';
  END IF;
  RETURN QUERY
    SELECT p_trip_id, ec.code, ec.enabled, ec.updated_at
    FROM private.ensure_trip_join_code(p_trip_id, false) ec;
END;
$$;

CREATE OR REPLACE FUNCTION public.regenerate_trip_join_code(p_trip_id UUID)
RETURNS TABLE (trip_id UUID, code TEXT, enabled BOOLEAN, updated_at TIMESTAMPTZ)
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
  IF NOT (SELECT private.has_trip_role(p_trip_id, ARRAY['owner'])) THEN
    RAISE EXCEPTION 'Only the trip admin can regenerate the join code.';
  END IF;
  INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
  VALUES (p_trip_id, v_uid, 'rotated_code', 'trip', p_trip_id, 'Regenerated the trip join code');
  RETURN QUERY
    SELECT p_trip_id, ec.code, ec.enabled, ec.updated_at
    FROM private.ensure_trip_join_code(p_trip_id, true) ec;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_trip_join_code_enabled(p_trip_id UUID, p_enabled BOOLEAN)
RETURNS TABLE (trip_id UUID, code TEXT, enabled BOOLEAN, updated_at TIMESTAMPTZ)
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
  IF NOT (SELECT private.has_trip_role(p_trip_id, ARRAY['owner'])) THEN
    RAISE EXCEPTION 'Only the trip admin can change join code settings.';
  END IF;
  PERFORM private.ensure_trip_join_code(p_trip_id, false);
  UPDATE private.trip_join_codes c
  SET enabled = p_enabled, updated_at = pg_catalog.now()
  WHERE c.trip_id = p_trip_id;
  RETURN QUERY
    SELECT c.trip_id, c.code, c.enabled, c.updated_at
    FROM private.trip_join_codes c
    WHERE c.trip_id = p_trip_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_join_by_code(p_code TEXT, p_ip_hash TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_code TEXT := upper(btrim(COALESCE(p_code, '')));
  v_hash TEXT;
  v_window TIMESTAMPTZ := pg_catalog.now() - interval '10 minutes';
  v_user_failures INT;
  v_ip_failures INT := 0;
  v_match private.trip_join_codes;
  v_trip public.trips;
  v_req public.join_requests;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;

  -- Prune stale attempts opportunistically.
  DELETE FROM private.join_code_attempts WHERE attempted_at < pg_catalog.now() - interval '1 day';

  SELECT count(*) INTO v_user_failures
  FROM private.join_code_attempts a
  WHERE a.user_id = v_uid AND a.attempted_at >= v_window;

  IF p_ip_hash IS NOT NULL AND char_length(p_ip_hash) > 0 THEN
    SELECT count(*) INTO v_ip_failures
    FROM private.join_code_attempts a
    WHERE a.ip_hash = p_ip_hash AND a.attempted_at >= v_window;
  END IF;

  IF v_user_failures >= 5 OR v_ip_failures >= 10 THEN
    RAISE EXCEPTION 'Too many wrong attempts. Please wait 10 minutes before trying again.';
  END IF;

  IF v_code !~ '^[A-HJ-NP-Z2-9]{8}$' THEN
    INSERT INTO private.join_code_attempts (user_id, ip_hash) VALUES (v_uid, NULLIF(p_ip_hash, ''));
    RAISE EXCEPTION 'Invalid or disabled join code.';
  END IF;

  v_hash := private.hash_join_code(v_code);
  SELECT * INTO v_match
  FROM private.trip_join_codes c
  WHERE c.code_hash = v_hash AND c.enabled = true;

  IF NOT FOUND THEN
    INSERT INTO private.join_code_attempts (user_id, ip_hash) VALUES (v_uid, NULLIF(p_ip_hash, ''));
    RAISE EXCEPTION 'Invalid or disabled join code.';
  END IF;

  SELECT * INTO v_trip FROM public.trips WHERE id = v_match.trip_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or disabled join code.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.trip_members tm
    WHERE tm.trip_id = v_match.trip_id AND tm.user_id = v_uid
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'already_member',
      'tripId', v_trip.id,
      'tripName', v_trip.name,
      'destinationName', v_trip.destination_name
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.join_requests jr
    WHERE jr.trip_id = v_match.trip_id AND jr.user_id = v_uid AND jr.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'You already have a pending request for this trip. Wait for the admin to approve it.';
  END IF;

  -- Clear recent failures for this user on a valid code match.
  DELETE FROM private.join_code_attempts WHERE user_id = v_uid;

  INSERT INTO public.join_requests (trip_id, user_id, status)
  VALUES (v_match.trip_id, v_uid, 'pending')
  RETURNING * INTO v_req;

  RETURN pg_catalog.jsonb_build_object(
    'status', 'requested',
    'requestId', v_req.id,
    'tripId', v_trip.id,
    'tripName', v_trip.name,
    'destinationName', v_trip.destination_name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.review_join_request(p_request_id UUID, p_decision TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_req public.join_requests;
  v_name TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF p_decision NOT IN ('approve', 'decline') THEN
    RAISE EXCEPTION 'Invalid decision.';
  END IF;

  SELECT * INTO v_req FROM public.join_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Join request not found.';
  END IF;
  IF NOT (SELECT private.has_trip_role(v_req.trip_id, ARRAY['owner'])) THEN
    RAISE EXCEPTION 'Only the trip admin can review join requests.';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This join request has already been handled.';
  END IF;

  SELECT display_name INTO v_name FROM public.profiles WHERE id = v_req.user_id;

  IF p_decision = 'approve' THEN
    UPDATE public.join_requests
    SET status = 'approved', reviewed_by = v_uid, reviewed_at = pg_catalog.now()
    WHERE id = p_request_id;

    INSERT INTO public.trip_members (trip_id, user_id, role)
    VALUES (v_req.trip_id, v_req.user_id, 'member')
    ON CONFLICT (trip_id, user_id) DO NOTHING;

    INSERT INTO public.member_pace (trip_id, user_id)
    VALUES (v_req.trip_id, v_req.user_id)
    ON CONFLICT (trip_id, user_id) DO NOTHING;

    INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
    VALUES (
      v_req.trip_id, v_uid, 'approved_join', 'member', v_req.user_id,
      'Approved ' || COALESCE(split_part(v_name, ' ', 1), 'a traveller') || ' to join the trip'
    );
  ELSE
    UPDATE public.join_requests
    SET status = 'declined', reviewed_by = v_uid, reviewed_at = pg_catalog.now()
    WHERE id = p_request_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object('status', p_decision, 'tripId', v_req.trip_id);
END;
$$;

-- ── 8. Profile, Friends & Trip Invitation RPCs ──────────────────────────────

CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_build_object(
    'id', p.id,
    'displayName', p.display_name,
    'avatarUrl', p.avatar_url,
    'accent', p.accent,
    'homeCity', p.home_city,
    'foodPreference', p.food_preference,
    'travelInterests', pg_catalog.to_jsonb(p.travel_interests),
    'phoneNumber', c.phone_number,
    'showPhone', COALESCE(c.show_phone, false)
  )
  FROM public.profiles p
  LEFT JOIN private.profile_contacts c ON c.user_id = p.id
  WHERE p.id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.update_my_profile(
  p_display_name TEXT DEFAULT NULL,
  p_avatar_url TEXT DEFAULT NULL,
  p_accent TEXT DEFAULT NULL,
  p_home_city TEXT DEFAULT NULL,
  p_food_preference TEXT DEFAULT NULL,
  p_travel_interests TEXT[] DEFAULT NULL,
  p_phone_number TEXT DEFAULT NULL,
  p_show_phone BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_name TEXT;
  v_avatar TEXT;
  v_city TEXT;
  v_food TEXT;
  v_interests TEXT[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;

  IF p_display_name IS NOT NULL THEN
    v_name := btrim(p_display_name);
    IF char_length(v_name) NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'Name must be between 1 and 60 characters.';
    END IF;
    UPDATE public.profiles SET display_name = v_name WHERE id = v_uid;
  END IF;

  IF p_avatar_url IS NOT NULL THEN
    v_avatar := NULLIF(btrim(p_avatar_url), '');
    IF v_avatar IS NOT NULL AND v_avatar !~ '^https?://' THEN
      RAISE EXCEPTION 'Photo URL must start with http:// or https://.';
    END IF;
    UPDATE public.profiles SET avatar_url = v_avatar WHERE id = v_uid;
  END IF;

  IF p_accent IS NOT NULL THEN
    IF p_accent NOT IN ('persimmon', 'cobalt', 'lime', 'sky', 'sun', 'ink') THEN
      RAISE EXCEPTION 'Pick one of the profile colours.';
    END IF;
    UPDATE public.profiles SET accent = p_accent WHERE id = v_uid;
  END IF;

  IF p_home_city IS NOT NULL THEN
    v_city := NULLIF(left(btrim(p_home_city), 80), '');
    UPDATE public.profiles SET home_city = v_city WHERE id = v_uid;
  END IF;

  IF p_food_preference IS NOT NULL THEN
    v_food := btrim(p_food_preference);
    IF v_food NOT IN ('any', 'veg', 'non_veg', 'vegan', 'jain', 'eggetarian', 'halal') THEN
      RAISE EXCEPTION 'Invalid food preference.';
    END IF;
    UPDATE public.profiles SET food_preference = v_food WHERE id = v_uid;
  END IF;

  IF p_travel_interests IS NOT NULL THEN
    SELECT COALESCE(pg_catalog.array_agg(DISTINCT left(btrim(x), 30)), '{}'::TEXT[])
      INTO v_interests
    FROM pg_catalog.unnest(p_travel_interests) AS x
    WHERE btrim(COALESCE(x, '')) <> '';
    IF pg_catalog.cardinality(v_interests) > 8 THEN
      RAISE EXCEPTION 'Choose up to 8 travel interests.';
    END IF;
    UPDATE public.profiles SET travel_interests = v_interests WHERE id = v_uid;
  END IF;

  IF p_phone_number IS NOT NULL OR p_show_phone IS NOT NULL THEN
    INSERT INTO private.profile_contacts (user_id, phone_number, show_phone)
    VALUES (
      v_uid,
      CASE WHEN p_phone_number IS NULL THEN NULL ELSE NULLIF(left(btrim(p_phone_number), 24), '') END,
      COALESCE(p_show_phone, false)
    )
    ON CONFLICT (user_id) DO UPDATE
      SET phone_number = CASE WHEN p_phone_number IS NULL THEN private.profile_contacts.phone_number ELSE NULLIF(left(btrim(p_phone_number), 24), '') END,
          show_phone = CASE WHEN p_show_phone IS NULL THEN private.profile_contacts.show_phone ELSE p_show_phone END,
          updated_at = pg_catalog.now();
  END IF;

  RETURN public.get_my_profile();
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_my_profile()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_sole_owned INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;

  SELECT count(*) INTO v_sole_owned
  FROM public.trip_members tm
  WHERE tm.user_id = v_uid
    AND tm.role = 'owner'
    AND NOT EXISTS (
      SELECT 1 FROM public.trip_members other
      WHERE other.trip_id = tm.trip_id
        AND other.role = 'owner'
        AND other.user_id <> v_uid
    );

  IF v_sole_owned > 0 THEN
    RAISE EXCEPTION 'You are the only admin on one or more trips. Transfer admin role or delete those trips first.';
  END IF;

  DELETE FROM private.profile_contacts WHERE user_id = v_uid;
  DELETE FROM private.budget_limits WHERE user_id = v_uid;
  DELETE FROM private.join_code_attempts WHERE user_id = v_uid;
  DELETE FROM public.friendships WHERE requester_id = v_uid OR addressee_id = v_uid;
  DELETE FROM public.invitations WHERE inviter_id = v_uid OR invitee_id = v_uid;
  DELETE FROM public.join_requests WHERE user_id = v_uid;
  DELETE FROM public.trip_members WHERE user_id = v_uid;

  BEGIN
    DELETE FROM public.profiles WHERE id = v_uid;
  EXCEPTION WHEN foreign_key_violation THEN
    -- Preserve shared trip history FKs while clearing all personal profile fields.
    UPDATE public.profiles
    SET display_name = 'Deleted traveller',
        avatar_url = NULL,
        accent = 'ink',
        home_city = NULL,
        food_preference = 'any',
        travel_interests = '{}'
    WHERE id = v_uid;
  END;
END;
$$;

CREATE OR REPLACE FUNCTION public.send_friend_request(p_target_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_existing public.friendships;
  v_row public.friendships;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF p_target_user_id IS NULL OR p_target_user_id = v_uid THEN
    RAISE EXCEPTION 'You cannot send a friend request to yourself.';
  END IF;
  IF NOT (SELECT private.shares_trip_with(p_target_user_id)) THEN
    RAISE EXCEPTION 'You can send friend requests only after joining the same trip.';
  END IF;

  SELECT * INTO v_existing
  FROM public.friendships f
  WHERE (f.requester_id = v_uid AND f.addressee_id = p_target_user_id)
     OR (f.addressee_id = v_uid AND f.requester_id = p_target_user_id)
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.status = 'accepted' THEN
      RAISE EXCEPTION 'You are already friends.';
    ELSIF v_existing.status = 'pending' THEN
      RAISE EXCEPTION 'A friend request is already pending between you two.';
    END IF;
    UPDATE public.friendships
    SET requester_id = v_uid,
        addressee_id = p_target_user_id,
        status = 'pending',
        updated_at = pg_catalog.now()
    WHERE id = v_existing.id
    RETURNING * INTO v_row;
  ELSE
    INSERT INTO public.friendships (requester_id, addressee_id, status)
    VALUES (v_uid, p_target_user_id, 'pending')
    RETURNING * INTO v_row;
  END IF;

  RETURN pg_catalog.jsonb_build_object('id', v_row.id, 'status', v_row.status);
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_friend_request(p_friendship_id UUID, p_action TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_row public.friendships;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF p_action NOT IN ('accept', 'decline', 'cancel', 'remove') THEN
    RAISE EXCEPTION 'Invalid friend action.';
  END IF;

  SELECT * INTO v_row FROM public.friendships WHERE id = p_friendship_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Friend request not found.';
  END IF;
  IF v_row.requester_id <> v_uid AND v_row.addressee_id <> v_uid THEN
    RAISE EXCEPTION 'You do not have permission to update this friend request.';
  END IF;

  IF p_action = 'accept' THEN
    IF v_row.addressee_id <> v_uid OR v_row.status <> 'pending' THEN
      RAISE EXCEPTION 'Only the recipient can accept a pending friend request.';
    END IF;
    UPDATE public.friendships SET status = 'accepted', updated_at = pg_catalog.now() WHERE id = p_friendship_id;
    RETURN pg_catalog.jsonb_build_object('id', p_friendship_id, 'status', 'accepted');
  ELSIF p_action = 'decline' THEN
    IF v_row.addressee_id <> v_uid OR v_row.status <> 'pending' THEN
      RAISE EXCEPTION 'Only the recipient can decline a pending friend request.';
    END IF;
    UPDATE public.friendships SET status = 'declined', updated_at = pg_catalog.now() WHERE id = p_friendship_id;
    RETURN pg_catalog.jsonb_build_object('id', p_friendship_id, 'status', 'declined');
  ELSIF p_action = 'cancel' THEN
    IF v_row.requester_id <> v_uid OR v_row.status <> 'pending' THEN
      RAISE EXCEPTION 'Only the sender can cancel a pending friend request.';
    END IF;
    DELETE FROM public.friendships WHERE id = p_friendship_id;
    RETURN pg_catalog.jsonb_build_object('id', p_friendship_id, 'status', 'cancelled');
  ELSE
    DELETE FROM public.friendships WHERE id = p_friendship_id;
    RETURN pg_catalog.jsonb_build_object('id', p_friendship_id, 'status', 'removed');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_friend_to_trip(p_trip_id UUID, p_friend_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_inv public.invitations;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF NOT (SELECT private.is_trip_member(p_trip_id)) THEN
    RAISE EXCEPTION 'Join this trip before inviting friends to it.';
  END IF;
  IF p_friend_user_id = v_uid THEN
    RAISE EXCEPTION 'You are already on this trip.';
  END IF;
  IF NOT (SELECT private.is_accepted_friend(p_friend_user_id)) THEN
    RAISE EXCEPTION 'You can send direct invitations only to saved friends.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.trip_members tm
    WHERE tm.trip_id = p_trip_id AND tm.user_id = p_friend_user_id
  ) THEN
    RAISE EXCEPTION 'This friend is already in the trip.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.invitations i
    WHERE i.trip_id = p_trip_id AND i.invitee_id = p_friend_user_id AND i.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'An invitation is already waiting for this friend.';
  END IF;

  INSERT INTO public.invitations (trip_id, inviter_id, invitee_id, status)
  VALUES (p_trip_id, v_uid, p_friend_user_id, 'pending')
  RETURNING * INTO v_inv;

  RETURN pg_catalog.jsonb_build_object('id', v_inv.id, 'tripId', v_inv.trip_id, 'status', v_inv.status);
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_trip_invitation(p_invitation_id UUID, p_action TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_inv public.invitations;
  v_name TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF p_action NOT IN ('accept', 'decline') THEN
    RAISE EXCEPTION 'Invalid invitation response.';
  END IF;

  SELECT * INTO v_inv FROM public.invitations WHERE id = p_invitation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found.';
  END IF;
  IF v_inv.invitee_id <> v_uid THEN
    RAISE EXCEPTION 'Only the invited friend can respond to this invitation.';
  END IF;
  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'This invitation has already been answered.';
  END IF;

  IF p_action = 'accept' THEN
    UPDATE public.invitations
    SET status = 'accepted', responded_at = pg_catalog.now()
    WHERE id = p_invitation_id;

    INSERT INTO public.trip_members (trip_id, user_id, role)
    VALUES (v_inv.trip_id, v_uid, 'member')
    ON CONFLICT (trip_id, user_id) DO NOTHING;

    INSERT INTO public.member_pace (trip_id, user_id)
    VALUES (v_inv.trip_id, v_uid)
    ON CONFLICT (trip_id, user_id) DO NOTHING;

    SELECT display_name INTO v_name FROM public.profiles WHERE id = v_uid;
    INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
    VALUES (
      v_inv.trip_id, v_uid, 'joined_invite', 'member', v_uid,
      COALESCE(split_part(v_name, ' ', 1), 'A friend') || ' joined from an invitation'
    );
  ELSE
    UPDATE public.invitations
    SET status = 'declined', responded_at = pg_catalog.now()
    WHERE id = p_invitation_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object('status', p_action, 'tripId', v_inv.trip_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_friends_directory()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_friends JSONB;
  v_incoming_req JSONB;
  v_outgoing_req JSONB;
  v_incoming_inv JSONB;
  v_trip_mates JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'friendshipId', f.id,
      'userId', p.id,
      'displayName', p.display_name,
      'avatarUrl', p.avatar_url,
      'accent', p.accent,
      'homeCity', p.home_city,
      'foodPreference', p.food_preference,
      'travelInterests', pg_catalog.to_jsonb(p.travel_interests),
      'phoneNumber', CASE WHEN COALESCE(c.show_phone, false) THEN c.phone_number ELSE NULL END,
      'showPhone', COALESCE(c.show_phone, false),
      'sharedTrips', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', t.id,
            'name', t.name,
            'destinationName', t.destination_name,
            'startDate', t.start_date,
            'endDate', t.end_date
          ) ORDER BY t.start_date DESC
        )
        FROM public.trip_members tm_me
        JOIN public.trip_members tm_other ON tm_other.trip_id = tm_me.trip_id
        JOIN public.trips t ON t.id = tm_me.trip_id
        WHERE tm_me.user_id = v_uid
          AND tm_other.user_id = p.id
      ), '[]'::jsonb)
    ) ORDER BY p.display_name
  ), '[]'::jsonb)
  INTO v_friends
  FROM public.friendships f
  JOIN public.profiles p
    ON p.id = CASE WHEN f.requester_id = v_uid THEN f.addressee_id ELSE f.requester_id END
  LEFT JOIN private.profile_contacts c ON c.user_id = p.id
  WHERE f.status = 'accepted'
    AND (f.requester_id = v_uid OR f.addressee_id = v_uid);

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', f.id,
      'requesterId', f.requester_id,
      'addresseeId', f.addressee_id,
      'status', f.status,
      'createdAt', f.created_at,
      'user', pg_catalog.jsonb_build_object(
        'id', p.id,
        'displayName', p.display_name,
        'avatarUrl', p.avatar_url,
        'accent', p.accent,
        'homeCity', p.home_city,
        'foodPreference', p.food_preference,
        'travelInterests', pg_catalog.to_jsonb(p.travel_interests)
      )
    ) ORDER BY f.created_at DESC
  ), '[]'::jsonb)
  INTO v_incoming_req
  FROM public.friendships f
  JOIN public.profiles p ON p.id = f.requester_id
  WHERE f.addressee_id = v_uid AND f.status = 'pending';

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', f.id,
      'requesterId', f.requester_id,
      'addresseeId', f.addressee_id,
      'status', f.status,
      'createdAt', f.created_at,
      'user', pg_catalog.jsonb_build_object(
        'id', p.id,
        'displayName', p.display_name,
        'avatarUrl', p.avatar_url,
        'accent', p.accent,
        'homeCity', p.home_city,
        'foodPreference', p.food_preference,
        'travelInterests', pg_catalog.to_jsonb(p.travel_interests)
      )
    ) ORDER BY f.created_at DESC
  ), '[]'::jsonb)
  INTO v_outgoing_req
  FROM public.friendships f
  JOIN public.profiles p ON p.id = f.addressee_id
  WHERE f.requester_id = v_uid AND f.status = 'pending';

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', i.id,
      'tripId', i.trip_id,
      'tripName', t.name,
      'destinationName', t.destination_name,
      'startDate', t.start_date,
      'endDate', t.end_date,
      'inviterId', i.inviter_id,
      'inviterName', p.display_name,
      'inviterAccent', p.accent,
      'status', i.status,
      'createdAt', i.created_at
    ) ORDER BY i.created_at DESC
  ), '[]'::jsonb)
  INTO v_incoming_inv
  FROM public.invitations i
  JOIN public.trips t ON t.id = i.trip_id
  JOIN public.profiles p ON p.id = i.inviter_id
  WHERE i.invitee_id = v_uid AND i.status = 'pending';

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'userId', mate.id,
      'displayName', mate.display_name,
      'avatarUrl', mate.avatar_url,
      'accent', mate.accent,
      'homeCity', mate.home_city,
      'sharedTripCount', mate.shared_count,
      'latestTripName', mate.latest_trip_name
    ) ORDER BY mate.display_name
  ), '[]'::jsonb)
  INTO v_trip_mates
  FROM (
    SELECT
      p.id,
      p.display_name,
      p.avatar_url,
      p.accent,
      p.home_city,
      count(DISTINCT tm_me.trip_id)::int AS shared_count,
      (pg_catalog.array_agg(t.name ORDER BY t.start_date DESC))[1] AS latest_trip_name
    FROM public.trip_members tm_me
    JOIN public.trip_members tm_other ON tm_other.trip_id = tm_me.trip_id
    JOIN public.trips t ON t.id = tm_me.trip_id
    JOIN public.profiles p ON p.id = tm_other.user_id
    WHERE tm_me.user_id = v_uid
      AND tm_other.user_id <> v_uid
      AND NOT EXISTS (
        SELECT 1 FROM public.friendships f
        WHERE f.status IN ('pending', 'accepted')
          AND (
            (f.requester_id = v_uid AND f.addressee_id = p.id)
            OR (f.addressee_id = v_uid AND f.requester_id = p.id)
          )
      )
    GROUP BY p.id, p.display_name, p.avatar_url, p.accent, p.home_city
  ) mate;

  RETURN pg_catalog.jsonb_build_object(
    'friends', v_friends,
    'incomingRequests', v_incoming_req,
    'outgoingRequests', v_outgoing_req,
    'incomingInvitations', v_incoming_inv,
    'tripMates', v_trip_mates
  );
END;
$$;

-- Revoke public/anon execution on every new RPC and grant strictly to authenticated.
REVOKE ALL ON FUNCTION public.get_trip_join_code(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.regenerate_trip_join_code(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_trip_join_code_enabled(UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_join_by_code(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_join_request(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_profile() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_my_profile() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.send_friend_request(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_friend_request(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.invite_friend_to_trip(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_trip_invitation(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_friends_directory() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_trip_join_code(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.regenerate_trip_join_code(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_trip_join_code_enabled(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_join_by_code(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_join_request(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_friend_request(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_friend_request(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.invite_friend_to_trip(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_trip_invitation(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_friends_directory() TO authenticated;

-- ── 9. Live updates via Supabase Realtime ───────────────────────────────────

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['trip_members', 'join_requests', 'friendships', 'invitations'] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END $$;

-- Reload PostgREST schema cache so new tables, columns and RPCs appear immediately.
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- 0008-upi-settle-up.sql
-- ============================================================================

-- 0008: UPI settle-up, receiver-confirmed settlements, anti-spam reminders,
-- and expense CRUD RPCs.
--
-- Security invariants:
--   1. Every table (public & private) has Row Level Security enabled.
--   2. UPI IDs live ONLY in `private.user_upi` (never on `public.profiles` or `public.trips`).
--      They are returned ONLY to the owner or to trip members whose live net balance
--      is negative while the payee's live net balance is positive on the same trip.
--   3. We NEVER ask for or store UPI PINs, bank account numbers, IFSC codes, or card details.
--   4. Only `status = 'confirmed'` settlements reduce balances. Pending and rejected
--      payments remain visible in history without altering balances.
--   5. Only the payee (`to_user`) can confirm or reject a pending settlement.
--   6. Settlement reminders enforce a strict 24-hour cooldown per (trip, payer, payee).

-- ── 1. Extend public.settlements for confirmation workflow ──────────────────

ALTER TABLE public.settlements
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'confirmed',
  ADD COLUMN IF NOT EXISTS upi_ref TEXT,
  ADD COLUMN IF NOT EXISTS confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'settlements_status_chk'
      AND conrelid = 'public.settlements'::regclass
  ) THEN
    ALTER TABLE public.settlements
      ADD CONSTRAINT settlements_status_chk
      CHECK (status IN ('pending', 'confirmed', 'rejected'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'settlements_upi_ref_len_chk'
      AND conrelid = 'public.settlements'::regclass
  ) THEN
    ALTER TABLE public.settlements
      ADD CONSTRAINT settlements_upi_ref_len_chk
      CHECK (upi_ref IS NULL OR char_length(upi_ref) <= 36);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'settlements_rejection_reason_len_chk'
      AND conrelid = 'public.settlements'::regclass
  ) THEN
    ALTER TABLE public.settlements
      ADD CONSTRAINT settlements_rejection_reason_len_chk
      CHECK (rejection_reason IS NULL OR char_length(rejection_reason) <= 160);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS settlements_trip_status_idx ON public.settlements (trip_id, status);
CREATE INDEX IF NOT EXISTS settlements_confirmed_by_idx ON public.settlements (confirmed_by);

-- ── 2. Private UPI ID table (zero direct API access) ────────────────────────

CREATE TABLE IF NOT EXISTS private.user_upi (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  upi_id TEXT NOT NULL CHECK (upi_id ~ '^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9.-]{1,32}$'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE private.user_upi ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.user_upi FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE private.user_upi FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS user_upi_self_select ON private.user_upi;
CREATE POLICY user_upi_self_select ON private.user_upi FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS user_upi_self_insert ON private.user_upi;
CREATE POLICY user_upi_self_insert ON private.user_upi FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS user_upi_self_update ON private.user_upi;
CREATE POLICY user_upi_self_update ON private.user_upi FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS user_upi_self_delete ON private.user_upi;
CREATE POLICY user_upi_self_delete ON private.user_upi FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP TRIGGER IF EXISTS trg_touch_updated_at ON private.user_upi;
CREATE TRIGGER trg_touch_updated_at
  BEFORE UPDATE ON private.user_upi
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

-- ── 3. Settlement reminders table (RLS enabled, read-only direct grants) ───

CREATE TABLE IF NOT EXISTS public.settlement_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  from_user UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  to_user UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_user <> to_user)
);
ALTER TABLE public.settlement_reminders ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS settlement_reminders_lookup_idx
  ON public.settlement_reminders (trip_id, from_user, to_user, created_at DESC);
CREATE INDEX IF NOT EXISTS settlement_reminders_from_user_idx
  ON public.settlement_reminders (from_user);
CREATE INDEX IF NOT EXISTS settlement_reminders_to_user_idx
  ON public.settlement_reminders (to_user);

REVOKE ALL ON TABLE public.settlement_reminders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.settlement_reminders TO authenticated;

DROP POLICY IF EXISTS settlement_reminders_select ON public.settlement_reminders;
CREATE POLICY settlement_reminders_select ON public.settlement_reminders FOR SELECT TO authenticated
  USING (
    (from_user = (SELECT auth.uid()) OR to_user = (SELECT auth.uid()))
    AND (SELECT private.is_trip_member(trip_id))
  );

-- ── 4. Private live-balance helper (confirmed settlements only) ─────────────

CREATE OR REPLACE FUNCTION private.member_net_balance(p_trip_id UUID, p_user_id UUID)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (
    COALESCE((SELECT sum(e.amount_minor) FROM public.expenses e WHERE e.trip_id = p_trip_id AND e.paid_by = p_user_id), 0)
    - COALESCE((SELECT sum(ep.share_minor) FROM public.expense_participants ep WHERE ep.trip_id = p_trip_id AND ep.user_id = p_user_id), 0)
    + COALESCE((SELECT sum(s.amount_minor) FROM public.settlements s WHERE s.trip_id = p_trip_id AND s.from_user = p_user_id AND s.status = 'confirmed'), 0)
    - COALESCE((SELECT sum(s.amount_minor) FROM public.settlements s WHERE s.trip_id = p_trip_id AND s.to_user = p_user_id AND s.status = 'confirmed'), 0)
  )::BIGINT;
$$;
REVOKE ALL ON FUNCTION private.member_net_balance(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- ── 5. UPI ID RPCs (strict ownership & debtor-only visibility) ──────────────

CREATE OR REPLACE FUNCTION public.get_my_upi_id()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_build_object(
    'upiId', u.upi_id,
    'updatedAt', u.updated_at
  )
  FROM private.user_upi u
  WHERE u.user_id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.save_my_upi_id(p_upi_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_upi TEXT := lower(btrim(COALESCE(p_upi_id, '')));
  v_row private.user_upi;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF v_upi !~ '^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,32}$' THEN
    RAISE EXCEPTION 'Enter a valid UPI ID like name@okaxis or name@ybl. Never enter a PIN or bank number.';
  END IF;

  INSERT INTO private.user_upi (user_id, upi_id)
  VALUES (v_uid, v_upi)
  ON CONFLICT (user_id) DO UPDATE
    SET upi_id = EXCLUDED.upi_id,
        updated_at = pg_catalog.now()
  RETURNING * INTO v_row;

  RETURN pg_catalog.jsonb_build_object('upiId', v_row.upi_id, 'updatedAt', v_row.updated_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_my_upi_id()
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
  DELETE FROM private.user_upi WHERE user_id = v_uid;
END;
$$;

-- Returns payee UPI ID ONLY to trip members who currently owe money while the payee is owed money.
CREATE OR REPLACE FUNCTION public.get_payee_upi_for_trip(p_trip_id UUID, p_payee_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_caller_net BIGINT;
  v_payee_net BIGINT;
  v_upi TEXT;
  v_name TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF NOT (SELECT private.is_trip_member(p_trip_id)) THEN
    RETURN NULL;
  END IF;
  IF p_payee_id IS NULL OR p_payee_id = v_uid THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.trip_members tm
    WHERE tm.trip_id = p_trip_id AND tm.user_id = p_payee_id
  ) THEN
    RETURN NULL;
  END IF;

  v_caller_net := private.member_net_balance(p_trip_id, v_uid);
  v_payee_net := private.member_net_balance(p_trip_id, p_payee_id);

  IF v_caller_net >= 0 OR v_payee_net <= 0 THEN
    RETURN NULL;
  END IF;

  SELECT u.upi_id, p.display_name
    INTO v_upi, v_name
  FROM public.profiles p
  LEFT JOIN private.user_upi u ON u.user_id = p.id
  WHERE p.id = p_payee_id;

  IF v_upi IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'payeeId', p_payee_id,
    'payeeName', COALESCE(v_name, 'Traveller'),
    'upiId', v_upi
  );
END;
$$;

-- ── 6. Expense CRUD RPCs (so Money works live on Supabase) ──────────────────

CREATE OR REPLACE FUNCTION public.save_expense(p_input JSONB)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_id UUID := NULLIF(COALESCE(p_input->>'id', ''), '')::UUID;
  v_trip_id UUID := (p_input->>'tripId')::UUID;
  v_title TEXT := btrim(COALESCE(p_input->>'title', ''));
  v_amount BIGINT := (p_input->>'amountMinor')::BIGINT;
  v_paid_by UUID := (p_input->>'paidBy')::UUID;
  v_category TEXT := COALESCE(NULLIF(btrim(p_input->>'category'), ''), 'other');
  v_item_id UUID := NULLIF(COALESCE(p_input->>'itineraryItemId', ''), '')::UUID;
  v_split_mode TEXT := COALESCE(NULLIF(btrim(p_input->>'splitMode'), ''), 'equal');
  v_spent_on DATE := COALESCE(NULLIF(p_input->>'spentOn', ''), CURRENT_DATE::TEXT)::DATE;
  v_notes TEXT := NULLIF(left(btrim(COALESCE(p_input->>'notes', '')), 240), '');
  v_shares JSONB := p_input->'shares';
  v_share_sum BIGINT := 0;
  v_share_count INT := 0;
  v_manager BOOLEAN;
  v_existing public.expenses;
  v_share JSONB;
  v_share_uid UUID;
  v_share_minor BIGINT;
  v_share_weight NUMERIC;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF NOT (SELECT private.is_trip_member(v_trip_id)) THEN
    RAISE EXCEPTION 'Join this trip to add expenses.';
  END IF;
  v_manager := (SELECT private.has_trip_role(v_trip_id, ARRAY['owner', 'planner']));

  IF char_length(v_title) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Title must be between 1 and 100 characters.';
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Enter an amount greater than zero.';
  END IF;
  IF v_category NOT IN ('food', 'transport', 'stay', 'activity', 'shopping', 'other') THEN
    RAISE EXCEPTION 'Pick a valid category.';
  END IF;
  IF v_split_mode NOT IN ('equal', 'exact', 'shares') THEN
    RAISE EXCEPTION 'Pick a valid split mode.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.trip_members tm WHERE tm.trip_id = v_trip_id AND tm.user_id = v_paid_by) THEN
    RAISE EXCEPTION 'The payer must be a member of this trip.';
  END IF;
  IF NOT v_manager AND v_paid_by <> v_uid THEN
    RAISE EXCEPTION 'Only a planner or admin can log an expense paid by someone else.';
  END IF;
  IF v_shares IS NULL OR pg_catalog.jsonb_typeof(v_shares) <> 'array' THEN
    RAISE EXCEPTION 'Add at least one person to split this expense.';
  END IF;

  FOR v_share IN SELECT * FROM pg_catalog.jsonb_array_elements(v_shares) LOOP
    v_share_uid := (v_share->>'userId')::UUID;
    v_share_minor := (v_share->>'shareMinor')::BIGINT;
    IF v_share_minor IS NULL OR v_share_minor < 0 THEN
      RAISE EXCEPTION 'Shares cannot be negative.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.trip_members tm WHERE tm.trip_id = v_trip_id AND tm.user_id = v_share_uid) THEN
      RAISE EXCEPTION 'Everyone in the split must belong to this trip.';
    END IF;
    v_share_sum := v_share_sum + v_share_minor;
    v_share_count := v_share_count + 1;
  END LOOP;

  IF v_share_count = 0 OR v_share_sum <> v_amount THEN
    RAISE EXCEPTION 'The shares must add up exactly to the total.';
  END IF;

  IF v_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.expenses WHERE id = v_id AND trip_id = v_trip_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Expense not found.';
    END IF;
    IF v_existing.created_by <> v_uid AND NOT v_manager THEN
      RAISE EXCEPTION 'Only the person who added this expense or a planner can edit it.';
    END IF;
    UPDATE public.expenses
    SET title = v_title,
        amount_minor = v_amount,
        paid_by = v_paid_by,
        category = v_category,
        itinerary_item_id = v_item_id,
        split_mode = v_split_mode,
        spent_on = v_spent_on,
        notes = v_notes,
        updated_at = pg_catalog.now()
    WHERE id = v_id;
    DELETE FROM public.expense_participants WHERE expense_id = v_id;
  ELSE
    INSERT INTO public.expenses (
      trip_id, title, amount_minor, paid_by, category, itinerary_item_id,
      split_mode, spent_on, notes, created_by
    ) VALUES (
      v_trip_id, v_title, v_amount, v_paid_by, v_category, v_item_id,
      v_split_mode, v_spent_on, v_notes, v_uid
    )
    RETURNING id INTO v_id;
  END IF;

  FOR v_share IN SELECT * FROM pg_catalog.jsonb_array_elements(v_shares) LOOP
    v_share_uid := (v_share->>'userId')::UUID;
    v_share_minor := (v_share->>'shareMinor')::BIGINT;
    v_share_weight := NULLIF(COALESCE(v_share->>'weight', ''), '')::NUMERIC;
    INSERT INTO public.expense_participants (expense_id, trip_id, user_id, share_minor, weight)
    VALUES (v_id, v_trip_id, v_share_uid, v_share_minor, v_share_weight);
  END LOOP;

  INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
  VALUES (v_trip_id, v_uid, 'saved_expense', 'expense', v_id, 'Saved expense “' || v_title || '”');

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_expense(p_expense_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_exp public.expenses;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  SELECT * INTO v_exp FROM public.expenses WHERE id = p_expense_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF v_exp.created_by <> v_uid AND NOT (SELECT private.has_trip_role(v_exp.trip_id, ARRAY['owner', 'planner'])) THEN
    RAISE EXCEPTION 'Only the person who added this expense or a planner can delete it.';
  END IF;
  DELETE FROM public.expenses WHERE id = p_expense_id;
END;
$$;

-- ── 7. Receiver-confirmed settlement & reminder RPCs ────────────────────────

CREATE OR REPLACE FUNCTION public.record_settlement(
  p_trip_id UUID,
  p_from_user UUID,
  p_to_user UUID,
  p_amount_minor BIGINT,
  p_method TEXT DEFAULT 'upi',
  p_note TEXT DEFAULT NULL,
  p_upi_ref TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_method TEXT := lower(btrim(COALESCE(p_method, 'upi')));
  v_note TEXT := NULLIF(left(btrim(COALESCE(p_note, '')), 120), '');
  v_ref TEXT := NULLIF(left(btrim(COALESCE(p_upi_ref, '')), 36), '');
  v_row public.settlements;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF NOT (SELECT private.is_trip_member(p_trip_id)) THEN
    RAISE EXCEPTION 'Join this trip to record a payment.';
  END IF;
  IF p_from_user <> v_uid THEN
    RAISE EXCEPTION 'Only the payer can mark “I''ve paid”.';
  END IF;
  IF p_from_user = p_to_user THEN
    RAISE EXCEPTION 'Choose two different travellers.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.trip_members tm WHERE tm.trip_id = p_trip_id AND tm.user_id = p_to_user) THEN
    RAISE EXCEPTION 'The receiver must belong to this trip.';
  END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'Enter an amount greater than zero.';
  END IF;
  IF v_ref IS NOT NULL AND v_ref !~ '^[a-zA-Z0-9._-]{4,36}$' THEN
    RAISE EXCEPTION 'UPI reference number should be 4–36 letters or digits (no spaces or sensitive details).';
  END IF;

  INSERT INTO public.settlements (
    trip_id, from_user, to_user, amount_minor, method, note, upi_ref, status, created_by
  ) VALUES (
    p_trip_id, p_from_user, p_to_user, p_amount_minor, left(v_method, 30), v_note, v_ref, 'pending', v_uid
  )
  RETURNING * INTO v_row;

  INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
  VALUES (
    p_trip_id, v_uid, 'marked_paid', 'settlement', v_row.id,
    'Marked a ' || CASE WHEN v_method = 'cash' THEN 'cash' ELSE 'UPI' END || ' payment as sent (waiting for confirmation)'
  );

  RETURN pg_catalog.jsonb_build_object('id', v_row.id, 'status', v_row.status);
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_settlement(
  p_settlement_id UUID,
  p_decision TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_row public.settlements;
  v_reason TEXT := NULLIF(left(btrim(COALESCE(p_reason, '')), 160), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF p_decision NOT IN ('confirm', 'reject') THEN
    RAISE EXCEPTION 'Invalid decision.';
  END IF;

  SELECT * INTO v_row FROM public.settlements WHERE id = p_settlement_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement not found.';
  END IF;
  IF v_row.to_user <> v_uid THEN
    RAISE EXCEPTION 'Only the receiver can confirm or reject this payment.';
  END IF;
  IF v_row.status <> 'pending' THEN
    RAISE EXCEPTION 'This payment has already been reviewed.';
  END IF;

  IF p_decision = 'confirm' THEN
    UPDATE public.settlements
    SET status = 'confirmed',
        confirmed_by = v_uid,
        confirmed_at = pg_catalog.now(),
        rejection_reason = NULL
    WHERE id = p_settlement_id;

    INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
    VALUES (v_row.trip_id, v_uid, 'confirmed_settlement', 'settlement', p_settlement_id, 'Confirmed a settlement payment');

    RETURN pg_catalog.jsonb_build_object('id', p_settlement_id, 'status', 'confirmed');
  ELSE
    UPDATE public.settlements
    SET status = 'rejected',
        confirmed_by = v_uid,
        confirmed_at = pg_catalog.now(),
        rejection_reason = v_reason
    WHERE id = p_settlement_id;

    INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
    VALUES (v_row.trip_id, v_uid, 'rejected_settlement', 'settlement', p_settlement_id, 'Rejected a settlement payment');

    RETURN pg_catalog.jsonb_build_object('id', p_settlement_id, 'status', 'rejected');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_settlement(p_settlement_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_row public.settlements;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  SELECT * INTO v_row FROM public.settlements WHERE id = p_settlement_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF v_row.status = 'pending' AND v_row.created_by = v_uid THEN
    DELETE FROM public.settlements WHERE id = p_settlement_id;
    RETURN;
  END IF;
  IF (SELECT private.has_trip_role(v_row.trip_id, ARRAY['owner'])) THEN
    DELETE FROM public.settlements WHERE id = p_settlement_id;
    RETURN;
  END IF;
  RAISE EXCEPTION 'Only the payer (while pending) or trip admin can remove this payment.';
END;
$$;

CREATE OR REPLACE FUNCTION public.send_settlement_reminder(
  p_trip_id UUID,
  p_from_user UUID,
  p_amount_minor BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_last TIMESTAMPTZ;
  v_row public.settlement_reminders;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF NOT (SELECT private.is_trip_member(p_trip_id)) THEN
    RAISE EXCEPTION 'Join this trip first.';
  END IF;
  IF p_from_user = v_uid THEN
    RAISE EXCEPTION 'You cannot remind yourself.';
  END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero.';
  END IF;
  IF private.member_net_balance(p_trip_id, v_uid) <= 0 OR private.member_net_balance(p_trip_id, p_from_user) >= 0 THEN
    RAISE EXCEPTION 'No payment is currently owed between you two.';
  END IF;

  SELECT max(created_at) INTO v_last
  FROM public.settlement_reminders r
  WHERE r.trip_id = p_trip_id
    AND r.from_user = p_from_user
    AND r.to_user = v_uid;

  IF v_last IS NOT NULL AND v_last > pg_catalog.now() - interval '24 hours' THEN
    RAISE EXCEPTION 'A reminder was already sent recently. You can send another after 24 hours.';
  END IF;

  INSERT INTO public.settlement_reminders (trip_id, from_user, to_user, amount_minor)
  VALUES (p_trip_id, p_from_user, v_uid, p_amount_minor)
  RETURNING * INTO v_row;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'createdAt', v_row.created_at,
    'nextAllowedAt', v_row.created_at + interval '24 hours'
  );
END;
$$;

-- Revoke public/anon execution on every new RPC and grant strictly to authenticated.
REVOKE ALL ON FUNCTION public.get_my_upi_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_my_upi_id(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_my_upi_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_payee_upi_for_trip(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_expense(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_expense(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_settlement(UUID, UUID, UUID, BIGINT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_settlement(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_settlement(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.send_settlement_reminder(UUID, UUID, BIGINT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_my_upi_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_my_upi_id(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_upi_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_payee_upi_for_trip(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_expense(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_expense(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_settlement(UUID, UUID, UUID, BIGINT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_settlement(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_settlement(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_settlement_reminder(UUID, UUID, BIGINT) TO authenticated;

-- Realtime updates for live confirmation status & reminders.
DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['settlements', 'settlement_reminders'] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- 0009-profile-photo-and-badge.sql
-- ============================================================================

-- 0009: Profile photo Storage bucket (owner-scoped), fun travel badge tag, and short bio.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS travel_badge TEXT,
  ADD COLUMN IF NOT EXISTS bio TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_travel_badge_chk'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_travel_badge_chk
      CHECK (
        travel_badge IS NULL OR travel_badge IN (
          'planner', 'foodie', 'explorer', 'chill',
          'shutterbug', 'budget_pro', 'early_bird', 'night_owl'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_bio_len_chk'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_bio_len_chk
      CHECK (bio IS NULL OR char_length(bio) <= 120);
  END IF;
END $$;

-- Optional Storage bucket for profile avatars (public read, owner-only write/update/delete).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('avatars', 'avatars', true, 1048576, ARRAY['image/jpeg', 'image/png', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    DROP POLICY IF EXISTS avatars_public_select ON storage.objects;
    CREATE POLICY avatars_public_select ON storage.objects FOR SELECT TO public
      USING (bucket_id = 'avatars');

    DROP POLICY IF EXISTS avatars_owner_insert ON storage.objects;
    CREATE POLICY avatars_owner_insert ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

    DROP POLICY IF EXISTS avatars_owner_update ON storage.objects;
    CREATE POLICY avatars_owner_update ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)
      WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

    DROP POLICY IF EXISTS avatars_owner_delete ON storage.objects;
    CREATE POLICY avatars_owner_delete ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
  END IF;
END $$;

-- Update get_my_profile to include travelBadge & bio.
CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_build_object(
    'id', p.id,
    'displayName', p.display_name,
    'avatarUrl', p.avatar_url,
    'accent', p.accent,
    'homeCity', p.home_city,
    'bio', p.bio,
    'travelBadge', p.travel_badge,
    'foodPreference', p.food_preference,
    'travelInterests', pg_catalog.to_jsonb(p.travel_interests),
    'phoneNumber', c.phone_number,
    'showPhone', COALESCE(c.show_phone, false)
  )
  FROM public.profiles p
  LEFT JOIN private.profile_contacts c ON c.user_id = p.id
  WHERE p.id = (SELECT auth.uid());
$$;

-- Replace update_my_profile with extended signature (keep dropping old 8-arg overload clean).
DROP FUNCTION IF EXISTS public.update_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.update_my_profile(
  p_display_name TEXT DEFAULT NULL,
  p_avatar_url TEXT DEFAULT NULL,
  p_accent TEXT DEFAULT NULL,
  p_home_city TEXT DEFAULT NULL,
  p_food_preference TEXT DEFAULT NULL,
  p_travel_interests TEXT[] DEFAULT NULL,
  p_phone_number TEXT DEFAULT NULL,
  p_show_phone BOOLEAN DEFAULT NULL,
  p_travel_badge TEXT DEFAULT NULL,
  p_bio TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_name TEXT;
  v_avatar TEXT;
  v_city TEXT;
  v_food TEXT;
  v_interests TEXT[];
  v_badge TEXT;
  v_bio TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;

  IF p_display_name IS NOT NULL THEN
    v_name := btrim(p_display_name);
    IF char_length(v_name) NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'Name must be between 1 and 60 characters.';
    END IF;
    UPDATE public.profiles SET display_name = v_name WHERE id = v_uid;
  END IF;

  IF p_avatar_url IS NOT NULL THEN
    v_avatar := NULLIF(btrim(p_avatar_url), '');
    IF v_avatar IS NOT NULL THEN
      IF v_avatar !~ '^https?://' AND v_avatar !~ '^data:image/(jpeg|png|webp);base64,' THEN
        RAISE EXCEPTION 'Upload a valid JPG, PNG, or WebP photo.';
      END IF;
      IF char_length(v_avatar) > 160000 THEN
        RAISE EXCEPTION 'Photo is too large. Please pick a smaller image.';
      END IF;
    END IF;
    UPDATE public.profiles SET avatar_url = v_avatar WHERE id = v_uid;
  END IF;

  IF p_accent IS NOT NULL THEN
    IF p_accent NOT IN ('persimmon', 'cobalt', 'lime', 'sky', 'sun', 'ink') THEN
      RAISE EXCEPTION 'Pick one of the profile colours.';
    END IF;
    UPDATE public.profiles SET accent = p_accent WHERE id = v_uid;
  END IF;

  IF p_home_city IS NOT NULL THEN
    v_city := NULLIF(left(btrim(p_home_city), 80), '');
    UPDATE public.profiles SET home_city = v_city WHERE id = v_uid;
  END IF;

  IF p_bio IS NOT NULL THEN
    v_bio := NULLIF(left(btrim(p_bio), 120), '');
    UPDATE public.profiles SET bio = v_bio WHERE id = v_uid;
  END IF;

  IF p_travel_badge IS NOT NULL THEN
    v_badge := NULLIF(btrim(p_travel_badge), '');
    IF v_badge IS NOT NULL AND v_badge NOT IN (
      'planner', 'foodie', 'explorer', 'chill',
      'shutterbug', 'budget_pro', 'early_bird', 'night_owl'
    ) THEN
      RAISE EXCEPTION 'Invalid travel badge.';
    END IF;
    UPDATE public.profiles SET travel_badge = v_badge WHERE id = v_uid;
  END IF;

  IF p_food_preference IS NOT NULL THEN
    v_food := btrim(p_food_preference);
    IF v_food NOT IN ('any', 'veg', 'non_veg', 'vegan', 'jain', 'eggetarian', 'halal') THEN
      RAISE EXCEPTION 'Invalid food preference.';
    END IF;
    UPDATE public.profiles SET food_preference = v_food WHERE id = v_uid;
  END IF;

  IF p_travel_interests IS NOT NULL THEN
    SELECT COALESCE(pg_catalog.array_agg(DISTINCT left(btrim(x), 30)), '{}'::TEXT[])
      INTO v_interests
    FROM pg_catalog.unnest(p_travel_interests) AS x
    WHERE btrim(COALESCE(x, '')) <> '';
    IF pg_catalog.cardinality(v_interests) > 8 THEN
      RAISE EXCEPTION 'Choose up to 8 travel interests.';
    END IF;
    UPDATE public.profiles SET travel_interests = v_interests WHERE id = v_uid;
  END IF;

  IF p_phone_number IS NOT NULL OR p_show_phone IS NOT NULL THEN
    INSERT INTO private.profile_contacts (user_id, phone_number, show_phone)
    VALUES (
      v_uid,
      CASE WHEN p_phone_number IS NULL THEN NULL ELSE NULLIF(left(btrim(p_phone_number), 24), '') END,
      COALESCE(p_show_phone, false)
    )
    ON CONFLICT (user_id) DO UPDATE
      SET phone_number = CASE WHEN p_phone_number IS NULL THEN private.profile_contacts.phone_number ELSE NULLIF(left(btrim(p_phone_number), 24), '') END,
          show_phone = CASE WHEN p_show_phone IS NULL THEN private.profile_contacts.show_phone ELSE p_show_phone END,
          updated_at = pg_catalog.now();
  END IF;

  RETURN public.get_my_profile();
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_profile() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT, BOOLEAN, TEXT, TEXT) TO authenticated;

-- Also clear bio & travel_badge in delete_my_profile anonymization fallback.
CREATE OR REPLACE FUNCTION public.delete_my_profile()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_sole_owned INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;

  SELECT count(*) INTO v_sole_owned
  FROM public.trip_members tm
  WHERE tm.user_id = v_uid
    AND tm.role = 'owner'
    AND NOT EXISTS (
      SELECT 1 FROM public.trip_members other
      WHERE other.trip_id = tm.trip_id
        AND other.role = 'owner'
        AND other.user_id <> v_uid
    );

  IF v_sole_owned > 0 THEN
    RAISE EXCEPTION 'You are the only admin on one or more trips. Transfer admin role or delete those trips first.';
  END IF;

  DELETE FROM private.profile_contacts WHERE user_id = v_uid;
  DELETE FROM private.user_upi WHERE user_id = v_uid;
  DELETE FROM private.budget_limits WHERE user_id = v_uid;
  DELETE FROM private.join_code_attempts WHERE user_id = v_uid;
  DELETE FROM public.friendships WHERE requester_id = v_uid OR addressee_id = v_uid;
  DELETE FROM public.invitations WHERE inviter_id = v_uid OR invitee_id = v_uid;
  DELETE FROM public.join_requests WHERE user_id = v_uid;
  DELETE FROM public.trip_members WHERE user_id = v_uid;

  BEGIN
    DELETE FROM public.profiles WHERE id = v_uid;
  EXCEPTION WHEN foreign_key_violation THEN
    UPDATE public.profiles
    SET display_name = 'Deleted traveller',
        avatar_url = NULL,
        accent = 'ink',
        home_city = NULL,
        bio = NULL,
        travel_badge = NULL,
        food_preference = 'any',
        travel_interests = '{}'
    WHERE id = v_uid;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_profile() TO authenticated;

-- Update get_my_friends_directory to include friend bio & travelBadge.
CREATE OR REPLACE FUNCTION public.get_my_friends_directory()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_friends JSONB;
  v_incoming_req JSONB;
  v_outgoing_req JSONB;
  v_incoming_inv JSONB;
  v_trip_mates JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'friendshipId', f.id,
      'userId', p.id,
      'displayName', p.display_name,
      'avatarUrl', p.avatar_url,
      'accent', p.accent,
      'homeCity', p.home_city,
      'bio', p.bio,
      'travelBadge', p.travel_badge,
      'foodPreference', p.food_preference,
      'travelInterests', pg_catalog.to_jsonb(p.travel_interests),
      'phoneNumber', CASE WHEN COALESCE(c.show_phone, false) THEN c.phone_number ELSE NULL END,
      'showPhone', COALESCE(c.show_phone, false),
      'sharedTrips', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', t.id,
            'name', t.name,
            'destinationName', t.destination_name,
            'startDate', t.start_date,
            'endDate', t.end_date
          ) ORDER BY t.start_date DESC
        )
        FROM public.trip_members tm_me
        JOIN public.trip_members tm_other ON tm_other.trip_id = tm_me.trip_id
        JOIN public.trips t ON t.id = tm_me.trip_id
        WHERE tm_me.user_id = v_uid
          AND tm_other.user_id = p.id
      ), '[]'::jsonb)
    ) ORDER BY p.display_name
  ), '[]'::jsonb)
  INTO v_friends
  FROM public.friendships f
  JOIN public.profiles p
    ON p.id = CASE WHEN f.requester_id = v_uid THEN f.addressee_id ELSE f.requester_id END
  LEFT JOIN private.profile_contacts c ON c.user_id = p.id
  WHERE f.status = 'accepted'
    AND (f.requester_id = v_uid OR f.addressee_id = v_uid);

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', f.id,
      'requesterId', f.requester_id,
      'addresseeId', f.addressee_id,
      'status', f.status,
      'createdAt', f.created_at,
      'user', pg_catalog.jsonb_build_object(
        'id', p.id,
        'displayName', p.display_name,
        'avatarUrl', p.avatar_url,
        'accent', p.accent,
        'homeCity', p.home_city,
        'foodPreference', p.food_preference,
        'travelInterests', pg_catalog.to_jsonb(p.travel_interests)
      )
    ) ORDER BY f.created_at DESC
  ), '[]'::jsonb)
  INTO v_incoming_req
  FROM public.friendships f
  JOIN public.profiles p ON p.id = f.requester_id
  WHERE f.addressee_id = v_uid AND f.status = 'pending';

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', f.id,
      'requesterId', f.requester_id,
      'addresseeId', f.addressee_id,
      'status', f.status,
      'createdAt', f.created_at,
      'user', pg_catalog.jsonb_build_object(
        'id', p.id,
        'displayName', p.display_name,
        'avatarUrl', p.avatar_url,
        'accent', p.accent,
        'homeCity', p.home_city,
        'foodPreference', p.food_preference,
        'travelInterests', pg_catalog.to_jsonb(p.travel_interests)
      )
    ) ORDER BY f.created_at DESC
  ), '[]'::jsonb)
  INTO v_outgoing_req
  FROM public.friendships f
  JOIN public.profiles p ON p.id = f.addressee_id
  WHERE f.requester_id = v_uid AND f.status = 'pending';

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', i.id,
      'tripId', i.trip_id,
      'tripName', t.name,
      'destinationName', t.destination_name,
      'startDate', t.start_date,
      'endDate', t.end_date,
      'inviterId', i.inviter_id,
      'inviterName', p.display_name,
      'inviterAccent', p.accent,
      'status', i.status,
      'createdAt', i.created_at
    ) ORDER BY i.created_at DESC
  ), '[]'::jsonb)
  INTO v_incoming_inv
  FROM public.invitations i
  JOIN public.trips t ON t.id = i.trip_id
  JOIN public.profiles p ON p.id = i.inviter_id
  WHERE i.invitee_id = v_uid AND i.status = 'pending';

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'userId', mate.id,
      'displayName', mate.display_name,
      'avatarUrl', mate.avatar_url,
      'accent', mate.accent,
      'homeCity', mate.home_city,
      'sharedTripCount', mate.shared_count,
      'latestTripName', mate.latest_trip_name
    ) ORDER BY mate.display_name
  ), '[]'::jsonb)
  INTO v_trip_mates
  FROM (
    SELECT
      p.id,
      p.display_name,
      p.avatar_url,
      p.accent,
      p.home_city,
      count(DISTINCT tm_me.trip_id)::int AS shared_count,
      (pg_catalog.array_agg(t.name ORDER BY t.start_date DESC))[1] AS latest_trip_name
    FROM public.trip_members tm_me
    JOIN public.trip_members tm_other ON tm_other.trip_id = tm_me.trip_id
    JOIN public.trips t ON t.id = tm_me.trip_id
    JOIN public.profiles p ON p.id = tm_other.user_id
    WHERE tm_me.user_id = v_uid
      AND tm_other.user_id <> v_uid
      AND NOT EXISTS (
        SELECT 1 FROM public.friendships f
        WHERE f.status IN ('pending', 'accepted')
          AND (
            (f.requester_id = v_uid AND f.addressee_id = p.id)
            OR (f.addressee_id = v_uid AND f.requester_id = p.id)
          )
      )
    GROUP BY p.id, p.display_name, p.avatar_url, p.accent, p.home_city
  ) mate;

  RETURN pg_catalog.jsonb_build_object(
    'friends', v_friends,
    'incomingRequests', v_incoming_req,
    'outgoingRequests', v_outgoing_req,
    'incomingInvitations', v_incoming_inv,
    'tripMates', v_trip_mates
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_friends_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_friends_directory() TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- 0010-recap-photos-storage.sql
-- ============================================================
-- 0010: Private Supabase Storage bucket for trip recap photos (member-scoped RLS).

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('recap-photos', 'recap-photos', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS recap_photos_storage_select ON storage.objects;
    CREATE POLICY recap_photos_storage_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'recap-photos'
        AND CASE
          WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN (SELECT private.is_trip_member(((storage.foldername(name))[1])::uuid))
          ELSE false
        END
      );

    DROP POLICY IF EXISTS recap_photos_storage_insert ON storage.objects;
    CREATE POLICY recap_photos_storage_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'recap-photos'
        AND CASE
          WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN (SELECT private.is_trip_member(((storage.foldername(name))[1])::uuid))
          ELSE false
        END
      );

    DROP POLICY IF EXISTS recap_photos_storage_update ON storage.objects;
    CREATE POLICY recap_photos_storage_update ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'recap-photos'
        AND owner_id = (SELECT auth.uid())::text
      )
      WITH CHECK (
        bucket_id = 'recap-photos'
        AND owner_id = (SELECT auth.uid())::text
      );

    DROP POLICY IF EXISTS recap_photos_storage_delete ON storage.objects;
    CREATE POLICY recap_photos_storage_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'recap-photos'
        AND (
          owner_id = (SELECT auth.uid())::text
          OR CASE
            WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              THEN (SELECT private.has_trip_role(((storage.foldername(name))[1])::uuid, ARRAY['owner']))
            ELSE false
          END
        )
      );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';


-- ============================================================
-- 0011-expense-creator-only-edit.sql
-- ============================================================
-- 0011: Restrict expense editing and deletion strictly to the member who created/split the expense.

CREATE OR REPLACE FUNCTION public.save_expense(p_input JSONB)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_id UUID := NULLIF(COALESCE(p_input->>'id', ''), '')::UUID;
  v_trip_id UUID := (p_input->>'tripId')::UUID;
  v_title TEXT := btrim(COALESCE(p_input->>'title', ''));
  v_amount BIGINT := (p_input->>'amountMinor')::BIGINT;
  v_paid_by UUID := (p_input->>'paidBy')::UUID;
  v_category TEXT := COALESCE(NULLIF(btrim(p_input->>'category'), ''), 'other');
  v_item_id UUID := NULLIF(COALESCE(p_input->>'itineraryItemId', ''), '')::UUID;
  v_split_mode TEXT := COALESCE(NULLIF(btrim(p_input->>'splitMode'), ''), 'equal');
  v_spent_on DATE := COALESCE(NULLIF(p_input->>'spentOn', ''), CURRENT_DATE::TEXT)::DATE;
  v_notes TEXT := NULLIF(left(btrim(COALESCE(p_input->>'notes', '')), 240), '');
  v_shares JSONB := p_input->'shares';
  v_share_sum BIGINT := 0;
  v_share_count INT := 0;
  v_manager BOOLEAN;
  v_existing public.expenses;
  v_share JSONB;
  v_share_uid UUID;
  v_share_minor BIGINT;
  v_share_weight NUMERIC;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF NOT (SELECT private.is_trip_member(v_trip_id)) THEN
    RAISE EXCEPTION 'Join this trip to add expenses.';
  END IF;
  v_manager := (SELECT private.has_trip_role(v_trip_id, ARRAY['owner', 'planner']));

  IF char_length(v_title) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Title must be between 1 and 100 characters.';
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Enter an amount greater than zero.';
  END IF;
  IF v_category NOT IN ('food', 'transport', 'stay', 'activity', 'shopping', 'other') THEN
    RAISE EXCEPTION 'Pick a valid category.';
  END IF;
  IF v_split_mode NOT IN ('equal', 'exact', 'shares') THEN
    RAISE EXCEPTION 'Pick a valid split mode.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.trip_members tm WHERE tm.trip_id = v_trip_id AND tm.user_id = v_paid_by) THEN
    RAISE EXCEPTION 'The payer must be a member of this trip.';
  END IF;
  IF NOT v_manager AND v_paid_by <> v_uid THEN
    RAISE EXCEPTION 'Only a planner or admin can log an expense paid by someone else.';
  END IF;
  IF v_shares IS NULL OR pg_catalog.jsonb_typeof(v_shares) <> 'array' THEN
    RAISE EXCEPTION 'Add at least one person to split this expense.';
  END IF;

  FOR v_share IN SELECT * FROM pg_catalog.jsonb_array_elements(v_shares) LOOP
    v_share_uid := (v_share->>'userId')::UUID;
    v_share_minor := (v_share->>'shareMinor')::BIGINT;
    IF v_share_minor IS NULL OR v_share_minor < 0 THEN
      RAISE EXCEPTION 'Shares cannot be negative.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.trip_members tm WHERE tm.trip_id = v_trip_id AND tm.user_id = v_share_uid) THEN
      RAISE EXCEPTION 'Everyone in the split must belong to this trip.';
    END IF;
    v_share_sum := v_share_sum + v_share_minor;
    v_share_count := v_share_count + 1;
  END LOOP;

  IF v_share_count = 0 OR v_share_sum <> v_amount THEN
    RAISE EXCEPTION 'The shares must add up exactly to the total.';
  END IF;

  IF v_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.expenses WHERE id = v_id AND trip_id = v_trip_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Expense not found.';
    END IF;
    IF v_existing.created_by <> v_uid THEN
      RAISE EXCEPTION 'Only the person who added this expense can edit it.';
    END IF;
    UPDATE public.expenses
    SET title = v_title,
        amount_minor = v_amount,
        paid_by = v_paid_by,
        category = v_category,
        itinerary_item_id = v_item_id,
        split_mode = v_split_mode,
        spent_on = v_spent_on,
        notes = v_notes,
        updated_at = pg_catalog.now()
    WHERE id = v_id;
    DELETE FROM public.expense_participants WHERE expense_id = v_id;
  ELSE
    INSERT INTO public.expenses (
      trip_id, title, amount_minor, paid_by, category, itinerary_item_id,
      split_mode, spent_on, notes, created_by
    ) VALUES (
      v_trip_id, v_title, v_amount, v_paid_by, v_category, v_item_id,
      v_split_mode, v_spent_on, v_notes, v_uid
    )
    RETURNING id INTO v_id;
  END IF;

  FOR v_share IN SELECT * FROM pg_catalog.jsonb_array_elements(v_shares) LOOP
    v_share_uid := (v_share->>'userId')::UUID;
    v_share_minor := (v_share->>'shareMinor')::BIGINT;
    v_share_weight := NULLIF(COALESCE(v_share->>'weight', ''), '')::NUMERIC;
    INSERT INTO public.expense_participants (expense_id, trip_id, user_id, share_minor, weight)
    VALUES (v_id, v_trip_id, v_share_uid, v_share_minor, v_share_weight);
  END LOOP;

  INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
  VALUES (v_trip_id, v_uid, 'saved_expense', 'expense', v_id, 'Saved expense “' || v_title || '”');

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_expense(p_expense_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_exp public.expenses;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  SELECT * INTO v_exp FROM public.expenses WHERE id = p_expense_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF v_exp.created_by <> v_uid THEN
    RAISE EXCEPTION 'Only the person who added this expense can delete it.';
  END IF;
  DELETE FROM public.expenses WHERE id = p_expense_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_expense(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_expense(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_expense(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_expense(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';


-- ============================================================
-- 0012-phase1-vault-and-invites.sql
-- ============================================================
-- 0012: Phase 1 — Private booking-files Storage bucket + expiry invite link RPCs.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Private Storage bucket for ticket / booking files (PDFs, JPG, PNG, WebP).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'booking-files',
      'booking-files',
      false,
      10485760,
      ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS booking_files_storage_select ON storage.objects;
    CREATE POLICY booking_files_storage_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'booking-files'
        AND CASE
          WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN (SELECT private.is_trip_member(((storage.foldername(name))[1])::uuid))
          ELSE false
        END
      );

    DROP POLICY IF EXISTS booking_files_storage_insert ON storage.objects;
    CREATE POLICY booking_files_storage_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'booking-files'
        AND CASE
          WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN (SELECT private.is_trip_member(((storage.foldername(name))[1])::uuid))
          ELSE false
        END
      );

    DROP POLICY IF EXISTS booking_files_storage_update ON storage.objects;
    CREATE POLICY booking_files_storage_update ON storage.objects
      FOR UPDATE TO authenticated
      USING (bucket_id = 'booking-files' AND owner_id = (SELECT auth.uid())::text)
      WITH CHECK (bucket_id = 'booking-files' AND owner_id = (SELECT auth.uid())::text);

    DROP POLICY IF EXISTS booking_files_storage_delete ON storage.objects;
    CREATE POLICY booking_files_storage_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'booking-files'
        AND (
          owner_id = (SELECT auth.uid())::text
          OR CASE
            WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              THEN (SELECT private.has_trip_role(((storage.foldername(name))[1])::uuid, ARRAY['owner']))
            ELSE false
          END
        )
      );
  END IF;
END $$;

-- 2. Expiry invite link RPCs backed by public.trip_invites (stores SHA-256 token hash only).
CREATE OR REPLACE FUNCTION public.create_trip_invite(
  p_trip_id UUID,
  p_role TEXT DEFAULT 'member',
  p_expires_in_hours INT DEFAULT 168,
  p_max_uses INT DEFAULT 10
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_role TEXT := CASE WHEN p_role = 'planner' THEN 'planner' ELSE 'member' END;
  v_hours INT := GREATEST(1, LEAST(720, COALESCE(p_expires_in_hours, 168)));
  v_uses INT := GREATEST(1, LEAST(100, COALESCE(p_max_uses, 10)));
  v_raw_token TEXT;
  v_hash TEXT;
  v_row public.trip_invites;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF NOT (SELECT private.has_trip_role(p_trip_id, ARRAY['owner', 'planner'])) THEN
    RAISE EXCEPTION 'Only an admin or planner can create invite links.';
  END IF;

  v_raw_token := encode(extensions.gen_random_bytes(18), 'hex');
  v_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');

  INSERT INTO public.trip_invites (
    trip_id, token_hash, role, created_by, expires_at, max_uses
  ) VALUES (
    p_trip_id, v_hash, v_role, v_uid, pg_catalog.now() + make_interval(hours => v_hours), v_uses
  )
  RETURNING * INTO v_row;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'tripId', v_row.trip_id,
    'token', v_raw_token,
    'role', v_row.role,
    'createdBy', v_row.created_by,
    'expiresAt', v_row.expires_at,
    'maxUses', v_row.max_uses,
    'useCount', v_row.use_count,
    'revokedAt', v_row.revoked_at,
    'createdAt', v_row.created_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_trip_invite(p_invite_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_trip_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  SELECT trip_id INTO v_trip_id FROM public.trip_invites WHERE id = p_invite_id;
  IF v_trip_id IS NULL THEN
    RETURN;
  END IF;
  IF NOT (SELECT private.has_trip_role(v_trip_id, ARRAY['owner', 'planner'])) THEN
    RAISE EXCEPTION 'Only an admin or planner can revoke invite links.';
  END IF;
  UPDATE public.trip_invites SET revoked_at = pg_catalog.now() WHERE id = p_invite_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.preview_trip_invite(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hash TEXT;
  v_inv public.trip_invites;
  v_trip public.trips;
  v_member_count INT;
BEGIN
  IF p_token IS NULL OR char_length(btrim(p_token)) < 12 THEN
    RETURN NULL;
  END IF;
  v_hash := encode(extensions.digest(btrim(p_token), 'sha256'), 'hex');
  SELECT * INTO v_inv FROM public.trip_invites WHERE token_hash = v_hash;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_trip FROM public.trips WHERE id = v_inv.trip_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT count(*)::int INTO v_member_count FROM public.trip_members WHERE trip_id = v_trip.id;

  RETURN pg_catalog.jsonb_build_object(
    'tripId', v_trip.id,
    'tripName', v_trip.name,
    'destinationName', v_trip.destination_name,
    'startDate', v_trip.start_date,
    'endDate', v_trip.end_date,
    'memberCount', v_member_count,
    'cover', v_trip.cover,
    'role', v_inv.role,
    'valid', (v_inv.revoked_at IS NULL AND v_inv.expires_at > pg_catalog.now() AND v_inv.use_count < v_inv.max_uses)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_trip_invite(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_hash TEXT;
  v_inv public.trip_invites;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to join this trip.';
  END IF;
  IF p_token IS NULL OR char_length(btrim(p_token)) < 12 THEN
    RAISE EXCEPTION 'This invite link is invalid.';
  END IF;
  v_hash := encode(extensions.digest(btrim(p_token), 'sha256'), 'hex');
  SELECT * INTO v_inv FROM public.trip_invites WHERE token_hash = v_hash FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This invite link is invalid.';
  END IF;
  IF v_inv.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'This invite link was revoked.';
  END IF;
  IF v_inv.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'This invite link has expired.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.trip_members WHERE trip_id = v_inv.trip_id AND user_id = v_uid) THEN
    RETURN pg_catalog.jsonb_build_object('tripId', v_inv.trip_id);
  END IF;
  IF v_inv.use_count >= v_inv.max_uses THEN
    RAISE EXCEPTION 'This invite link has reached its maximum uses.';
  END IF;

  INSERT INTO public.trip_members (trip_id, user_id, role)
  VALUES (v_inv.trip_id, v_uid, v_inv.role)
  ON CONFLICT (trip_id, user_id) DO NOTHING;

  UPDATE public.trip_invites SET use_count = use_count + 1 WHERE id = v_inv.id;

  RETURN pg_catalog.jsonb_build_object('tripId', v_inv.trip_id);
END;
$$;

REVOKE ALL ON FUNCTION public.create_trip_invite(UUID, TEXT, INT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_trip_invite(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_trip_invite(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_trip_invite(UUID, TEXT, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_trip_invite(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.preview_trip_invite(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_trip_invite(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';


-- ============================================================
-- 0013-phase2-trip-chat.sql
-- ============================================================
-- 0013: Phase 2 — Private trip group chat with Realtime, replies, reactions, photos,
-- admin moderation (enable/disable, admin-only, pin max 3, announcements, remove), mute & RLS.

CREATE TABLE IF NOT EXISTS public.trip_chat_settings (
  trip_id UUID PRIMARY KEY REFERENCES public.trips(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT true,
  admin_only BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_chat_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.trip_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id),
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'announcement', 'photo')),
  reply_to_id UUID REFERENCES public.trip_chat_messages(id) ON DELETE SET NULL,
  photo_path TEXT,
  pinned BOOLEAN NOT NULL DEFAULT false,
  pinned_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_chat_messages ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.trip_chat_reactions (
  message_id UUID NOT NULL REFERENCES public.trip_chat_messages(id) ON DELETE CASCADE,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id),
  emoji TEXT NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 12),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, emoji)
);
ALTER TABLE public.trip_chat_reactions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.trip_chat_reads (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id),
  muted BOOLEAN NOT NULL DEFAULT false,
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
ALTER TABLE public.trip_chat_reads ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS trip_chat_messages_trip_created_idx
  ON public.trip_chat_messages (trip_id, created_at DESC);
CREATE INDEX IF NOT EXISTS trip_chat_messages_pinned_idx
  ON public.trip_chat_messages (trip_id, pinned) WHERE pinned = true AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS trip_chat_reactions_trip_idx
  ON public.trip_chat_reactions (trip_id);

-- Enforce max 3 pinned messages per trip atomically.
CREATE OR REPLACE FUNCTION private.enforce_max_pinned_chat_messages()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INT;
BEGIN
  IF NEW.pinned = true AND (TG_OP = 'INSERT' OR COALESCE(OLD.pinned, false) = false) THEN
    SELECT count(*)::int INTO v_count
    FROM public.trip_chat_messages
    WHERE trip_id = NEW.trip_id
      AND pinned = true
      AND deleted_at IS NULL
      AND id <> NEW.id;
    IF v_count >= 3 THEN
      RAISE EXCEPTION 'You can pin up to 3 messages per trip. Unpin one first.';
    END IF;
    NEW.pinned_at := COALESCE(NEW.pinned_at, pg_catalog.now());
  ELSIF NEW.pinned = false THEN
    NEW.pinned_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_max_pinned_chat ON public.trip_chat_messages;
CREATE TRIGGER trg_enforce_max_pinned_chat
  BEFORE INSERT OR UPDATE OF pinned ON public.trip_chat_messages
  FOR EACH ROW EXECUTE FUNCTION private.enforce_max_pinned_chat_messages();

-- Explicit role grants + strict RLS policies.
GRANT SELECT, INSERT, UPDATE ON public.trip_chat_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_chat_messages TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.trip_chat_reactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.trip_chat_reads TO authenticated;

-- trip_chat_settings
DROP POLICY IF EXISTS chat_settings_select ON public.trip_chat_settings;
CREATE POLICY chat_settings_select ON public.trip_chat_settings FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS chat_settings_insert ON public.trip_chat_settings;
CREATE POLICY chat_settings_insert ON public.trip_chat_settings FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_trip_role(trip_id, ARRAY['owner'])));

DROP POLICY IF EXISTS chat_settings_update ON public.trip_chat_settings;
CREATE POLICY chat_settings_update ON public.trip_chat_settings FOR UPDATE TO authenticated
  USING ((SELECT private.has_trip_role(trip_id, ARRAY['owner'])))
  WITH CHECK ((SELECT private.has_trip_role(trip_id, ARRAY['owner'])));

-- trip_chat_messages
DROP POLICY IF EXISTS chat_messages_select ON public.trip_chat_messages;
CREATE POLICY chat_messages_select ON public.trip_chat_messages FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS chat_messages_insert ON public.trip_chat_messages;
CREATE POLICY chat_messages_insert ON public.trip_chat_messages FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_trip_member(trip_id))
    AND sender_id = (SELECT auth.uid())
    AND (
      kind <> 'announcement'
      OR (SELECT private.has_trip_role(trip_id, ARRAY['owner']))
    )
    AND (
      COALESCE((SELECT s.enabled FROM public.trip_chat_settings s WHERE s.trip_id = trip_chat_messages.trip_id), true) = true
      OR (SELECT private.has_trip_role(trip_id, ARRAY['owner']))
    )
    AND (
      COALESCE((SELECT s.admin_only FROM public.trip_chat_settings s WHERE s.trip_id = trip_chat_messages.trip_id), false) = false
      OR (SELECT private.has_trip_role(trip_id, ARRAY['owner']))
    )
  );

DROP POLICY IF EXISTS chat_messages_update ON public.trip_chat_messages;
CREATE POLICY chat_messages_update ON public.trip_chat_messages FOR UPDATE TO authenticated
  USING (
    sender_id = (SELECT auth.uid())
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner']))
  )
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner']))
  );

DROP POLICY IF EXISTS chat_messages_delete ON public.trip_chat_messages;
CREATE POLICY chat_messages_delete ON public.trip_chat_messages FOR DELETE TO authenticated
  USING (
    sender_id = (SELECT auth.uid())
    OR (SELECT private.has_trip_role(trip_id, ARRAY['owner']))
  );

-- trip_chat_reactions
DROP POLICY IF EXISTS chat_reactions_select ON public.trip_chat_reactions;
CREATE POLICY chat_reactions_select ON public.trip_chat_reactions FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS chat_reactions_insert ON public.trip_chat_reactions;
CREATE POLICY chat_reactions_insert ON public.trip_chat_reactions FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS chat_reactions_delete ON public.trip_chat_reactions;
CREATE POLICY chat_reactions_delete ON public.trip_chat_reactions FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- trip_chat_reads (strictly own row)
DROP POLICY IF EXISTS chat_reads_select ON public.trip_chat_reads;
CREATE POLICY chat_reads_select ON public.trip_chat_reads FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS chat_reads_insert ON public.trip_chat_reads;
CREATE POLICY chat_reads_insert ON public.trip_chat_reads FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS chat_reads_update ON public.trip_chat_reads;
CREATE POLICY chat_reads_update ON public.trip_chat_reads FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- Private chat-photos Storage bucket
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('chat-photos', 'chat-photos', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS chat_photos_storage_select ON storage.objects;
    CREATE POLICY chat_photos_storage_select ON storage.objects FOR SELECT TO authenticated
      USING (
        bucket_id = 'chat-photos'
        AND CASE
          WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN (SELECT private.is_trip_member(((storage.foldername(name))[1])::uuid))
          ELSE false
        END
      );

    DROP POLICY IF EXISTS chat_photos_storage_insert ON storage.objects;
    CREATE POLICY chat_photos_storage_insert ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'chat-photos'
        AND CASE
          WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN (SELECT private.is_trip_member(((storage.foldername(name))[1])::uuid))
          ELSE false
        END
      );

    DROP POLICY IF EXISTS chat_photos_storage_delete ON storage.objects;
    CREATE POLICY chat_photos_storage_delete ON storage.objects FOR DELETE TO authenticated
      USING (
        bucket_id = 'chat-photos'
        AND (
          owner_id = (SELECT auth.uid())::text
          OR CASE
            WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              THEN (SELECT private.has_trip_role(((storage.foldername(name))[1])::uuid, ARRAY['owner']))
            ELSE false
          END
        )
      );
  END IF;
END $$;

-- Realtime publication (ignore errors if already added)
DO $$
BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_chat_messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_chat_reactions; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_chat_settings; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;

NOTIFY pgrst, 'reload schema';


-- ============================================================
-- 0014-phase3-plan-b-and-split-regroup.sql
-- ============================================================
-- 0014: Phase 3 — Plan B proposal/vote/apply RPCs + Split & Regroup subgroup branches with RLS.

-- 1. Plan B proposal RPCs (zero remaining stubs in remote/backend.ts).
CREATE OR REPLACE FUNCTION public.create_plan_proposal(p_input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_trip_id UUID := (p_input->>'tripId')::UUID;
  v_day_id UUID := (p_input->>'dayId')::UUID;
  v_kind TEXT := p_input->>'kind';
  v_threshold NUMERIC(3,2);
  v_eligible INT;
  v_required INT;
  v_row public.plan_proposals;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF NOT (SELECT private.is_trip_member(v_trip_id)) THEN
    RAISE EXCEPTION 'Join this trip to propose a Plan B.';
  END IF;
  IF v_kind NOT IN ('weather','closure','delay','energy') THEN
    RAISE EXCEPTION 'Invalid Plan B trigger type.';
  END IF;

  SELECT approval_threshold INTO v_threshold FROM public.trips WHERE id = v_trip_id;
  SELECT count(*)::int INTO v_eligible FROM public.trip_members WHERE trip_id = v_trip_id;
  v_eligible := GREATEST(1, v_eligible);
  v_required := GREATEST(1, LEAST(v_eligible, floor(v_threshold * v_eligible + 1e-9)::int + 1));

  INSERT INTO public.plan_proposals (
    trip_id, day_id, kind, trigger, summary, rationale, diff, ops, before_snapshot,
    status, threshold, eligible_count, required_approvals, proposed_by, expires_at
  ) VALUES (
    v_trip_id,
    v_day_id,
    v_kind,
    COALESCE(p_input->'trigger', '{}'::jsonb),
    left(btrim(COALESCE(p_input->>'summary', 'Revised day plan')), 200),
    COALESCE(p_input->'rationale', '[]'::jsonb),
    COALESCE(p_input->'diff', '[]'::jsonb),
    COALESCE(p_input->'ops', '[]'::jsonb),
    COALESCE(p_input->'beforeSnapshot', '{}'::jsonb),
    'open',
    v_threshold,
    v_eligible,
    v_required,
    v_uid,
    pg_catalog.now() + interval '24 hours'
  )
  RETURNING * INTO v_row;

  RETURN pg_catalog.to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.vote_plan_proposal(
  p_proposal_id UUID,
  p_vote TEXT,
  p_comment TEXT DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_prop public.plan_proposals;
  v_approve INT;
  v_reject INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  IF p_vote NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Vote must be approve or reject.';
  END IF;
  SELECT * INTO v_prop FROM public.plan_proposals WHERE id = p_proposal_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proposal not found.';
  END IF;
  IF NOT (SELECT private.is_trip_member(v_prop.trip_id)) THEN
    RAISE EXCEPTION 'Join this trip to vote.';
  END IF;
  IF v_prop.status <> 'open' THEN
    RAISE EXCEPTION 'This proposal is already closed.';
  END IF;

  INSERT INTO public.proposal_votes (proposal_id, trip_id, user_id, vote, comment)
  VALUES (p_proposal_id, v_prop.trip_id, v_uid, p_vote, NULLIF(left(btrim(COALESCE(p_comment, '')), 180), ''))
  ON CONFLICT (proposal_id, user_id) DO UPDATE
    SET vote = EXCLUDED.vote, comment = EXCLUDED.comment, created_at = pg_catalog.now();

  SELECT
    count(*) FILTER (WHERE vote = 'approve')::int,
    count(*) FILTER (WHERE vote = 'reject')::int
    INTO v_approve, v_reject
  FROM public.proposal_votes
  WHERE proposal_id = p_proposal_id;

  IF v_approve >= v_prop.required_approvals THEN
    UPDATE public.plan_proposals SET status = 'approved', decided_at = pg_catalog.now() WHERE id = p_proposal_id;
  ELSIF v_reject > (v_prop.eligible_count - v_prop.required_approvals) THEN
    UPDATE public.plan_proposals SET status = 'rejected', decided_at = pg_catalog.now() WHERE id = p_proposal_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_plan_proposal(p_proposal_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_prop public.plan_proposals;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  SELECT * INTO v_prop FROM public.plan_proposals WHERE id = p_proposal_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF v_prop.proposed_by <> v_uid AND NOT (SELECT private.has_trip_role(v_prop.trip_id, ARRAY['owner'])) THEN
    RAISE EXCEPTION 'Only the proposer or trip admin can withdraw this proposal.';
  END IF;
  IF v_prop.status <> 'open' THEN
    RETURN;
  END IF;
  UPDATE public.plan_proposals SET status = 'withdrawn', decided_at = pg_catalog.now() WHERE id = p_proposal_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_plan_proposal(p_proposal_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_prop public.plan_proposals;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.';
  END IF;
  SELECT * INTO v_prop FROM public.plan_proposals WHERE id = p_proposal_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proposal not found.';
  END IF;
  IF NOT (SELECT private.is_trip_member(v_prop.trip_id)) THEN
    RAISE EXCEPTION 'Join this trip to apply proposals.';
  END IF;
  IF v_prop.status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved proposals can be applied.';
  END IF;
  IF v_prop.applied_at IS NOT NULL THEN
    RETURN;
  END IF;

  UPDATE public.plan_proposals
  SET applied_at = pg_catalog.now(), applied_by = v_uid
  WHERE id = p_proposal_id;

  INSERT INTO public.activity_log (trip_id, actor_id, verb, entity_type, entity_id, summary)
  VALUES (v_prop.trip_id, v_uid, 'applied_proposal', 'proposal', p_proposal_id, 'Applied approved Plan B: ' || left(v_prop.summary, 100));
END;
$$;

REVOKE ALL ON FUNCTION public.create_plan_proposal(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vote_plan_proposal(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.withdraw_plan_proposal(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.apply_plan_proposal(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_plan_proposal(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vote_plan_proposal(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_plan_proposal(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_plan_proposal(UUID) TO authenticated;

-- 2. Split & Regroup subgroup branches table
CREATE TABLE IF NOT EXISTS public.split_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  day_id UUID NOT NULL,
  meeting_point TEXT NOT NULL,
  regroup_time TEXT NOT NULL,
  branches JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (day_id, trip_id) REFERENCES public.days(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.split_groups ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.split_groups TO authenticated;

DROP POLICY IF EXISTS split_groups_select ON public.split_groups;
CREATE POLICY split_groups_select ON public.split_groups FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS split_groups_insert ON public.split_groups;
CREATE POLICY split_groups_insert ON public.split_groups FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND created_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS split_groups_update ON public.split_groups;
CREATE POLICY split_groups_update ON public.split_groups FOR UPDATE TO authenticated
  USING (created_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner', 'planner'])))
  WITH CHECK (created_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner', 'planner'])));

DROP POLICY IF EXISTS split_groups_delete ON public.split_groups;
CREATE POLICY split_groups_delete ON public.split_groups FOR DELETE TO authenticated
  USING (created_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner', 'planner'])));

NOTIFY pgrst, 'reload schema';


-- ============================================================
-- 0015-phase4-extras-and-location.sql
-- ============================================================
-- 0015: Phase 4 — Optional synced tables for packing lists, time-limited location shares,
-- passport stamps, challenges, moods, and playlist links (RLS enabled on every table).

CREATE TABLE IF NOT EXISTS public.trip_packing_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
  packed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_packing_items ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.trip_location_shares (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
ALTER TABLE public.trip_location_shares ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.trip_passport_stamps (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES public.itinerary_items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  verified_by_location BOOLEAN NOT NULL DEFAULT false,
  distance_km NUMERIC(6,1),
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, user_id)
);
ALTER TABLE public.trip_passport_stamps ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.trip_playlist_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  added_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  url TEXT NOT NULL CHECK (url ~* '^https?://'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_playlist_links ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_packing_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_location_shares TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.trip_passport_stamps TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.trip_playlist_links TO authenticated;

-- Strict RLS policies
DROP POLICY IF EXISTS packing_own ON public.trip_packing_items;
CREATE POLICY packing_own ON public.trip_packing_items FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)))
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS loc_shares_select ON public.trip_location_shares;
CREATE POLICY loc_shares_select ON public.trip_location_shares FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)) AND expires_at > pg_catalog.now());

DROP POLICY IF EXISTS loc_shares_write ON public.trip_location_shares;
CREATE POLICY loc_shares_write ON public.trip_location_shares FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS loc_shares_update ON public.trip_location_shares;
CREATE POLICY loc_shares_update ON public.trip_location_shares FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS loc_shares_delete ON public.trip_location_shares;
CREATE POLICY loc_shares_delete ON public.trip_location_shares FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS stamps_select ON public.trip_passport_stamps;
CREATE POLICY stamps_select ON public.trip_passport_stamps FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS stamps_insert ON public.trip_passport_stamps;
CREATE POLICY stamps_insert ON public.trip_passport_stamps FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS stamps_delete ON public.trip_passport_stamps;
CREATE POLICY stamps_delete ON public.trip_passport_stamps FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS playlist_select ON public.trip_playlist_links;
CREATE POLICY playlist_select ON public.trip_playlist_links FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS playlist_insert ON public.trip_playlist_links;
CREATE POLICY playlist_insert ON public.trip_playlist_links FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND added_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS playlist_delete ON public.trip_playlist_links;
CREATE POLICY playlist_delete ON public.trip_playlist_links FOR DELETE TO authenticated
  USING (added_by = (SELECT auth.uid()) OR (SELECT private.has_trip_role(trip_id, ARRAY['owner'])));

-- ============================================================================
-- 0016-trip-widgets-completion-and-celebrations.sql
-- ============================================================================

-- 0016: Trip fun widgets, member cartoon avatars, shared stop completion, and
-- per-traveller celebration markers. RLS enabled on every table.

-- 1. Per-traveller visibility preference for each fun widget -----------------
CREATE TABLE IF NOT EXISTS public.trip_widget_prefs (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  widget TEXT NOT NULL CHECK (widget IN ('mini_travellers', 'city_mascot', 'trip_plant', 'living_postcard')),
  hidden BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id, widget)
);
ALTER TABLE public.trip_widget_prefs ENABLE ROW LEVEL SECURITY;

-- 2. Cartoon rider chosen by each member (visible to the whole trip) ---------
CREATE TABLE IF NOT EXISTS public.trip_member_avatars (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  look TEXT NOT NULL DEFAULT 'explorer' CHECK (look IN ('explorer', 'foodie', 'shutter', 'chill', 'trekker', 'dreamer')),
  color TEXT NOT NULL DEFAULT 'persimmon' CHECK (color IN ('persimmon', 'cobalt', 'lime', 'sky', 'sun', 'ink')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
ALTER TABLE public.trip_member_avatars ENABLE ROW LEVEL SECURITY;

-- 3. Shared "stop done" markers ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.itinerary_item_completions (
  item_id UUID PRIMARY KEY,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  completed_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.itinerary_item_completions ENABLE ROW LEVEL SECURITY;

-- 4. Celebrations already shown to each traveller ---------------------------
CREATE TABLE IF NOT EXISTS public.trip_celebrations (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('day', 'trip')),
  ref_id TEXT NOT NULL CHECK (char_length(ref_id) BETWEEN 1 AND 64),
  celebrated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id, kind, ref_id)
);
ALTER TABLE public.trip_celebrations ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_widget_prefs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_member_avatars TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.itinerary_item_completions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_celebrations TO authenticated;

-- Widget prefs: a traveller only ever sees and edits their own choices.
DROP POLICY IF EXISTS widget_prefs_own ON public.trip_widget_prefs;
CREATE POLICY widget_prefs_own ON public.trip_widget_prefs FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)))
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)));

-- Cartoon avatars: all trip members can see each other's rider, but only edit their own.
DROP POLICY IF EXISTS member_avatars_select ON public.trip_member_avatars;
CREATE POLICY member_avatars_select ON public.trip_member_avatars FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS member_avatars_insert ON public.trip_member_avatars;
CREATE POLICY member_avatars_insert ON public.trip_member_avatars FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS member_avatars_update ON public.trip_member_avatars;
CREATE POLICY member_avatars_update ON public.trip_member_avatars FOR UPDATE TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)) AND user_id = (SELECT auth.uid()))
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS member_avatars_delete ON public.trip_member_avatars;
CREATE POLICY member_avatars_delete ON public.trip_member_avatars FOR DELETE TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)) AND user_id = (SELECT auth.uid()));

-- Stop completions: any member of the trip can mark a stop done or reopen it.
DROP POLICY IF EXISTS item_completions_select ON public.itinerary_item_completions;
CREATE POLICY item_completions_select ON public.itinerary_item_completions FOR SELECT TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

DROP POLICY IF EXISTS item_completions_insert ON public.itinerary_item_completions;
CREATE POLICY item_completions_insert ON public.itinerary_item_completions FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND completed_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS item_completions_update ON public.itinerary_item_completions;
CREATE POLICY item_completions_update ON public.itinerary_item_completions FOR UPDATE TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)))
  WITH CHECK ((SELECT private.is_trip_member(trip_id)) AND completed_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS item_completions_delete ON public.itinerary_item_completions;
CREATE POLICY item_completions_delete ON public.itinerary_item_completions FOR DELETE TO authenticated
  USING ((SELECT private.is_trip_member(trip_id)));

-- Celebrations: private per traveller so a popup is shown once per account.
DROP POLICY IF EXISTS celebrations_own ON public.trip_celebrations;
CREATE POLICY celebrations_own ON public.trip_celebrations FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)))
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT private.is_trip_member(trip_id)));

-- Realtime: let every member's screen live-sync stop completions, riders and
-- widget choices without a manual refresh.
DO $$
BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_widget_prefs; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_member_avatars; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.itinerary_item_completions; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_celebrations; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;

NOTIFY pgrst, 'reload schema';


NOTIFY pgrst, 'reload schema';



-- 0017: App versioning & release notes (`public.app_releases`).
-- Anyone can read release notes (`anon` and `authenticated`) so update prompts
-- and the "What's new" screen work even before login. Only the developer (via
-- Supabase SQL Editor / service_role secret key) can insert, edit, or delete rows.

CREATE TABLE IF NOT EXISTS public.app_releases (
  version TEXT PRIMARY KEY CHECK (version ~ '^\d+\.\d+\.\d+$'),
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  changes JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(changes) = 'array'),
  is_major BOOLEAN NOT NULL DEFAULT false,
  is_required BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS app_releases_date_idx
  ON public.app_releases (date DESC, version DESC);

CREATE OR REPLACE FUNCTION public.set_app_releases_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_app_releases_updated_at ON public.app_releases;
CREATE TRIGGER trg_app_releases_updated_at
  BEFORE UPDATE ON public.app_releases
  FOR EACH ROW
  EXECUTE FUNCTION public.set_app_releases_updated_at();

ALTER TABLE public.app_releases ENABLE ROW LEVEL SECURITY;

-- Strict read-only access for app clients; write privileges reserved for developer/service role.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.app_releases FROM anon, authenticated;
GRANT SELECT ON public.app_releases TO anon, authenticated;

DROP POLICY IF EXISTS app_releases_public_read ON public.app_releases;
CREATE POLICY app_releases_public_read
  ON public.app_releases
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Seed initial 1.0.0 release (idempotent).
INSERT INTO public.app_releases (version, date, title, changes, is_major, is_required)
VALUES (
  '1.0.0',
  '2026-12-28',
  'First full release for India group trips',
  '[
    "Private trip rooms with 8-character invite codes, WhatsApp links, QR codes, and QR scanning.",
    "Saved friends directory with consent-based friend requests, private phone sharing, and quick re-invite.",
    "India State/UT & city search, Geoapify places explorer, MapLibre maps, and shared itinerary voting.",
    "Expense splitting in ₹ (en-IN), UPI QR settle-up, cash tracking, road trip calculator, and private budgets.",
    "Real-time trip chat with replies, reactions, photos, pinned messages, and offline retry queue.",
    "Plan B replanning, Split & Regroup, offline Today view, ticket vault, 112 safety card, and fun trip games.",
    "App versioning, What''s new history, safe update prompts, and Android TWA install readiness."
  ]'::jsonb,
  true,
  false
)
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';

