-- days table
CREATE TABLE IF NOT EXISTS public.days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  start_time TIME NOT NULL DEFAULT '09:00',
  delay_minutes INT NOT NULL DEFAULT 0 CHECK (delay_minutes BETWEEN 0 AND 480),
  title TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (trip_id, date),
  UNIQUE (id, trip_id)
);
ALTER TABLE public.days ENABLE ROW LEVEL SECURITY;

-- places table
CREATE TABLE IF NOT EXISTS public.places (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  category TEXT NOT NULL CHECK (category IN ('sight','food','stay','transport','activity','nightlife','nature','other')),
  address TEXT,
  lat DOUBLE PRECISION CHECK (lat IS NULL OR (lat BETWEEN -90 AND 90)),
  lng DOUBLE PRECISION CHECK (lng IS NULL OR (lng BETWEEN -180 AND 180)),
  external_url TEXT,
  notes TEXT,
  indoor BOOLEAN NOT NULL DEFAULT false,
  estimated_cost_minor BIGINT CHECK (estimated_cost_minor IS NULL OR estimated_cost_minor >= 0),
  estimated_duration_minutes INT CHECK (estimated_duration_minutes IS NULL OR (estimated_duration_minutes BETWEEN 0 AND 1440)),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id)
);
ALTER TABLE public.places ENABLE ROW LEVEL SECURITY;

-- suggestions table
CREATE TABLE IF NOT EXISTS public.suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  place_id UUID NOT NULL,
  preferred_day_id UUID,
  proposed_by UUID NOT NULL REFERENCES public.profiles(id),
  pitch TEXT CHECK (pitch IS NULL OR char_length(pitch) <= 280),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','scheduled','declined','withdrawn')),
  outcome TEXT,
  scheduled_item_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id),
  FOREIGN KEY (place_id, trip_id) REFERENCES public.places(id, trip_id) ON DELETE CASCADE,
  FOREIGN KEY (preferred_day_id, trip_id) REFERENCES public.days(id, trip_id) ON DELETE SET NULL (preferred_day_id)
);
ALTER TABLE public.suggestions ENABLE ROW LEVEL SECURITY;

-- suggestion_votes table
CREATE TABLE IF NOT EXISTS public.suggestion_votes (
  suggestion_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  value SMALLINT NOT NULL CHECK (value IN (-1, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (suggestion_id, user_id),
  FOREIGN KEY (suggestion_id, trip_id) REFERENCES public.suggestions(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.suggestion_votes ENABLE ROW LEVEL SECURITY;

-- itinerary_items table
CREATE TABLE IF NOT EXISTS public.itinerary_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  day_id UUID NOT NULL,
  place_id UUID,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  kind TEXT NOT NULL DEFAULT 'activity' CHECK (kind IN ('activity','food','transport','stay','note')),
  position INT NOT NULL DEFAULT 0 CHECK (position >= 0),
  duration_minutes INT NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 0 AND 1440),
  fixed_start_time TIME,
  is_fixed BOOLEAN NOT NULL DEFAULT false,
  indoor BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  cost_estimate_minor BIGINT CHECK (cost_estimate_minor IS NULL OR cost_estimate_minor >= 0),
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','suggestion','plan_b')),
  source_suggestion_id UUID,
  source_user_id UUID REFERENCES public.profiles(id),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id),
  FOREIGN KEY (day_id, trip_id) REFERENCES public.days(id, trip_id) ON DELETE CASCADE,
  FOREIGN KEY (place_id, trip_id) REFERENCES public.places(id, trip_id) ON DELETE SET NULL (place_id)
);
ALTER TABLE public.itinerary_items ENABLE ROW LEVEL SECURITY;

-- itinerary_item_participants table
CREATE TABLE IF NOT EXISTS public.itinerary_item_participants (
  item_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in' CHECK (status IN ('in','out')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, user_id),
  FOREIGN KEY (item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.itinerary_item_participants ENABLE ROW LEVEL SECURITY;

-- member_pace table
CREATE TABLE IF NOT EXISTS public.member_pace (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  max_walking_minutes INT NOT NULL DEFAULT 90 CHECK (max_walking_minutes BETWEEN 30 AND 360),
  earliest_start TIME NOT NULL DEFAULT '09:00',
  latest_end TIME NOT NULL DEFAULT '22:00',
  energy_profile TEXT NOT NULL DEFAULT 'moderate' CHECK (energy_profile IN ('low','moderate','high')),
  needs_rest_breaks BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
ALTER TABLE public.member_pace ENABLE ROW LEVEL SECURITY;
