import { requestJoinByCodeAction } from "@/app/actions/rooms";
import type { Backend, BookingInput, ExpenseInput, ItemInput, ItemPatch, LegInput, SettlementInput, SuggestionInput, TripPatch } from "@/lib/data/backend";
import type {
  ActivityEntry,
  Booking,
  BookingFile,
  BudgetLimit,
  CreateTripInput,
  Day,
  Expense,
  ExpenseParticipant,
  FoodPreference,
  FriendsDirectory,
  ID,
  ItineraryItem,
  ItemKind,
  JoinByCodeResult,
  JoinRequest,
  MemberPace,
  PayeeUpiInfo,
  Place,
  PlanProposal,
  Profile,
  ProposalVote,
  RecapPhoto,
  Role,
  Settlement,
  SettlementReminder,
  Suggestion,
  SuggestionVote,
  TravelLeg,
  TravelBadge,
  Trip,
  TripBundle,
  TripInvite,
  TripJoinCodeInfo,
  TripMember,
  TripRecap,
  TripSummary,
  UpdateMyProfileInput,
  UserUpiInfo,
  WeatherDay,
  WeatherSnapshot,
} from "@/lib/data/types";
import { CARTOON_LOOKS, WIDGET_KEYS, type CartoonLook, type WidgetKey } from "@/lib/data/types";
import { formatDayDate, todayInTimezone } from "@/lib/domain/time";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Browser-safe Supabase backend adapter (RLS applies to every query).
 * Talks directly to PostgREST / Auth / SECURITY DEFINER RPCs using the user's
 * cookie-backed `@supabase/ssr` session.
 */

type Row = Record<string, unknown>;

function asStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : v === null || v === undefined ? fallback : String(v);
}

function asOptStr(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function asNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asOptNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mapProfile(r: Row): Profile {
  const interests = Array.isArray(r.travel_interests)
    ? r.travel_interests.filter((x): x is string => typeof x === "string")
    : undefined;
  return {
    id: asStr(r.id),
    displayName: asStr(r.display_name, "Traveller"),
    avatarUrl: asOptStr(r.avatar_url),
    accent: asStr(r.accent, "persimmon"),
    homeCity: asOptStr(r.home_city),
    bio: asOptStr(r.bio),
    travelBadge: (asOptStr(r.travel_badge) ?? null) as TravelBadge | null,
    foodPreference: (asOptStr(r.food_preference) ?? undefined) as FoodPreference | undefined,
    travelInterests: interests,
  };
}

function mapFullProfile(r: Row, email?: string | null): Profile {
  return {
    id: asStr(r.id),
    displayName: asStr(r.displayName ?? r.display_name, "Traveller"),
    email: email ?? null,
    avatarUrl: asOptStr(r.avatarUrl ?? r.avatar_url),
    accent: asStr(r.accent, "persimmon"),
    homeCity: asOptStr(r.homeCity ?? r.home_city),
    bio: asOptStr(r.bio),
    travelBadge: (asOptStr(r.travelBadge ?? r.travel_badge) ?? null) as TravelBadge | null,
    foodPreference: asStr(r.foodPreference ?? r.food_preference, "any") as FoodPreference,
    travelInterests: Array.isArray(r.travelInterests)
      ? r.travelInterests.filter((x): x is string => typeof x === "string")
      : [],
    phoneNumber: asOptStr(r.phoneNumber),
    showPhone: Boolean(r.showPhone),
  };
}

function mapTrip(r: Row): Trip {
  return {
    id: asStr(r.id),
    name: asStr(r.name),
    destinationName: asStr(r.destination_name),
    destinationLat: asNum(r.destination_lat),
    destinationLng: asNum(r.destination_lng),
    timezone: asStr(r.timezone, "Asia/Kolkata"),
    startDate: asStr(r.start_date),
    endDate: asStr(r.end_date),
    currency: asStr(r.currency, "INR"),
    approvalThreshold: asNum(r.approval_threshold, 0.5),
    status: (asStr(r.status, "planning") as Trip["status"]),
    cover: asStr(r.cover, "persimmon"),
    createdBy: asStr(r.created_by),
    createdAt: asStr(r.created_at, new Date().toISOString()),
    updatedAt: asStr(r.updated_at, new Date().toISOString()),
  };
}

function mapDay(r: Row): Day {
  return {
    id: asStr(r.id),
    tripId: asStr(r.trip_id),
    date: asStr(r.date),
    startTime: asStr(r.start_time, "09:00").slice(0, 5),
    delayMinutes: asNum(r.delay_minutes),
    title: asOptStr(r.title),
    notes: asOptStr(r.notes),
  };
}

function mapPlace(r: Row): Place {
  return {
    id: asStr(r.id),
    tripId: asStr(r.trip_id),
    name: asStr(r.name),
    category: asStr(r.category, "other") as Place["category"],
    address: asOptStr(r.address),
    lat: asOptNum(r.lat),
    lng: asOptNum(r.lng),
    externalUrl: asOptStr(r.external_url),
    notes: asOptStr(r.notes),
    indoor: Boolean(r.indoor),
    estimatedCostMinor: asOptNum(r.estimated_cost_minor),
    estimatedDurationMinutes: asOptNum(r.estimated_duration_minutes),
    createdBy: asStr(r.created_by),
    createdAt: asStr(r.created_at),
  };
}

function mapSuggestion(r: Row): Suggestion {
  return {
    id: asStr(r.id),
    tripId: asStr(r.trip_id),
    placeId: asStr(r.place_id),
    preferredDayId: asOptStr(r.preferred_day_id),
    proposedBy: asStr(r.proposed_by),
    pitch: asOptStr(r.pitch),
    status: asStr(r.status, "open") as Suggestion["status"],
    outcome: asOptStr(r.outcome),
    scheduledItemId: asOptStr(r.scheduled_item_id),
    createdAt: asStr(r.created_at),
    updatedAt: asStr(r.updated_at),
  };
}

function mapItem(r: Row): ItineraryItem {
  return {
    id: asStr(r.id),
    tripId: asStr(r.trip_id),
    dayId: asStr(r.day_id),
    placeId: asOptStr(r.place_id),
    title: asStr(r.title),
    kind: asStr(r.kind, "activity") as ItemKind,
    position: asNum(r.position),
    durationMinutes: asNum(r.duration_minutes, 60),
    fixedStartTime: r.fixed_start_time ? asStr(r.fixed_start_time).slice(0, 5) : null,
    isFixed: Boolean(r.is_fixed),
    indoor: Boolean(r.indoor),
    notes: asOptStr(r.notes),
    costEstimateMinor: asOptNum(r.cost_estimate_minor),
    status: asStr(r.status, "confirmed") as ItineraryItem["status"],
    source: asStr(r.source, "manual") as ItineraryItem["source"],
    sourceSuggestionId: asOptStr(r.source_suggestion_id),
    sourceUserId: asOptStr(r.source_user_id),
    createdBy: asStr(r.created_by),
    createdAt: asStr(r.created_at),
    updatedAt: asStr(r.updated_at),
  };
}

function mapBooking(r: Row): Booking {
  return {
    id: asStr(r.id),
    tripId: asStr(r.trip_id),
    kind: asStr(r.kind, "other") as Booking["kind"],
    title: asStr(r.title),
    provider: asOptStr(r.provider),
    confirmationCode: asOptStr(r.confirmation_code),
    visibility: asStr(r.visibility, "group") as Booking["visibility"],
    startsAt: asOptStr(r.starts_at),
    endsAt: asOptStr(r.ends_at),
    address: asOptStr(r.address),
    lat: asOptNum(r.lat),
    lng: asOptNum(r.lng),
    notes: asOptStr(r.notes),
    createdBy: asStr(r.created_by),
    createdAt: asStr(r.created_at),
    updatedAt: asStr(r.updated_at),
  };
}

function mapRecap(r: Row): TripRecap {
  const rawHighlights = r.highlights;
  const highlights = Array.isArray(rawHighlights) ? rawHighlights.filter((h): h is string => typeof h === "string") : [];
  return {
    tripId: asStr(r.trip_id),
    title: asOptStr(r.title),
    story: asOptStr(r.story),
    highlights,
    updatedBy: asOptStr(r.updated_by),
    updatedAt: asStr(r.updated_at),
  };
}

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "PGRST202" || /could not find the function/i.test(err.message ?? "");
}

