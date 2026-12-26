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
