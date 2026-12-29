-- 0018: Seed full Quorum release history (v1.0.0 through v1.5.0).
-- Idempotent so running it multiple times safely keeps existing developer edits.

INSERT INTO public.app_releases (version, date, title, changes, is_major, is_required)
VALUES
  (
    '1.0.0',
    '2026-12-26',
    'First full release for India group trips',
    '[
      "Private trip rooms with 8-character invite codes, WhatsApp links, QR codes, and QR scanning.",
      "Saved friends directory with consent-based friend requests, private phone sharing, and quick re-invite.",
      "India State/UT & city search, Geoapify places explorer, MapLibre maps, and shared itinerary voting.",
      "Expense splitting in ₹ (en-IN), UPI QR settle-up, cash tracking, road trip calculator, and private budgets."
    ]'::jsonb,
    true,
    false
  ),
  (
    '1.1.0',
    '2026-12-27',
    'Live trip chat, Plan B & group extras',
    '[
      "Launched private real-time chat with replies, reactions, photos, pinned messages on Today, admin controls, and offline retry queue.",
      "Added Plan B weather/delay replanning and Split & Regroup branches with separate cost estimates and meeting pins.",
      "Added ticket vault, offline Today guide, packing list, nearby essentials, 112 safety card, swipe-to-vote, passport stamps, and group games."
    ]'::jsonb,
    false,
    false
  ),
  (
    '1.2.0',
    '2026-12-28',
    'Versioning, safe updates & Android install readiness',
    '[
      "Added semantic release tracking with a read-only release log and What''s new page inside Settings.",
      "Added safe update prompts with unsaved-input protection and optional required-update handling.",
      "Prepared installable PWA assets, offline fallback page, assetlinks.json, and Bubblewrap TWA configuration."
    ]'::jsonb,
    false,
    false
  ),
  (
    '1.3.0',
    '2026-12-28',
    'Clothbound City Book & refined notifications',
    '[
      "Rebuilt City Book with realistic page curl, hardcover spine, contents, search, trip wishlist, and direct Google Maps navigation.",
      "Added a windowed and fullscreen toggle on mobile, subtle page-turn sound controls, and reduced-motion support.",
      "Refreshed app notifications with cleaner centered light and dark styling."
    ]'::jsonb,
    false,
    false
  ),
  (
    '1.4.0',
    '2026-12-29',
    'Verified place accuracy for every Indian city',
    '[
      "Added one shared server-side boundary and 50 km distance guard across Places, City Book, map pins, Scratch to Reveal, and suggestions.",
      "Matched photos and descriptions strictly by Wikidata/Wikipedia ID and coordinates, removing duplicates and non-tourist businesses.",
      "Flagged already-saved trip stops outside the selected city without deleting them automatically."
    ]'::jsonb,
    false,
    false
  ),
  (
    '1.5.0',
    '2026-12-29',
    'Rail-track intro guide & South India refresh',
    '[
      "Rebuilt the pre-login intro page with a vertical twin-rail track, cross-tie sleepers, moving express coach, and clickable station stops.",
      "Signed-out visitors now always start on the intro guide; signed-in users open the Landing page and can revisit Settings → About Quorum anytime.",
      "Refreshed intro and landing showcase destinations with popular South Indian cities: Chennai, Mysuru, Munnar, Puducherry, and Madurai."
    ]'::jsonb,
    true,
    false
  )
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
