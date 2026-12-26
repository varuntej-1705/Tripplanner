import type { Backend } from "@/lib/data/backend";
import type {
  Booking,
  CreateTripInput,
  PlanProposal,
  Profile,
  Trip,
  TripBundle,
  TripInvite,
  TripSummary,
} from "@/lib/data/types";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Browser-safe Supabase backend adapter.
 *
 * Previously this file incorrectly used `"use server"` + `import "server-only"` while
 * exporting a non-function object (`remoteBackend`), which Next.js 16 Turbopack compiled
 * into a broken `createServerReference` stub on every page and caused `TypeError` crashes
 * when `NEXT_PUBLIC_DATA_BACKEND=supabase`.
 *
 * Identity (`getCurrentUser`, `signOut`, `updateProfile`) and basic trip listing/creation
 * are wired cleanly to `@supabase/ssr`; remaining trip-room mutations fail loudly with a
 * clear message until migrations 0001–0006 and the remaining RPCs are applied.
 */

function notImplemented(feature: string): never {
  throw new Error(
    `Supabase backend for "${feature}" isn't implemented yet. Run migrations 0001–0006 and keep NEXT_PUBLIC_DATA_BACKEND=sample until the remaining RPCs are wired.`,
  );
}

function mapTripRow(row: Record<string, unknown>): Trip {
  return {
    id: String(row.id),
    name: String(row.name),
    destinationName: String(row.destination_name ?? row.destinationName ?? ""),
    destinationLat: Number(row.destination_lat ?? row.destinationLat ?? 0),
    destinationLng: Number(row.destination_lng ?? row.destinationLng ?? 0),
    timezone: String(row.timezone ?? "Asia/Kolkata"),
    startDate: String(row.start_date ?? row.startDate ?? ""),
    endDate: String(row.end_date ?? row.endDate ?? ""),
    currency: String(row.currency ?? "INR"),
    approvalThreshold: Number(row.approval_threshold ?? row.approvalThreshold ?? 0.5),
    status: (row.status as Trip["status"]) ?? "planning",
    cover: String(row.cover ?? "persimmon"),
    createdBy: String(row.created_by ?? row.createdBy ?? ""),
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? new Date().toISOString()),
  };
}

