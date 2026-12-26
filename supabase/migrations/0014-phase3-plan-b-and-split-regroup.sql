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
