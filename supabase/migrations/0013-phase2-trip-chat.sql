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