export const remoteBackend: Backend = {
  kind: "supabase",

  async getCurrentUser(): Promise<Profile | null> {
    if (!isSupabaseConfigured() || typeof window === "undefined") return null;
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.auth.getUser();
      if (error || !data?.user) return null;
      const u = data.user;
      const metadata = (u.user_metadata ?? {}) as Record<string, unknown>;
      const displayName =
        (typeof metadata.display_name === "string" && metadata.display_name.trim()) ||
        (typeof metadata.full_name === "string" && metadata.full_name.trim()) ||
        u.email?.split("@")[0] ||
        "Traveller";
      return {
        id: u.id,
        displayName,
        email: u.email ?? null,
        avatarUrl: typeof metadata.avatar_url === "string" ? metadata.avatar_url : null,
        accent: typeof metadata.accent === "string" ? metadata.accent : "persimmon",
      };
    } catch {
      return null;
    }
  },

  async listProfiles(): Promise<Profile[]> {
    return [];
  },

  async signInAs(): Promise<void> {
    throw new Error("Sample identity switching is disabled in Supabase mode.");
  },

  async signOut(): Promise<void> {
    if (!isSupabaseConfigured() || typeof window === "undefined") return;
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut({ scope: "local" });
  },

  async updateProfile(patch): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData.user) throw new Error("Sign in to continue.");
    const updates: Record<string, string> = {};
    if (patch.displayName !== undefined) updates.display_name = patch.displayName.trim();
    if (patch.accent !== undefined) updates.accent = patch.accent;
    const { error } = await supabase.from("profiles").update(updates).eq("id", userData.user.id);
    if (error) throw new Error(error.message);
  },

  async listTrips(): Promise<TripSummary[]> {
    if (!isSupabaseConfigured() || typeof window === "undefined") return [];
    const supabase = createSupabaseBrowserClient();
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData.user) return [];

    const { data: memberships, error: memErr } = await supabase
      .from("trip_members")
      .select("role, trips (*)")
      .eq("user_id", userData.user.id);
    if (memErr || !memberships) return [];

    const out: TripSummary[] = [];
    for (const row of memberships) {
      const joined = Array.isArray(row.trips) ? row.trips[0] : row.trips;
      if (!joined || typeof joined !== "object") continue;
      out.push({
        trip: mapTripRow(joined as Record<string, unknown>),
        role: row.role as TripSummary["role"],
        memberCount: 1,
        memberNames: [],
        itemCount: 0,
        openIdeas: 0,
        nextUp: null,
      });
    }
    return out;
  },

  async getTripBundle(): Promise<TripBundle> {
    return notImplemented("getTripBundle");
  },

  async createTrip(input: CreateTripInput): Promise<Trip> {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("create_trip", { p_trip: input });
    if (error) throw new Error(error.message);
    return mapTripRow(data as Record<string, unknown>);
  },

  async updateTrip(): Promise<void> {
    notImplemented("updateTrip");
  },
  async deleteTrip(): Promise<void> {
    notImplemented("deleteTrip");
  },
  async setMemberRole(): Promise<void> {
    notImplemented("setMemberRole");
  },
  async removeMember(): Promise<void> {
    notImplemented("removeMember");
  },
  async leaveTrip(): Promise<void> {
    notImplemented("leaveTrip");
  },
  async createInvite(): Promise<TripInvite> {
    return notImplemented("createInvite");
  },
  async revokeInvite(): Promise<void> {
    notImplemented("revokeInvite");
  },
  async getInvitePreview() {
    return null;
  },
  async acceptInvite(): Promise<{ tripId: string }> {
    return notImplemented("acceptInvite");
  },

  async updatePace(): Promise<void> {
    notImplemented("updatePace");
  },
  async addSuggestion(): Promise<void> {
    notImplemented("addSuggestion");
  },
  async voteSuggestion(): Promise<void> {
    notImplemented("voteSuggestion");
  },
  async setSuggestionStatus(): Promise<void> {
    notImplemented("setSuggestionStatus");
  },
  async scheduleSuggestion(): Promise<void> {
    notImplemented("scheduleSuggestion");
  },
  async createItem(): Promise<void> {
    notImplemented("createItem");
  },
  async updateItem(): Promise<void> {
    notImplemented("updateItem");
  },
  async cancelItem(): Promise<void> {
    notImplemented("cancelItem");
  },
  async deleteItem(): Promise<void> {
    notImplemented("deleteItem");
  },
  async reorderDay(): Promise<void> {
    notImplemented("reorderDay");
  },
  async setParticipation(): Promise<void> {
    notImplemented("setParticipation");
  },
  async updateDay(): Promise<void> {
    notImplemented("updateDay");
  },

  async saveExpense(): Promise<void> {
    notImplemented("saveExpense");
  },
  async deleteExpense(): Promise<void> {
    notImplemented("deleteExpense");
  },
  async recordSettlement(): Promise<void> {
    notImplemented("recordSettlement");
  },
  async deleteSettlement(): Promise<void> {
    notImplemented("deleteSettlement");
  },
  async setMyBudget(): Promise<void> {
    notImplemented("setMyBudget");
  },

  async createProposal(): Promise<PlanProposal> {
    return notImplemented("createProposal");
  },
  async voteProposal(): Promise<void> {
    notImplemented("voteProposal");
  },
  async withdrawProposal(): Promise<void> {
    notImplemented("withdrawProposal");
  },
  async applyProposal(): Promise<void> {
    notImplemented("applyProposal");
  },
  async saveLegs(): Promise<void> {
    notImplemented("saveLegs");
  },

  async saveBooking(): Promise<Booking> {
    return notImplemented("saveBooking");
  },
  async deleteBooking(): Promise<void> {
    notImplemented("deleteBooking");
  },
  async uploadBookingFile(): Promise<void> {
    notImplemented("uploadBookingFile");
  },
  async deleteBookingFile(): Promise<void> {
    notImplemented("deleteBookingFile");
  },
  async getBookingFileUrl(): Promise<string | null> {
    return null;
  },
  async saveRecap(): Promise<void> {
    notImplemented("saveRecap");
  },
  async addRecapPhoto(): Promise<void> {
    notImplemented("addRecapPhoto");
  },
  async updateRecapPhoto(): Promise<void> {
    notImplemented("updateRecapPhoto");
  },
  async deleteRecapPhoto(): Promise<void> {
    notImplemented("deleteRecapPhoto");
  },
  async getRecapPhotoUrl(): Promise<string | null> {
    return null;
  },
};
