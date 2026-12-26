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
