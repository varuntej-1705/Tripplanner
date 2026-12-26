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
