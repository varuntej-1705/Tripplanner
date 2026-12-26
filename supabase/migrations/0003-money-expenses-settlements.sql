-- expenses table
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  paid_by UUID NOT NULL REFERENCES public.profiles(id),
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('food','transport','stay','activity','shopping','other')),
  itinerary_item_id UUID,
  split_mode TEXT NOT NULL DEFAULT 'equal' CHECK (split_mode IN ('equal','exact','shares')),
  spent_on DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id),
  FOREIGN KEY (itinerary_item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE SET NULL (itinerary_item_id)
);
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

-- expense_participants table
CREATE TABLE IF NOT EXISTS public.expense_participants (
  expense_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  share_minor BIGINT NOT NULL CHECK (share_minor >= 0),
  weight NUMERIC CHECK (weight IS NULL OR weight > 0),
  PRIMARY KEY (expense_id, user_id),
  FOREIGN KEY (expense_id, trip_id) REFERENCES public.expenses(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.expense_participants ENABLE ROW LEVEL SECURITY;

-- settlements table
CREATE TABLE IF NOT EXISTS public.settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  from_user UUID NOT NULL REFERENCES public.profiles(id),
  to_user UUID NOT NULL REFERENCES public.profiles(id),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  method TEXT NOT NULL DEFAULT 'other',
  note TEXT,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_user <> to_user)
);
ALTER TABLE public.settlements ENABLE ROW LEVEL SECURITY;

-- private.budget_limits: NOT exposed via PostgREST or Realtime; accessed only by self-scoped RPCs.
CREATE TABLE IF NOT EXISTS private.budget_limits (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  limit_minor BIGINT NOT NULL CHECK (limit_minor > 0),
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  alert_threshold_pct INT NOT NULL DEFAULT 80 CHECK (alert_threshold_pct BETWEEN 50 AND 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
ALTER TABLE private.budget_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.budget_limits FORCE ROW LEVEL SECURITY;
