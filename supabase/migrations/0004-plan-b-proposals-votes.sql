-- plan_proposals table
CREATE TABLE IF NOT EXISTS public.plan_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  day_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('weather','closure','delay','energy')),
  trigger JSONB NOT NULL,
  summary TEXT NOT NULL,
  rationale JSONB NOT NULL DEFAULT '[]'::jsonb,
  diff JSONB NOT NULL DEFAULT '[]'::jsonb,
  ops JSONB NOT NULL CHECK (jsonb_typeof(ops) = 'array'),
  before_snapshot JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected','withdrawn','expired')),
  threshold NUMERIC(3,2) NOT NULL CHECK (threshold BETWEEN 0.50 AND 0.90),
  eligible_count INT NOT NULL CHECK (eligible_count >= 1),
  required_approvals INT NOT NULL CHECK (required_approvals >= 1),
  proposed_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  decided_at TIMESTAMPTZ,
  applied_at TIMESTAMPTZ,
  applied_by UUID REFERENCES public.profiles(id),
  UNIQUE (id, trip_id),
  FOREIGN KEY (day_id, trip_id) REFERENCES public.days(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.plan_proposals ENABLE ROW LEVEL SECURITY;

-- proposal_votes table
CREATE TABLE IF NOT EXISTS public.proposal_votes (
  proposal_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vote TEXT NOT NULL CHECK (vote IN ('approve','reject')),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, user_id),
  FOREIGN KEY (proposal_id, trip_id) REFERENCES public.plan_proposals(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.proposal_votes ENABLE ROW LEVEL SECURITY;
