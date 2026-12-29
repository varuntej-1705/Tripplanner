import "server-only";
import { getVerifiedClaims } from "@/lib/supabase/server";
import { isSupabaseBackend } from "@/lib/supabase/env";

interface TripRow {
  id: string;
  status: string;
  start_date: string;
}

/**
 * For signed-in Supabase users, picks the best trip to open straight on Today:
 * prefers an `active` trip, then the latest `planning` trip, then any most-recent
 * trip. Returns `/trips` when the user has no trips yet or `null` when signed out.
 */
export async function resolveSignedInTodayPath(): Promise<string | null> {
  if (!isSupabaseBackend()) return null;

  const { supabase, claims } = await getVerifiedClaims();
  if (!supabase || !claims) return null;

  try {
    const { data, error } = await supabase
      .from("trips")
      .select("id, status, start_date")
      .order("start_date", { ascending: false })
      .limit(20);

    if (error || !data || data.length === 0) return "/trips";

    const rows = data as TripRow[];
    const active = rows.find((r) => r.status === "active");
    const planning = rows.find((r) => r.status === "planning");
    const chosen = active ?? planning ?? rows[0];
    return chosen ? `/trips/${chosen.id}/today` : "/trips";
  } catch {
    return "/trips";
  }
}
