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
