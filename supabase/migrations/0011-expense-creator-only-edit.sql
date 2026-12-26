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
