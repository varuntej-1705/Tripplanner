-- bookings table
CREATE TABLE IF NOT EXISTS public.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('flight','train','bus','ferry','stay','car','restaurant','ticket','other')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  provider TEXT,
  confirmation_code TEXT,
  visibility TEXT NOT NULL DEFAULT 'group' CHECK (visibility IN ('group','private')),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  address TEXT,
  lat DOUBLE PRECISION CHECK (lat IS NULL OR (lat BETWEEN -90 AND 90)),
  lng DOUBLE PRECISION CHECK (lng IS NULL OR (lng BETWEEN -180 AND 180)),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, trip_id),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at)
);
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

-- booking_files table
CREATE TABLE IF NOT EXISTS public.booking_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (booking_id, trip_id) REFERENCES public.bookings(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.booking_files ENABLE ROW LEVEL SECURITY;

-- recap_photos table
CREATE TABLE IF NOT EXISTS public.recap_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  itinerary_item_id UUID,
  storage_path TEXT NOT NULL UNIQUE,
  caption TEXT,
  taken_on DATE,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (itinerary_item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE SET NULL (itinerary_item_id)
);
ALTER TABLE public.recap_photos ENABLE ROW LEVEL SECURITY;

-- trip_recaps table
CREATE TABLE IF NOT EXISTS public.trip_recaps (
  trip_id UUID PRIMARY KEY REFERENCES public.trips(id) ON DELETE CASCADE,
  title TEXT,
  story TEXT,
  highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_recaps ENABLE ROW LEVEL SECURITY;

-- travel_legs table
CREATE TABLE IF NOT EXISTS public.travel_legs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  day_id UUID NOT NULL,
  from_item_id UUID NOT NULL,
  to_item_id UUID NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('foot','car','bike')),
  distance_m INT NOT NULL CHECK (distance_m >= 0),
  duration_s INT NOT NULL CHECK (duration_s >= 0),
  geometry JSONB,
  source TEXT NOT NULL CHECK (source IN ('ors','estimate')),
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (from_item_id, to_item_id, mode),
  FOREIGN KEY (day_id, trip_id) REFERENCES public.days(id, trip_id) ON DELETE CASCADE,
  FOREIGN KEY (from_item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE CASCADE,
  FOREIGN KEY (to_item_id, trip_id) REFERENCES public.itinerary_items(id, trip_id) ON DELETE CASCADE
);
ALTER TABLE public.travel_legs ENABLE ROW LEVEL SECURITY;

-- weather_snapshots table
CREATE TABLE IF NOT EXISTS public.weather_snapshots (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  payload JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, date)
);
ALTER TABLE public.weather_snapshots ENABLE ROW LEVEL SECURITY;

-- activity_log table
CREATE TABLE IF NOT EXISTS public.activity_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id),
  verb TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