function isMissingBucketError(err: { message?: string } | null | undefined): boolean {
  if (!err) return false;
  return /bucket not found|does not exist|not found/i.test(err.message ?? "");
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; ext: string; contentType: string } {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!match) {
    throw new Error("Please choose a JPG, PNG, or WebP photo.");
  }
  const rawType = match[1].toLowerCase();
  const contentType = rawType === "image/jpg" ? "image/jpeg" : rawType;
  const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const bin = atob(match[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { blob: new Blob([bytes], { type: contentType }), ext, contentType };
}

async function compressDataUrlFallback(dataUrl: string, maxDim = 960, quality = 0.78): Promise<string> {
  if (typeof document === "undefined") return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function requireClientAndUser() {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) throw new Error("Sign in to continue.");
  return { supabase, user: data.user };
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
      const metadata = (u.user_metadata ?? {}) as Row;

      const { data: profileRow } = await supabase
        .from("profiles")
        .select("id, display_name, avatar_url, accent, home_city, bio, travel_badge, food_preference, travel_interests")
        .eq("id", u.id)
        .maybeSingle();

      if (profileRow) {
        return {
          ...mapProfile(profileRow as Row),
          email: u.email ?? null,
        };
      }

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
    const { supabase, user } = await requireClientAndUser();
    const updates: Row = {};
    if (patch.displayName !== undefined) updates.display_name = patch.displayName.trim();
    if (patch.accent !== undefined) updates.accent = patch.accent;
    const { error } = await supabase.from("profiles").update(updates).eq("id", user.id);
    if (error) throw new Error(error.message);
  },

  async getMyProfile(): Promise<Profile | null> {
    if (!isSupabaseConfigured() || typeof window === "undefined") return null;
    const supabase = createSupabaseBrowserClient();
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData.user) return null;
    const { data, error } = await supabase.rpc("get_my_profile");
    if (error || !data) {
      return remoteBackend.getCurrentUser();
    }
    return mapFullProfile(data as Row, userData.user.email ?? null);
  },

  async saveMyProfile(input: UpdateMyProfileInput): Promise<Profile> {
    const { supabase, user } = await requireClientAndUser();
    const { data, error } = await supabase.rpc("update_my_profile", {
      p_display_name: input.displayName ?? null,
      p_avatar_url: input.avatarUrl ?? null,
      p_accent: input.accent ?? null,
      p_home_city: input.homeCity ?? null,
      p_food_preference: input.foodPreference ?? null,
      p_travel_interests: input.travelInterests ?? null,
      p_phone_number: input.phoneNumber ?? null,
      p_show_phone: input.showPhone ?? null,
      p_travel_badge: input.travelBadge === undefined ? null : input.travelBadge ?? "",
      p_bio: input.bio ?? null,
    });
    if (!error && data) {
      return mapFullProfile(data as Row, user.email ?? null);
    }

    // Fallback when migration 0009 isn't applied in Supabase yet: try 8-arg RPC from 0007.
    if (isMissingRpcError(error)) {
      const legacy = await supabase.rpc("update_my_profile", {
        p_display_name: input.displayName ?? null,
        p_avatar_url: input.avatarUrl ?? null,
        p_accent: input.accent ?? null,
        p_home_city: input.homeCity ?? null,
        p_food_preference: input.foodPreference ?? null,
        p_travel_interests: input.travelInterests ?? null,
        p_phone_number: input.phoneNumber ?? null,
        p_show_phone: input.showPhone ?? null,
      });
      if (!legacy.error && legacy.data) {
        return mapFullProfile(legacy.data as Row, user.email ?? null);
      }

      // Final fallback when 0007 isn't applied either: update base profiles columns directly.
      const basePatch: Row = {};
      if (input.displayName !== undefined && input.displayName.trim()) {
        basePatch.display_name = input.displayName.trim().slice(0, 60);
      }
      if (input.avatarUrl !== undefined) {
        basePatch.avatar_url = input.avatarUrl ? input.avatarUrl.trim() : null;
      }
      if (input.accent !== undefined) {
        basePatch.accent = input.accent;
      }
      if (Object.keys(basePatch).length > 0) {
        const direct = await supabase
          .from("profiles")
          .update(basePatch)
          .eq("id", user.id)
          .select("*")
          .single();
        if (direct.error) throw new Error(direct.error.message);
        return mapFullProfile(direct.data as Row, user.email ?? null);
      }
      throw new Error(
        "Your database is missing migration 0009-profile-photo-and-badge.sql. Run it in the Supabase SQL Editor to enable bio and traveller badges.",
      );
    }

    throw new Error(error?.message ?? "Couldn’t save your profile.");
  },

  async deleteMyProfile(): Promise<void> {
    const { supabase } = await requireClientAndUser();
    const { error } = await supabase.rpc("delete_my_profile");
    if (error) throw new Error(error.message);
    await supabase.auth.signOut({ scope: "local" });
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

    const trips: Array<{ trip: Trip; role: Role }> = [];
    for (const row of memberships) {
      const joined = Array.isArray(row.trips) ? row.trips[0] : row.trips;
      if (!joined || typeof joined !== "object") continue;
      trips.push({ trip: mapTrip(joined as Row), role: row.role as Role });
    }
    if (trips.length === 0) return [];

    const tripIds = trips.map((t) => t.trip.id);
    const [membersRes, itemsRes, suggestionsRes, daysRes] = await Promise.all([
      supabase.from("trip_members").select("trip_id, user_id, profiles (display_name)").in("trip_id", tripIds),
      supabase.from("itinerary_items").select("trip_id, day_id, title, position, status").in("trip_id", tripIds).eq("status", "confirmed"),
      supabase.from("suggestions").select("trip_id, status").in("trip_id", tripIds).eq("status", "open"),
      supabase.from("days").select("id, trip_id, date").in("trip_id", tripIds),
    ]);

    return trips
      .map(({ trip, role }) => {
        const tm = ((membersRes.data ?? []) as Row[]).filter((m) => asStr(m.trip_id) === trip.id);
        const memberNames = tm
          .map((m) => {
            const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
            return p && typeof p === "object" ? asStr((p as Row).display_name, "Traveller") : "Traveller";
          });
        const items = ((itemsRes.data ?? []) as Row[]).filter((i) => asStr(i.trip_id) === trip.id);
        const openIdeas = ((suggestionsRes.data ?? []) as Row[]).filter((s) => asStr(s.trip_id) === trip.id).length;
        const days = ((daysRes.data ?? []) as Row[]).filter((d) => asStr(d.trip_id) === trip.id);
        const todayDate = todayInTimezone(trip.timezone || "Asia/Kolkata");
        const todayDay = days.find((d) => asStr(d.date) === todayDate);
        const firstStop = todayDay
          ? items
              .filter((i) => asStr(i.day_id) === asStr(todayDay.id))
              .sort((a, b) => asNum(a.position) - asNum(b.position))[0]
          : undefined;
        return {
          trip,
          role,
          memberCount: tm.length || 1,
          memberNames,
          itemCount: items.length,
          openIdeas,
          nextUp: firstStop ? asStr(firstStop.title) : null,
        };
      })
      .sort((a, b) => a.trip.startDate.localeCompare(b.trip.startDate));
  },

  async getTripBundle(tripId: ID): Promise<TripBundle> {
    const { supabase, user } = await requireClientAndUser();

    const tripRes = await supabase.from("trips").select("*").eq("id", tripId).maybeSingle();
    if (tripRes.error) throw new Error(tripRes.error.message);
    if (!tripRes.data) throw new Error("That trip no longer exists or you're not a member of it.");
    const trip = mapTrip(tripRes.data as Row);

    const [
      membersRes,
      daysRes,
      placesRes,
      suggestionsRes,
      suggestionVotesRes,
      itemsRes,
      participantsRes,
      pacesRes,
      expensesRes,
      expenseParticipantsRes,
      settlementsRes,
      remindersRes,
      proposalsRes,
      proposalVotesRes,
      bookingsRes,
      bookingFilesRes,
      recapPhotosRes,
      recapRes,
      activityRes,
      legsRes,
      weatherRes,
      budgetRes,
      completionsRes,
      widgetPrefsRes,
      avatarsRes,
      celebrationsRes,
    ] = await Promise.all([
      supabase.from("trip_members").select("trip_id, user_id, role, joined_at").eq("trip_id", tripId),
      supabase.from("days").select("*").eq("trip_id", tripId).order("date", { ascending: true }),
      supabase.from("places").select("*").eq("trip_id", tripId),
      supabase.from("suggestions").select("*").eq("trip_id", tripId),
      supabase.from("suggestion_votes").select("*").eq("trip_id", tripId),
      supabase.from("itinerary_items").select("*").eq("trip_id", tripId),
      supabase.from("itinerary_item_participants").select("*").eq("trip_id", tripId),
      supabase.from("member_pace").select("*").eq("trip_id", tripId),
      supabase.from("expenses").select("*").eq("trip_id", tripId),
      supabase.from("expense_participants").select("*").eq("trip_id", tripId),
      supabase.from("settlements").select("*").eq("trip_id", tripId),
      supabase.from("settlement_reminders").select("*").eq("trip_id", tripId).order("created_at", { ascending: false }),
      supabase.from("plan_proposals").select("*").eq("trip_id", tripId),
      supabase.from("proposal_votes").select("*").eq("trip_id", tripId),
      supabase.from("bookings").select("*").eq("trip_id", tripId),
      supabase.from("booking_files").select("*").eq("trip_id", tripId),
      supabase.from("recap_photos").select("*").eq("trip_id", tripId),
      supabase.from("trip_recaps").select("*").eq("trip_id", tripId).maybeSingle(),
      supabase.from("activity_log").select("*").eq("trip_id", tripId).order("created_at", { ascending: false }).limit(60),
      supabase.from("travel_legs").select("*").eq("trip_id", tripId),
      supabase.from("weather_snapshots").select("*").eq("trip_id", tripId),
      supabase.rpc("get_my_budget", { p_trip_id: tripId }),
      // Migration 0016 tables — degrade gracefully (empty) if not applied yet.
      supabase.from("itinerary_item_completions").select("*").eq("trip_id", tripId),
      supabase.from("trip_widget_prefs").select("*").eq("trip_id", tripId).eq("user_id", user.id),
      supabase.from("trip_member_avatars").select("*").eq("trip_id", tripId),
      supabase.from("trip_celebrations").select("*").eq("trip_id", tripId).eq("user_id", user.id),
    ]);

    const members: TripMember[] = ((membersRes.data ?? []) as Row[]).map((r) => ({
      tripId: asStr(r.trip_id),
      userId: asStr(r.user_id),
      role: asStr(r.role, "member") as Role,
      joinedAt: asStr(r.joined_at),
    }));

    const memberIds = Array.from(new Set([...members.map((m) => m.userId), user.id]));
    const profiles: Record<ID, Profile> = {};
    if (memberIds.length > 0) {
      const profRes = await supabase
        .from("profiles")
        .select("id, display_name, avatar_url, accent, home_city, bio, travel_badge, food_preference, travel_interests")
        .in("id", memberIds);
      for (const r of (profRes.data ?? []) as Row[]) {
        const p = mapProfile(r);
        profiles[p.id] = p;
      }
    }

    const budgetRow = Array.isArray(budgetRes.data) ? (budgetRes.data[0] as Row | undefined) : undefined;
    const myBudget: BudgetLimit | null = budgetRow
      ? {
          tripId: asStr(budgetRow.trip_id),
          userId: asStr(budgetRow.user_id),
          limitMinor: asNum(budgetRow.limit_minor),
          currency: asStr(budgetRow.currency, trip.currency),
          alertThresholdPct: asNum(budgetRow.alert_threshold_pct, 80),
          updatedAt: asStr(budgetRow.updated_at),
        }
      : null;

    return {
      trip,
      members,
      profiles,
      days: ((daysRes.data ?? []) as Row[]).map(mapDay),
      places: ((placesRes.data ?? []) as Row[]).map(mapPlace),
      suggestions: ((suggestionsRes.data ?? []) as Row[]).map(mapSuggestion),
      suggestionVotes: ((suggestionVotesRes.data ?? []) as Row[]).map((r): SuggestionVote => ({
        suggestionId: asStr(r.suggestion_id),
        tripId: asStr(r.trip_id),
        userId: asStr(r.user_id),
        value: asNum(r.value) === -1 ? -1 : 1,
        createdAt: asStr(r.created_at),
      })),
      items: ((itemsRes.data ?? []) as Row[]).map(mapItem),
      participants: ((participantsRes.data ?? []) as Row[]).map((r) => ({
        itemId: asStr(r.item_id),
        tripId: asStr(r.trip_id),
        userId: asStr(r.user_id),
        status: asStr(r.status, "in") === "out" ? "out" : "in",
      })),
      paces: ((pacesRes.data ?? []) as Row[]).map((r): MemberPace => ({
        tripId: asStr(r.trip_id),
        userId: asStr(r.user_id),
        maxWalkingMinutes: asNum(r.max_walking_minutes, 90),
        earliestStart: asStr(r.earliest_start, "09:00").slice(0, 5),
        latestEnd: asStr(r.latest_end, "22:00").slice(0, 5),
        energyProfile: asStr(r.energy_profile, "moderate") as MemberPace["energyProfile"],
        needsRestBreaks: Boolean(r.needs_rest_breaks),
        notes: asOptStr(r.notes),
      })),
      expenses: ((expensesRes.data ?? []) as Row[]).map((r): Expense => ({
        id: asStr(r.id),
        tripId: asStr(r.trip_id),
        title: asStr(r.title),
        amountMinor: asNum(r.amount_minor),
        paidBy: asStr(r.paid_by),
        category: asStr(r.category, "other") as Expense["category"],
        itineraryItemId: asOptStr(r.itinerary_item_id),
        splitMode: asStr(r.split_mode, "equal") as Expense["splitMode"],
        spentOn: asStr(r.spent_on),
        notes: asOptStr(r.notes),
        createdBy: asStr(r.created_by),
        createdAt: asStr(r.created_at),
        updatedAt: asStr(r.updated_at),
      })),
      expenseParticipants: ((expenseParticipantsRes.data ?? []) as Row[]).map((r): ExpenseParticipant => ({
        expenseId: asStr(r.expense_id),
        tripId: asStr(r.trip_id),
        userId: asStr(r.user_id),
        shareMinor: asNum(r.share_minor),
        weight: r.weight === null || r.weight === undefined ? undefined : asNum(r.weight),
      })),
      settlements: ((settlementsRes.data ?? []) as Row[]).map((r): Settlement => ({
        id: asStr(r.id),
        tripId: asStr(r.trip_id),
        fromUser: asStr(r.from_user),
        toUser: asStr(r.to_user),
        amountMinor: asNum(r.amount_minor),
        method: asStr(r.method, "other"),
        note: asOptStr(r.note),
        status: asStr(r.status, "confirmed") as Settlement["status"],
        upiRef: asOptStr(r.upi_ref),
        confirmedBy: asOptStr(r.confirmed_by),
        confirmedAt: asOptStr(r.confirmed_at),
        rejectionReason: asOptStr(r.rejection_reason),
        createdBy: asStr(r.created_by),
        settledAt: asStr(r.settled_at),
      })),
      reminders: ((remindersRes.data ?? []) as Row[]).map((r): SettlementReminder => ({
        id: asStr(r.id),
        tripId: asStr(r.trip_id),
        fromUser: asStr(r.from_user),
        toUser: asStr(r.to_user),
        amountMinor: asNum(r.amount_minor),
        createdAt: asStr(r.created_at),
      })),
      proposals: ((proposalsRes.data ?? []) as Row[]).map((r): PlanProposal => ({
        id: asStr(r.id),
        tripId: asStr(r.trip_id),
        dayId: asStr(r.day_id),
        kind: asStr(r.kind, "weather") as PlanProposal["kind"],
        trigger: r.trigger as PlanProposal["trigger"],
        summary: asStr(r.summary),
        rationale: Array.isArray(r.rationale) ? (r.rationale as PlanProposal["rationale"]) : [],
        diff: Array.isArray(r.diff) ? (r.diff as PlanProposal["diff"]) : [],
        ops: Array.isArray(r.ops) ? (r.ops as PlanProposal["ops"]) : [],
        beforeSnapshot: r.before_snapshot as PlanProposal["beforeSnapshot"],
        status: asStr(r.status, "open") as PlanProposal["status"],
        threshold: asNum(r.threshold, 0.5),
        eligibleCount: asNum(r.eligible_count, 1),
        requiredApprovals: asNum(r.required_approvals, 1),
        proposedBy: asStr(r.proposed_by),
        createdAt: asStr(r.created_at),
        expiresAt: asStr(r.expires_at),
        decidedAt: asOptStr(r.decided_at),
        appliedAt: asOptStr(r.applied_at),
        appliedBy: asOptStr(r.applied_by),
      })),
      proposalVotes: ((proposalVotesRes.data ?? []) as Row[]).map((r): ProposalVote => ({
        proposalId: asStr(r.proposal_id),
        tripId: asStr(r.trip_id),
        userId: asStr(r.user_id),
        vote: asStr(r.vote) === "reject" ? "reject" : "approve",
        comment: asOptStr(r.comment),
        createdAt: asStr(r.created_at),
      })),
      bookings: ((bookingsRes.data ?? []) as Row[]).map(mapBooking),
      bookingFiles: ((bookingFilesRes.data ?? []) as Row[]).map((r): BookingFile => ({
        id: asStr(r.id),
        bookingId: asStr(r.booking_id),
        tripId: asStr(r.trip_id),
        storagePath: asStr(r.storage_path),
        fileName: asStr(r.file_name),
        mimeType: asStr(r.mime_type),
        sizeBytes: asNum(r.size_bytes),
        uploadedBy: asStr(r.uploaded_by),
        createdAt: asStr(r.created_at),
      })),
      recapPhotos: ((recapPhotosRes.data ?? []) as Row[]).map((r): RecapPhoto => ({
        id: asStr(r.id),
        tripId: asStr(r.trip_id),
        itineraryItemId: asOptStr(r.itinerary_item_id),
        storagePath: asStr(r.storage_path),
        caption: asOptStr(r.caption),
        takenOn: asOptStr(r.taken_on),
        uploadedBy: asStr(r.uploaded_by),
        createdAt: asStr(r.created_at),
      })),
      recap: recapRes.data ? mapRecap(recapRes.data as Row) : null,
      activity: ((activityRes.data ?? []) as Row[]).map((r): ActivityEntry => ({
        id: asStr(r.id),
        tripId: asStr(r.trip_id),
        actorId: asOptStr(r.actor_id),
        verb: asStr(r.verb),
        entityType: asStr(r.entity_type),
        entityId: asOptStr(r.entity_id),
        summary: asStr(r.summary),
        createdAt: asStr(r.created_at),
      })),
      legs: ((legsRes.data ?? []) as Row[]).map((r): TravelLeg => ({
        id: asStr(r.id),
        tripId: asStr(r.trip_id),
        dayId: asStr(r.day_id),
        fromItemId: asStr(r.from_item_id),
        toItemId: asStr(r.to_item_id),
        mode: asStr(r.mode, "foot") as TravelLeg["mode"],
        distanceM: asNum(r.distance_m),
        durationS: asNum(r.duration_s),
        geometry: (r.geometry as TravelLeg["geometry"]) ?? null,
        source: asStr(r.source, "estimate") as TravelLeg["source"],
        fetchedAt: asStr(r.fetched_at),
      })),
      weather: ((weatherRes.data ?? []) as Row[]).map((r): WeatherSnapshot => ({
        tripId: asStr(r.trip_id),
        date: asStr(r.date),
        payload: r.payload as WeatherDay,
        fetchedAt: asStr(r.fetched_at),
        source: "open-meteo",
      })),
      invites: [],
      myBudget,
      completions: ((completionsRes.data ?? []) as Row[]).map((r) => ({
        itemId: asStr(r.item_id),
        tripId: asStr(r.trip_id),
        completedBy: asStr(r.completed_by),
        completedAt: asStr(r.completed_at),
      })),
      widgetPrefs: ((widgetPrefsRes.data ?? []) as Row[])
        .filter((r) => (WIDGET_KEYS as readonly string[]).includes(asStr(r.widget)))
        .map((r) => ({
          tripId: asStr(r.trip_id),
          userId: asStr(r.user_id),
          widget: asStr(r.widget) as WidgetKey,
          hidden: Boolean(r.hidden),
          updatedAt: asStr(r.updated_at),
        })),
      avatars: ((avatarsRes.data ?? []) as Row[])
        .filter((r) => (CARTOON_LOOKS as readonly string[]).includes(asStr(r.look)))
        .map((r) => ({
          tripId: asStr(r.trip_id),
          userId: asStr(r.user_id),
          look: asStr(r.look) as CartoonLook,
          color: asStr(r.color, "persimmon"),
          updatedAt: asStr(r.updated_at),
        })),
      celebrations: ((celebrationsRes.data ?? []) as Row[]).map((r) => ({
        tripId: asStr(r.trip_id),
        userId: asStr(r.user_id),
        kind: asStr(r.kind) === "trip" ? ("trip" as const) : ("day" as const),
        refId: asStr(r.ref_id),
        celebratedAt: asStr(r.celebrated_at),
      })),
      isSample: false,
    };
  },

  async createTrip(input: CreateTripInput): Promise<Trip> {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("create_trip", { p_trip: input });
    if (error) throw new Error(error.message);
    return mapTrip(data as Row);
  },

  async updateTrip(tripId: ID, patch: TripPatch): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const updates: Row = {};
    if (patch.name !== undefined) updates.name = patch.name.trim();
    if (patch.destinationName !== undefined) updates.destination_name = patch.destinationName.trim();
    if (patch.destinationLat !== undefined) updates.destination_lat = patch.destinationLat;
    if (patch.destinationLng !== undefined) updates.destination_lng = patch.destinationLng;
    if (patch.timezone !== undefined) updates.timezone = patch.timezone;
    if (patch.currency !== undefined) updates.currency = patch.currency;
    if (patch.approvalThreshold !== undefined) updates.approval_threshold = patch.approvalThreshold;
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.cover !== undefined) updates.cover = patch.cover;
    const { error } = await supabase.from("trips").update(updates).eq("id", tripId);
    if (error) throw new Error(error.message);
  },

  async deleteTrip(tripId: ID): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.from("trips").delete().eq("id", tripId);
    if (error) throw new Error(error.message);
  },

  async setMemberRole(tripId: ID, userId: ID, role: Role): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("set_member_role", {
      p_trip_id: tripId,
      p_user_id: userId,
      p_role: role,
    });
    if (error) throw new Error(error.message);
  },

  async removeMember(tripId: ID, userId: ID): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.from("trip_members").delete().eq("trip_id", tripId).eq("user_id", userId);
    if (error) throw new Error(error.message);
  },

  async leaveTrip(tripId: ID): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("leave_trip", { p_trip_id: tripId });
    if (error) throw new Error(error.message);
  },

  async getTripJoinCode(tripId: ID): Promise<TripJoinCodeInfo> {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("get_trip_join_code", { p_trip_id: tripId });
    if (error) throw new Error(error.message);
    const row = (Array.isArray(data) ? data[0] : data) as Row | undefined;
    if (!row) throw new Error("Couldn’t load the join code.");
    return {
      tripId: asStr(row.trip_id, tripId),
      code: asStr(row.code),
      enabled: Boolean(row.enabled),
      updatedAt: asStr(row.updated_at),
    };
  },

  async regenerateJoinCode(tripId: ID): Promise<TripJoinCodeInfo> {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("regenerate_trip_join_code", { p_trip_id: tripId });
    if (error) throw new Error(error.message);
    const row = (Array.isArray(data) ? data[0] : data) as Row | undefined;
    if (!row) throw new Error("Couldn’t regenerate the join code.");
    return {
      tripId: asStr(row.trip_id, tripId),
      code: asStr(row.code),
      enabled: Boolean(row.enabled),
      updatedAt: asStr(row.updated_at),
    };
  },

  async setJoinCodeEnabled(tripId: ID, enabled: boolean): Promise<TripJoinCodeInfo> {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("set_trip_join_code_enabled", {
      p_trip_id: tripId,
      p_enabled: enabled,
    });
    if (error) throw new Error(error.message);
    const row = (Array.isArray(data) ? data[0] : data) as Row | undefined;
    if (!row) throw new Error("Couldn’t update the join code.");
    return {
      tripId: asStr(row.trip_id, tripId),
      code: asStr(row.code),
      enabled: Boolean(row.enabled),
      updatedAt: asStr(row.updated_at),
    };
  },

  async requestJoinByCode(code: string): Promise<JoinByCodeResult> {
    const res = await requestJoinByCodeAction(code);
    if (!res.ok) throw new Error(res.message);
    return res.data;
  },

  async listJoinRequests(tripId: ID): Promise<JoinRequest[]> {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase
      .from("join_requests")
      .select("id, trip_id, user_id, status, reviewed_by, reviewed_at, created_at, profiles!join_requests_user_id_fkey (id, display_name, avatar_url, accent, home_city)")
      .eq("trip_id", tripId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map((r) => {
      const joined = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
      const p = (joined && typeof joined === "object" ? joined : {}) as Row;
      return {
        id: asStr(r.id),
        tripId: asStr(r.trip_id),
        userId: asStr(r.user_id),
        status: asStr(r.status, "pending") as JoinRequest["status"],
        reviewedBy: asOptStr(r.reviewed_by),
        reviewedAt: asOptStr(r.reviewed_at),
        createdAt: asStr(r.created_at),
        user: {
          id: asStr(p.id, asStr(r.user_id)),
          displayName: asStr(p.display_name, "Traveller"),
          avatarUrl: asOptStr(p.avatar_url),
          accent: asStr(p.accent, "persimmon"),
          homeCity: asOptStr(p.home_city),
        },
      };
    });
  },

  async reviewJoinRequest(requestId: ID, decision: "approve" | "decline") {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("review_join_request", {
      p_request_id: requestId,
      p_decision: decision,
    });
    if (error || !data) throw new Error(error?.message ?? "Couldn’t update this join request.");
    const row = data as Row;
    return {
      status: asStr(row.status, decision) as "approve" | "decline",
      tripId: asStr(row.tripId),
    };
  },

  async getFriendsDirectory(): Promise<FriendsDirectory> {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("get_my_friends_directory");
    if (error || !data) throw new Error(error?.message ?? "Couldn’t load your friends.");
    const d = data as Row;
    return {
      friends: Array.isArray(d.friends) ? (d.friends as FriendsDirectory["friends"]) : [],
      incomingRequests: Array.isArray(d.incomingRequests) ? (d.incomingRequests as FriendsDirectory["incomingRequests"]) : [],
      outgoingRequests: Array.isArray(d.outgoingRequests) ? (d.outgoingRequests as FriendsDirectory["outgoingRequests"]) : [],
      incomingInvitations: Array.isArray(d.incomingInvitations) ? (d.incomingInvitations as FriendsDirectory["incomingInvitations"]) : [],
      tripMates: Array.isArray(d.tripMates) ? (d.tripMates as FriendsDirectory["tripMates"]) : [],
    };
  },

  async sendFriendRequest(targetUserId: ID): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("send_friend_request", { p_target_user_id: targetUserId });
    if (error) throw new Error(error.message);
  },

  async respondFriendRequest(friendshipId: ID, action: "accept" | "decline" | "cancel" | "remove"): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("respond_friend_request", {
      p_friendship_id: friendshipId,
      p_action: action,
    });
    if (error) throw new Error(error.message);
  },

  async inviteFriendToTrip(tripId: ID, friendUserId: ID): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("invite_friend_to_trip", {
      p_trip_id: tripId,
      p_friend_user_id: friendUserId,
    });
    if (error) throw new Error(error.message);
  },

  async respondTripInvitation(invitationId: ID, action: "accept" | "decline") {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("respond_trip_invitation", {
      p_invitation_id: invitationId,
      p_action: action,
    });
    if (error || !data) throw new Error(error?.message ?? "Couldn’t update this invitation.");
    const row = data as Row;
    return {
      status: asStr(row.status, action) as "accept" | "decline",
      tripId: asStr(row.tripId),
    };
  },

  async createInvite(
    tripId: ID,
    opts: { role: "planner" | "member"; expiresInHours?: number; maxUses?: number },
  ): Promise<TripInvite> {
    const { supabase } = await requireClientAndUser();
    const { data, error } = await supabase.rpc("create_trip_invite", {
      p_trip_id: tripId,
      p_role: opts.role === "planner" ? "planner" : "member",
      p_expires_in_hours: opts.expiresInHours ?? 168,
      p_max_uses: opts.maxUses ?? 10,
    });
    if (error || !data) throw new Error(error?.message ?? "Couldn’t create invite link.");
    const r = data as Row;
    return {
      id: asStr(r.id),
      tripId: asStr(r.tripId),
      token: asStr(r.token),
      role: asStr(r.role, "member") === "planner" ? "planner" : "member",
      createdBy: asStr(r.createdBy),
      expiresAt: asStr(r.expiresAt),
      maxUses: asNum(r.maxUses, 10),
      useCount: asNum(r.useCount, 0),
      revokedAt: asOptStr(r.revokedAt),
      createdAt: asStr(r.createdAt),
    };
  },
  async revokeInvite(_tripId: ID, inviteId: ID): Promise<void> {
    const { supabase } = await requireClientAndUser();
    const { error } = await supabase.rpc("revoke_trip_invite", { p_invite_id: inviteId });
    if (error) throw new Error(error.message);
  },
  async getInvitePreview(token: string) {
    if (!isSupabaseConfigured()) return null;
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("preview_trip_invite", { p_token: token });
    if (error || !data) return null;
    const r = data as Row;
    return {
      tripName: asStr(r.tripName),
      destinationName: asStr(r.destinationName),
      startDate: asStr(r.startDate),
      endDate: asStr(r.endDate),
      role: (asStr(r.role, "member") === "planner" ? "planner" : "member") as "planner" | "member",
      status: (r.valid ? "active" : "expired") as "active" | "expired" | "revoked" | "used",
      memberCount: asNum(r.memberCount, 1),
      cover: asStr(r.cover, "persimmon"),
      inviterName: asStr(r.inviterName, "Trip admin"),
      alreadyMember: false,
    };
  },
  async acceptInvite(token: string): Promise<{ tripId: string }> {
    const { supabase } = await requireClientAndUser();
    const { data, error } = await supabase.rpc("accept_trip_invite", { p_token: token });
    if (error || !data) throw new Error(error?.message ?? "Couldn’t accept invite link.");
    return { tripId: asStr((data as Row).tripId) };
  },

  async updatePace(tripId: ID, patch): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    const payload: Row = { trip_id: tripId, user_id: user.id };
    if (patch.maxWalkingMinutes !== undefined) payload.max_walking_minutes = patch.maxWalkingMinutes;
    if (patch.earliestStart !== undefined) payload.earliest_start = patch.earliestStart;
    if (patch.latestEnd !== undefined) payload.latest_end = patch.latestEnd;
    if (patch.energyProfile !== undefined) payload.energy_profile = patch.energyProfile;
    if (patch.needsRestBreaks !== undefined) payload.needs_rest_breaks = patch.needsRestBreaks;
    if (patch.notes !== undefined) payload.notes = patch.notes;
    const { error } = await supabase.from("member_pace").upsert(payload, { onConflict: "trip_id,user_id" });
    if (error) throw new Error(error.message);
  },

  async addSuggestion(input: SuggestionInput): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    const { data: placeRow, error: placeErr } = await supabase
      .from("places")
      .insert({
        trip_id: input.tripId,
        name: input.name.trim().slice(0, 120),
        category: input.category,
        address: input.address ? input.address.slice(0, 160) : null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        external_url: input.externalUrl ? input.externalUrl.slice(0, 500) : null,
        indoor: Boolean(input.indoor),
        estimated_cost_minor: input.estimatedCostMinor ?? null,
        estimated_duration_minutes: input.estimatedDurationMinutes ?? null,
        created_by: user.id,
      })
      .select("id")
      .single();
    if (placeErr || !placeRow) throw new Error(placeErr?.message ?? "Couldn't save place.");

    const { error: sugErr } = await supabase.from("suggestions").insert({
      trip_id: input.tripId,
      place_id: asStr((placeRow as Row).id),
      preferred_day_id: input.preferredDayId ?? null,
      proposed_by: user.id,
      pitch: input.pitch ? input.pitch.slice(0, 280) : null,
      status: "open",
    });
    if (sugErr) throw new Error(sugErr.message);
  },

  async voteSuggestion(suggestionId: ID, value: 1 | -1 | 0): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    if (value === 0) {
      const { error } = await supabase
        .from("suggestion_votes")
        .delete()
        .eq("suggestion_id", suggestionId)
        .eq("user_id", user.id);
      if (error) throw new Error(error.message);
      return;
    }
    const { data: sug, error: sugErr } = await supabase
      .from("suggestions")
      .select("trip_id")
      .eq("id", suggestionId)
      .single();
    if (sugErr || !sug) throw new Error("That idea no longer exists.");
    const { error } = await supabase.from("suggestion_votes").upsert(
      { suggestion_id: suggestionId, trip_id: asStr((sug as Row).trip_id), user_id: user.id, value },
      { onConflict: "suggestion_id,user_id" },
    );
    if (error) throw new Error(error.message);
  },

  async setSuggestionStatus(suggestionId: ID, status: "declined" | "withdrawn", outcome?: string | null): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase
      .from("suggestions")
      .update({ status, outcome: outcome ?? null })
      .eq("id", suggestionId);
    if (error) throw new Error(error.message);
  },

  async scheduleSuggestion(input): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    const { data: sug, error: sugErr } = await supabase
      .from("suggestions")
      .select("id, trip_id, place_id, proposed_by, places (name, category, indoor, estimated_duration_minutes, estimated_cost_minor)")
      .eq("id", input.suggestionId)
      .single();
    if (sugErr || !sug) throw new Error("That idea no longer exists.");
    const s = sug as Row;
    const placeJoined = Array.isArray(s.places) ? s.places[0] : s.places;
    const p = (placeJoined && typeof placeJoined === "object" ? placeJoined : {}) as Row;
    const tripId = asStr(s.trip_id);
    const cat = asStr(p.category, "activity");
    const kind: ItemKind = cat === "food" ? "food" : cat === "transport" ? "transport" : cat === "stay" ? "stay" : "activity";

    const { data: existing } = await supabase
      .from("itinerary_items")
      .select("position")
      .eq("day_id", input.dayId)
      .order("position", { ascending: false })
      .limit(1);
    const nextPos = existing && existing[0] ? asNum((existing[0] as Row).position) + 1 : 0;

    const { data: created, error: itemErr } = await supabase
      .from("itinerary_items")
      .insert({
        trip_id: tripId,
        day_id: input.dayId,
        place_id: asStr(s.place_id),
        title: asStr(p.name, "Idea"),
        kind,
        position: nextPos,
        duration_minutes: input.durationMinutes ?? asOptNum(p.estimated_duration_minutes) ?? 60,
        fixed_start_time: input.fixedStartTime ?? null,
        is_fixed: Boolean(input.isFixed),
        indoor: Boolean(p.indoor),
        cost_estimate_minor: asOptNum(p.estimated_cost_minor),
        source: "suggestion",
        source_suggestion_id: input.suggestionId,
        source_user_id: asStr(s.proposed_by),
        created_by: user.id,
      })
      .select("id")
      .single();
    if (itemErr || !created) throw new Error(itemErr?.message ?? "Couldn't schedule idea.");

    const { data: dayRow } = await supabase.from("days").select("date").eq("id", input.dayId).maybeSingle();
    const outcome = dayRow ? `Scheduled ${formatDayDate(asStr((dayRow as Row).date))}` : "Scheduled";
    await supabase
      .from("suggestions")
      .update({ status: "scheduled", outcome, scheduled_item_id: asStr((created as Row).id) })
      .eq("id", input.suggestionId);
  },

  async createItem(input: ItemInput): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    let placeId = input.placeId ?? null;
    if (!placeId && input.newPlace) {
      const { data: placeRow, error: placeErr } = await supabase
        .from("places")
        .insert({
          trip_id: input.tripId,
          name: input.newPlace.name.trim().slice(0, 120),
          category: input.newPlace.category,
          address: input.newPlace.address ?? null,
          lat: input.newPlace.lat ?? null,
          lng: input.newPlace.lng ?? null,
          indoor: Boolean(input.newPlace.indoor),
          created_by: user.id,
        })
        .select("id")
        .single();
      if (placeErr || !placeRow) throw new Error(placeErr?.message ?? "Couldn't create place.");
      placeId = asStr((placeRow as Row).id);
    }

    const { data: existing } = await supabase
      .from("itinerary_items")
      .select("position")
      .eq("day_id", input.dayId)
      .order("position", { ascending: false })
      .limit(1);
    const nextPos = existing && existing[0] ? asNum((existing[0] as Row).position) + 1 : 0;

    const { error } = await supabase.from("itinerary_items").insert({
      trip_id: input.tripId,
      day_id: input.dayId,
      place_id: placeId,
      title: input.title.trim().slice(0, 120),
      kind: input.kind,
      position: nextPos,
      duration_minutes: input.durationMinutes,
      fixed_start_time: input.fixedStartTime ?? null,
      is_fixed: Boolean(input.isFixed),
      indoor: Boolean(input.indoor),
      notes: input.notes ?? null,
      cost_estimate_minor: input.costEstimateMinor ?? null,
      source: "manual",
      source_user_id: user.id,
      created_by: user.id,
    });
    if (error) throw new Error(error.message);
  },

  async updateItem(itemId: ID, patch: ItemPatch): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const updates: Row = {};
    if (patch.title !== undefined) updates.title = patch.title.trim().slice(0, 120);
    if (patch.kind !== undefined) updates.kind = patch.kind;
    if (patch.durationMinutes !== undefined) updates.duration_minutes = patch.durationMinutes;
    if (patch.fixedStartTime !== undefined) updates.fixed_start_time = patch.fixedStartTime;
    if (patch.isFixed !== undefined) updates.is_fixed = patch.isFixed;
    if (patch.indoor !== undefined) updates.indoor = patch.indoor;
    if (patch.notes !== undefined) updates.notes = patch.notes;
    if (patch.costEstimateMinor !== undefined) updates.cost_estimate_minor = patch.costEstimateMinor;
    if (patch.placeId !== undefined) updates.place_id = patch.placeId;
    if (patch.dayId !== undefined) updates.day_id = patch.dayId;
    if (patch.position !== undefined) updates.position = patch.position;
    const { error } = await supabase.from("itinerary_items").update(updates).eq("id", itemId);
    if (error) throw new Error(error.message);
  },

  async cancelItem(itemId: ID, cancelled: boolean): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase
      .from("itinerary_items")
      .update({ status: cancelled ? "cancelled" : "confirmed" })
      .eq("id", itemId);
    if (error) throw new Error(error.message);
  },

  async deleteItem(itemId: ID): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.from("itinerary_items").delete().eq("id", itemId);
    if (error) throw new Error(error.message);
  },

  async reorderDay(dayId: ID, orderedIds: ID[]): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    for (let i = 0; i < orderedIds.length; i++) {
      const { error } = await supabase
        .from("itinerary_items")
        .update({ position: i })
        .eq("id", orderedIds[i])
        .eq("day_id", dayId);
      if (error) throw new Error(error.message);
    }
  },

  async setParticipation(itemId: ID, status: "in" | "out"): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    const { error } = await supabase
      .from("itinerary_item_participants")
      .update({ status })
      .eq("item_id", itemId)
      .eq("user_id", user.id);
    if (error) throw new Error(error.message);
  },

  async updateDay(dayId: ID, patch): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const updates: Row = {};
    if (patch.startTime !== undefined) updates.start_time = patch.startTime;
    if (patch.delayMinutes !== undefined) updates.delay_minutes = patch.delayMinutes;
    if (patch.title !== undefined) updates.title = patch.title;
    if (patch.notes !== undefined) updates.notes = patch.notes;
    const { error } = await supabase.from("days").update(updates).eq("id", dayId);
    if (error) throw new Error(error.message);
  },

  /* Completion, celebrations & fun widgets */
  async setItemCompleted(itemId: ID, completed: boolean): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    const itemRes = await supabase
      .from("itinerary_items")
      .select("id, trip_id")
      .eq("id", itemId)
      .maybeSingle();
    if (itemRes.error) throw new Error(itemRes.error.message);
    if (!itemRes.data) throw new Error("That stop no longer exists.");
    const tripId = asStr((itemRes.data as Row).trip_id);
    if (completed) {
      const { error } = await supabase.from("itinerary_item_completions").upsert(
        {
          item_id: itemId,
          trip_id: tripId,
          completed_by: user.id,
          completed_at: new Date().toISOString(),
        },
        { onConflict: "item_id" },
      );
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from("itinerary_item_completions").delete().eq("item_id", itemId);
      if (error) throw new Error(error.message);
    }
  },

  async completeTrip(tripId: ID): Promise<void> {
    const { supabase } = await requireClientAndUser();
    const { data, error } = await supabase
      .from("trips")
      .update({ status: "recap", updated_at: new Date().toISOString() })
      .eq("id", tripId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) {
      throw new Error("Only the trip owner or a planner can complete this trip.");
    }
  },

  async setWidgetHidden(tripId: ID, widget: WidgetKey, hidden: boolean): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    if (!(WIDGET_KEYS as readonly string[]).includes(widget)) throw new Error("Unknown widget.");
    const { error } = await supabase.from("trip_widget_prefs").upsert(
      {
        trip_id: tripId,
        user_id: user.id,
        widget,
        hidden: Boolean(hidden),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "trip_id,user_id,widget" },
    );
    if (error) throw new Error(error.message);
  },

  async saveMemberAvatar(tripId: ID, avatar: { look: CartoonLook; color: string }): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    if (!(CARTOON_LOOKS as readonly string[]).includes(avatar.look)) {
      throw new Error("Pick a traveller character.");
    }
    if (!["persimmon", "cobalt", "lime", "sky", "sun", "ink"].includes(avatar.color)) {
      throw new Error("Pick a colour for your character.");
    }
    const { error } = await supabase.from("trip_member_avatars").upsert(
      {
        trip_id: tripId,
        user_id: user.id,
        look: avatar.look,
        color: avatar.color,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "trip_id,user_id" },
    );
    if (error) throw new Error(error.message);
  },

  async recordCelebration(tripId: ID, kind: "day" | "trip", refId: string): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    if (kind !== "day" && kind !== "trip") throw new Error("Unknown celebration.");
    const clean = refId.trim().slice(0, 64);
    if (!clean) throw new Error("Missing celebration reference.");
    const { error } = await supabase.from("trip_celebrations").upsert(
      {
        trip_id: tripId,
        user_id: user.id,
        kind,
        ref_id: clean,
        celebrated_at: new Date().toISOString(),
      },
      { onConflict: "trip_id,user_id,kind,ref_id", ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
  },

  async saveExpense(input: ExpenseInput): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("save_expense", { p_input: input });
    if (error) throw new Error(error.message);
  },

  async deleteExpense(expenseId: ID): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("delete_expense", { p_expense_id: expenseId });
    if (error) throw new Error(error.message);
  },

  async recordSettlement(input: SettlementInput): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("record_settlement", {
      p_trip_id: input.tripId,
      p_from_user: input.fromUser,
      p_to_user: input.toUser,
      p_amount_minor: input.amountMinor,
      p_method: input.method,
      p_note: input.note ?? null,
      p_upi_ref: input.upiRef ?? null,
    });
    if (error) throw new Error(error.message);
  },

  async respondSettlement(settlementId: ID, decision: "confirm" | "reject", reason?: string | null): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("respond_settlement", {
      p_settlement_id: settlementId,
      p_decision: decision,
      p_reason: reason ?? null,
    });
    if (error) throw new Error(error.message);
  },

  async deleteSettlement(settlementId: ID): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("delete_settlement", { p_settlement_id: settlementId });
    if (error) throw new Error(error.message);
  },

  async getMyUpiId(): Promise<UserUpiInfo | null> {
    if (!isSupabaseConfigured() || typeof window === "undefined") return null;
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("get_my_upi_id");
    if (error || !data) return null;
    const row = data as Row;
    return { upiId: asStr(row.upiId), updatedAt: asStr(row.updatedAt) };
  },

  async saveMyUpiId(upiId: string): Promise<UserUpiInfo> {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("save_my_upi_id", { p_upi_id: upiId });
    if (error || !data) throw new Error(error?.message ?? "Couldn’t save your UPI ID.");
    const row = data as Row;
    return { upiId: asStr(row.upiId), updatedAt: asStr(row.updatedAt) };
  },

  async deleteMyUpiId(): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.rpc("delete_my_upi_id");
    if (error) throw new Error(error.message);
  },

  async getPayeeUpiForTrip(tripId: ID, payeeId: ID): Promise<PayeeUpiInfo | null> {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("get_payee_upi_for_trip", {
      p_trip_id: tripId,
      p_payee_id: payeeId,
    });
    if (error || !data) return null;
    const row = data as Row;
    return {
      payeeId: asStr(row.payeeId, payeeId),
      payeeName: asStr(row.payeeName, "Traveller"),
      upiId: asStr(row.upiId),
    };
  },

  async sendSettlementReminder(tripId: ID, fromUserId: ID, amountMinor: number) {
    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.rpc("send_settlement_reminder", {
      p_trip_id: tripId,
      p_from_user: fromUserId,
      p_amount_minor: amountMinor,
    });
    if (error || !data) throw new Error(error?.message ?? "Couldn’t send reminder.");
    const row = data as Row;
    return {
      createdAt: asStr(row.createdAt),
      nextAllowedAt: asStr(row.nextAllowedAt),
    };
  },

  async setMyBudget(tripId: ID, budget): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    if (!budget) {
      const { error } = await supabase.rpc("delete_my_budget", { p_trip_id: tripId });
      if (error) throw new Error(error.message);
      return;
    }
    const { data: tripRow } = await supabase.from("trips").select("currency").eq("id", tripId).maybeSingle();
    const currency = asStr((tripRow as Row | null)?.currency, "INR");
    const { error } = await supabase.rpc("set_my_budget", {
      p_trip_id: tripId,
      p_limit_minor: budget.limitMinor,
      p_currency: currency,
      p_alert_threshold_pct: budget.alertThresholdPct,
    });
    if (error) throw new Error(error.message);
  },

  async createProposal(input): Promise<PlanProposal> {
    const { supabase } = await requireClientAndUser();
    const { data, error } = await supabase.rpc("create_plan_proposal", {
      p_input: {
        tripId: input.tripId,
        dayId: input.result.dayId,
        kind: input.result.kind,
        trigger: input.result.trigger,
        summary: input.result.summary,
        rationale: input.result.rationale,
        diff: input.result.diff,
        ops: input.result.ops,
        beforeSnapshot: input.result.beforeSnapshot,
      },
    });
    if (error || !data) throw new Error(error?.message ?? "Couldn’t submit Plan B proposal.");
    const r = data as Row;
    return {
      id: asStr(r.id),
      tripId: asStr(r.trip_id),
      dayId: asStr(r.day_id),
      kind: asStr(r.kind, "weather") as PlanProposal["kind"],
      trigger: r.trigger as PlanProposal["trigger"],
      summary: asStr(r.summary),
      rationale: Array.isArray(r.rationale) ? (r.rationale as PlanProposal["rationale"]) : [],
      diff: Array.isArray(r.diff) ? (r.diff as PlanProposal["diff"]) : [],
      ops: Array.isArray(r.ops) ? (r.ops as PlanProposal["ops"]) : [],
      beforeSnapshot: r.before_snapshot as PlanProposal["beforeSnapshot"],
      status: asStr(r.status, "open") as PlanProposal["status"],
      threshold: asNum(r.threshold, 0.5),
      eligibleCount: asNum(r.eligible_count, 1),
      requiredApprovals: asNum(r.required_approvals, 1),
      proposedBy: asStr(r.proposed_by),
      createdAt: asStr(r.created_at),
      expiresAt: asStr(r.expires_at),
      decidedAt: asOptStr(r.decided_at),
      appliedAt: asOptStr(r.applied_at),
      appliedBy: asOptStr(r.applied_by),
    };
  },
  async voteProposal(proposalId: ID, vote: "approve" | "reject"): Promise<void> {
    const { supabase } = await requireClientAndUser();
    const { error } = await supabase.rpc("vote_plan_proposal", {
      p_proposal_id: proposalId,
      p_vote: vote,
      p_comment: null,
    });
    if (error) throw new Error(error.message);
  },
  async withdrawProposal(proposalId: ID): Promise<void> {
    const { supabase } = await requireClientAndUser();
    const { error } = await supabase.rpc("withdraw_plan_proposal", { p_proposal_id: proposalId });
    if (error) throw new Error(error.message);
  },
  async applyProposal(proposalId: ID): Promise<void> {
    const { supabase } = await requireClientAndUser();
    const { error } = await supabase.rpc("apply_plan_proposal", { p_proposal_id: proposalId });
    if (error) throw new Error(error.message);
  },

  async saveLegs(tripId: ID, dayId: ID, legs: LegInput[]): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    for (const leg of legs) {
      const { error } = await supabase.from("travel_legs").upsert(
        {
          trip_id: tripId,
          day_id: dayId,
          from_item_id: leg.fromItemId,
          to_item_id: leg.toItemId,
          mode: leg.mode,
          distance_m: Math.max(0, Math.round(leg.distanceM)),
          duration_s: Math.max(0, Math.round(leg.durationS)),
          geometry: leg.geometry,
          source: leg.source,
        },
        { onConflict: "from_item_id,to_item_id,mode" },
      );
      if (error) throw new Error(error.message);
    }
  },

  async saveBooking(input: BookingInput): Promise<Booking> {
    const { supabase, user } = await requireClientAndUser();
    const payload: Row = {
      trip_id: input.tripId,
      kind: input.kind,
      title: input.title.trim().slice(0, 120),
      provider: input.provider ?? null,
      confirmation_code: input.confirmationCode ?? null,
      visibility: input.visibility,
      starts_at: input.startsAt ?? null,
      ends_at: input.endsAt ?? null,
      address: input.address ?? null,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      notes: input.notes ?? null,
    };
    if (input.id) {
      const { data, error } = await supabase.from("bookings").update(payload).eq("id", input.id).select("*").single();
      if (error || !data) throw new Error(error?.message ?? "Couldn't update booking.");
      return mapBooking(data as Row);
    }
    const { data, error } = await supabase
      .from("bookings")
      .insert({ ...payload, created_by: user.id })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message ?? "Couldn't save booking.");
    return mapBooking(data as Row);
  },

  async deleteBooking(bookingId: ID): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.from("bookings").delete().eq("id", bookingId);
    if (error) throw new Error(error.message);
  },

  async uploadBookingFile(bookingId: ID, file: File): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    if (file.size > 10_485_760) throw new Error("File must be 10 MB or smaller.");
    const { data: bookingRow, error: bookingErr } = await supabase
      .from("bookings")
      .select("trip_id")
      .eq("id", bookingId)
      .single();
    if (bookingErr || !bookingRow) throw new Error("Booking not found.");
    const tripId = asStr((bookingRow as Row).trip_id);

    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "file";
    const mimeType = file.type || "application/octet-stream";
    const objectPath = `${tripId}/${bookingId}/${crypto.randomUUID()}-${safeFileName}`;
    let storagePath = objectPath;
    const upload = await supabase.storage
      .from("booking-files")
      .upload(objectPath, file, { contentType: mimeType, upsert: false });
    if (upload.error) {
      if (isMissingBucketError(upload.error) && file.size <= 400_000) {
        storagePath = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Couldn’t read file."));
          reader.readAsDataURL(file);
        });
      } else {
        throw new Error(upload.error.message);
      }
    }

    const { error } = await supabase.from("booking_files").insert({
      booking_id: bookingId,
      trip_id: tripId,
      storage_path: storagePath,
      file_name: safeFileName,
      mime_type: mimeType,
      size_bytes: Math.max(1, file.size),
      uploaded_by: user.id,
    });
    if (error) {
      if (!storagePath.startsWith("data:")) {
        await supabase.storage.from("booking-files").remove([storagePath]).catch(() => undefined);
      }
      throw new Error(error.message);
    }
  },
  async deleteBookingFile(fileId): Promise<void> {
    const { supabase } = await requireClientAndUser();
    const { data: row } = await supabase
      .from("booking_files")
      .select("storage_path")
      .eq("id", fileId)
      .maybeSingle();
    const { error } = await supabase.from("booking_files").delete().eq("id", fileId);
    if (error) throw new Error(error.message);
    const path = row && typeof (row as Row).storage_path === "string" ? ((row as Row).storage_path as string) : null;
    if (path && !path.startsWith("data:")) {
      await supabase.storage.from("booking-files").remove([path]).catch(() => undefined);
    }
  },
  async getBookingFileUrl(fileId): Promise<string | null> {
    const { supabase } = await requireClientAndUser();
    const { data: row, error } = await supabase
      .from("booking_files")
      .select("storage_path")
      .eq("id", fileId)
      .maybeSingle();
    if (error || !row || typeof (row as Row).storage_path !== "string") return null;
    const path = (row as Row).storage_path as string;
    if (path.startsWith("data:") || path.startsWith("http")) return path;
    const signed = await supabase.storage.from("booking-files").createSignedUrl(path, 3600);
    return signed.error ? null : (signed.data?.signedUrl ?? null);
  },

  async saveRecap(tripId: ID, patch): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    const payload: Row = { trip_id: tripId, updated_by: user.id };
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.story !== undefined) payload.story = patch.story;
    if (patch.highlights !== undefined) payload.highlights = patch.highlights;
    const { error } = await supabase.from("trip_recaps").upsert(payload, { onConflict: "trip_id" });
    if (error) throw new Error(error.message);
  },

  async addRecapPhoto(input): Promise<void> {
    const { supabase, user } = await requireClientAndUser();
    if (!input.dataUrl.startsWith("data:image/")) {
      throw new Error("That file isn’t an image.");
    }
    if (input.dataUrl.length > 6_500_000) {
      throw new Error("That photo is too large — try a smaller image.");
    }

    const { blob, ext, contentType } = dataUrlToBlob(input.dataUrl);
    const objectPath = `${input.tripId}/${crypto.randomUUID()}.${ext}`;
    let storagePath = objectPath;

    const uploadRes = await supabase.storage
      .from("recap-photos")
      .upload(objectPath, blob, { contentType, upsert: false });

    if (uploadRes.error) {
      // If the Storage bucket migration (0010) hasn't been run yet, store a compact data URL so uploads still work.
      if (isMissingBucketError(uploadRes.error)) {
        storagePath = await compressDataUrlFallback(input.dataUrl, 960, 0.78);
      } else {
        throw new Error(uploadRes.error.message);
      }
    }

    const caption = input.caption ? input.caption.trim().slice(0, 140) || null : null;
    const takenOn = input.takenOn && /^\d{4}-\d{2}-\d{2}$/.test(input.takenOn) ? input.takenOn : null;
    const { error } = await supabase.from("recap_photos").insert({
      trip_id: input.tripId,
      itinerary_item_id: input.itineraryItemId ?? null,
      storage_path: storagePath,
      caption,
      taken_on: takenOn,
      uploaded_by: user.id,
    });
    if (error) {
      if (!storagePath.startsWith("data:")) {
        await supabase.storage.from("recap-photos").remove([storagePath]).catch(() => undefined);
      }
      throw new Error(error.message);
    }
  },
  async updateRecapPhoto(photoId, patch): Promise<void> {
    const { supabase } = await requireClientAndUser();
    const updates: Row = {};
    if (patch.caption !== undefined) {
      updates.caption = patch.caption ? patch.caption.trim().slice(0, 140) || null : null;
    }
    if (patch.takenOn !== undefined) {
      updates.taken_on = patch.takenOn && /^\d{4}-\d{2}-\d{2}$/.test(patch.takenOn) ? patch.takenOn : null;
    }
    if (patch.itineraryItemId !== undefined) {
      updates.itinerary_item_id = patch.itineraryItemId ?? null;
    }
    if (Object.keys(updates).length === 0) return;
    const { error } = await supabase.from("recap_photos").update(updates).eq("id", photoId);
    if (error) throw new Error(error.message);
  },
  async deleteRecapPhoto(photoId): Promise<void> {
    const { supabase } = await requireClientAndUser();
    const { data: row, error: fetchErr } = await supabase
      .from("recap_photos")
      .select("storage_path")
      .eq("id", photoId)
      .maybeSingle();
    if (fetchErr) throw new Error(fetchErr.message);

    const { error } = await supabase.from("recap_photos").delete().eq("id", photoId);
    if (error) throw new Error(error.message);

    const path = row && typeof row.storage_path === "string" ? row.storage_path : null;
    if (path && !path.startsWith("data:") && !path.startsWith("http")) {
      await supabase.storage.from("recap-photos").remove([path]).catch(() => undefined);
    }
  },
  async getRecapPhotoUrl(photoId): Promise<string | null> {
    const { supabase } = await requireClientAndUser();
    const { data: row, error } = await supabase
      .from("recap_photos")
      .select("storage_path")
      .eq("id", photoId)
      .maybeSingle();
    if (error || !row || typeof row.storage_path !== "string") return null;

    const path = row.storage_path;
    if (path.startsWith("data:") || path.startsWith("http")) return path;

    const signed = await supabase.storage.from("recap-photos").createSignedUrl(path, 3600);
    if (signed.error || !signed.data?.signedUrl) return null;
    return signed.data.signedUrl;
  },
};
