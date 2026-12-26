CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Non-exposed schema for private tables (e.g. budget_limits) and RLS helper functions.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

-- profiles table
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 60),
  avatar_url TEXT,
  accent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Trigger helper kept in non-exposed `private` schema so it is never a public RPC.
CREATE OR REPLACE FUNCTION private.handle_auth_user_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name TEXT;
BEGIN
  v_name := COALESCE(
    NULLIF(left(btrim(split_part(COALESCE(NEW.email, ''), '@', 1)), 60), ''),
    'Traveller'
  );
  INSERT INTO public.profiles (id, display_name, avatar_url, accent)
  VALUES (NEW.id, v_name, NULL, 'persimmon')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.handle_auth_user_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS auth_user_insert_trigger ON auth.users;
CREATE TRIGGER auth_user_insert_trigger
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.handle_auth_user_insert();

-- trips table
CREATE TABLE IF NOT EXISTS public.trips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  destination_name TEXT NOT NULL CHECK (char_length(destination_name) BETWEEN 1 AND 120),
  destination_lat DOUBLE PRECISION CHECK (destination_lat BETWEEN -90 AND 90),
  destination_lng DOUBLE PRECISION CHECK (destination_lng BETWEEN -180 AND 180),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  approval_threshold NUMERIC(3,2) NOT NULL DEFAULT 0.50 CHECK (approval_threshold BETWEEN 0.50 AND 0.90),
  status TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('planning','active','recap','archived')),
  cover TEXT NOT NULL DEFAULT 'persimmon',
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date AND (end_date - start_date) <= 45)
);
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;

-- trip_members table
CREATE TABLE IF NOT EXISTS public.trip_members (
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','planner','member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
ALTER TABLE public.trip_members ENABLE ROW LEVEL SECURITY;

-- trip_invites table (no direct table access; accessed only via SECURITY DEFINER RPCs)
CREATE TABLE IF NOT EXISTS public.trip_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('planner','member')),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  expires_at TIMESTAMPTZ NOT NULL,
  max_uses INT NOT NULL DEFAULT 10 CHECK (max_uses BETWEEN 1 AND 100),
  use_count INT NOT NULL DEFAULT 0 CHECK (use_count >= 0 AND use_count <= max_uses),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_invites ENABLE ROW LEVEL SECURITY;
