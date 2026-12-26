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

NOTIFY pgrst, 'reload schema';
