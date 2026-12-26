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
