-- 0017: App versioning & release notes (`public.app_releases`).
-- Anyone can read release notes (`anon` and `authenticated`) so update prompts
-- and the "What's new" screen work even before login. Only the developer (via
-- Supabase SQL Editor / service_role secret key) can insert, edit, or delete rows.

CREATE TABLE IF NOT EXISTS public.app_releases (
  version TEXT PRIMARY KEY CHECK (version ~ '^\d+\.\d+\.\d+$'),
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  changes JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(changes) = 'array'),
  is_major BOOLEAN NOT NULL DEFAULT false,
  is_required BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS app_releases_date_idx
  ON public.app_releases (date DESC, version DESC);

CREATE OR REPLACE FUNCTION public.set_app_releases_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_app_releases_updated_at ON public.app_releases;
CREATE TRIGGER trg_app_releases_updated_at
  BEFORE UPDATE ON public.app_releases
  FOR EACH ROW
  EXECUTE FUNCTION public.set_app_releases_updated_at();

ALTER TABLE public.app_releases ENABLE ROW LEVEL SECURITY;

-- Strict read-only access for app clients; write privileges reserved for developer/service role.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.app_releases FROM anon, authenticated;
GRANT SELECT ON public.app_releases TO anon, authenticated;

DROP POLICY IF EXISTS app_releases_public_read ON public.app_releases;
CREATE POLICY app_releases_public_read
  ON public.app_releases
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Seed initial 1.0.0 release (idempotent).
INSERT INTO public.app_releases (version, date, title, changes, is_major, is_required)
VALUES (
  '1.0.0',
  '2026-12-28',
  'First full release for India group trips',
  '[
    "Private trip rooms with 8-character invite codes, WhatsApp links, QR codes, and QR scanning.",
    "Saved friends directory with consent-based friend requests, private phone sharing, and quick re-invite.",
    "India State/UT & city search, Geoapify places explorer, MapLibre maps, and shared itinerary voting.",
    "Expense splitting in ₹ (en-IN), UPI QR settle-up, cash tracking, road trip calculator, and private budgets.",
    "Real-time trip chat with replies, reactions, photos, pinned messages, and offline retry queue.",
    "Plan B replanning, Split & Regroup, offline Today view, ticket vault, 112 safety card, and fun trip games.",
    "App versioning, What''s new history, safe update prompts, and Android TWA install readiness."
  ]'::jsonb,
  true,
  false
)
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
