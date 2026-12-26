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
