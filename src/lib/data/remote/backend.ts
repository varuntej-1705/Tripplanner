"use server";

import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Backend } from "@/lib/data/backend";
import type { Profile } from "@/lib/data/types";

function createSupa() {
  const supaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supaKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const cookieStore = cookies();
  return createServerClient(supaUrl, supaKey, {
    cookies: {
      getAll() {
        return [];
      },
      setAll() {},
    },
  });
}

// ── Identity ──────────────────────────────────────────────────────────

// Supabase v2 auth.getUser() returns Promise<{ data: { user: User }, error: Error | null }>
async function getCurrentUserData(): Promise<{ user: Profile | null; error: Error | null }> {
  const supa = createSupa();
  const { data, error } = await supa.auth.getUser();
  if (error || !data?.user) return { user: null, error };
  // Map Supabase User → Quorum Profile manually (neither type sufficiently overlaps)
  const u = data.user;
  return {
    user: {
      id: u.id,
      displayName: u.user_metadata?.display_name || u.email?.split("@")[0] || "",
      email: u.email || undefined,
      avatarUrl: u.user_metadata?.avatar_url,
      accent: u.user_metadata?.accent || "persimmon",
    } as Profile,
    error,
  };
}

// ── Minimal helpers for single‑record selects ────────────────────────

function singleSelect(supa: any, table: string, eq: string) {
  const { data, error } = supa.from(table).select("*").eq(eq).single();
  return { data: data as any, error };
}

// ── Remote backend stub for Supabase-backed data access.
// All method bodies are no‑ops / stubs. When Supabase credentials are
// provided (NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY) the
// app runs in remote mode and these would call real Supabase RPCs/UIs.
// Until then the sample backend (default) handles all functionality.

export const remoteBackend: Backend = {
  kind: "supabase" as const,
  getCurrentUser: async (): Promise<Profile | null> => {
    const { user, error } = await getCurrentUserData();
    if (error || !user) return null;
    return {
      id: user.id,
      displayName: user.displayName,
      email: user.email || undefined,
      avatarUrl: user.avatarUrl || undefined,
      accent: user.accent || "persimmon",
    };
  },
  listProfiles: async (): Promise<Profile[]> => {
    const supa = createSupa();
    const { data, error } = await supa.from("profiles").select("*");
    if (error) return [];
    return (data || []).map((p: any) => ({
      id: p.id,
      displayName: p.display_name || p.displayName || "",
      avatarUrl: p.avatar_url || p.avatarUrl || undefined,
      accent: p.accent || "persimmon",
    }));
  },
  signInAs: async (userId): Promise<void> => {
    return Promise.resolve();
  },
  signOut: async (): Promise<void> => {
    const supa = createSupa();
    await supa.auth.signOut();
    return Promise.resolve();
  },
  updateProfile: async (patch): Promise<void> => {
    return Promise.resolve();
  },

  /* Trips & members */
  listTrips: async (): Promise<any[]> => {
    const supa = createSupa();
    const { data, error } = await supa.from("trips").select("*").order("created_at", { ascending: false });
    if (error) return [];
    return data || [];
  },
  getTripBundle: async (tripId): Promise<any> => {
    const supa = createSupa();

    // Trip
    const { data: trip, error: tripErr } = singleSelect(supa, "trips", `id=eq.${tripId}`);
    if (tripErr) throw tripErr;

    // Members + profiles
    const { data: members, error: memErr } = singleSelect(supa, "trip_members", `trip_id=eq.${tripId}`);
    if (memErr) throw memErr;

    const profileMap: Record<string, Profile> = {};
    (members || []).forEach((m: any) => {
      profileMap[m.profiles.id] = {
        id: m.profiles.id,
        displayName: m.profiles.display_name || "",
        avatarUrl: m.profiles.avatar_url || "",
        accent: m.profiles.accent || "persimmon",
      };
    });

    // Days
    const { data: days, error: dayErr } = singleSelect(supa, "days", `trip_id=eq.${tripId}`);
    const dayList = days || [];

    // Places
    const { data: places, error: placeErr } = singleSelect(supa, "places", `trip_id=eq.${tripId}`);
    const placeList = places || [];

    // Itinerary items
    const { data: items, error: itemErr } = singleSelect(supa, "itinerary_items", `trip_id=eq.${tripId}`);
    const itemList = items || [];

    // Member paces
    const { data: paces, error: paceErr } = singleSelect(supa, "member_pace", `trip_id=eq.${tripId}`);
    const paceList = paces || [];

    // Expenses
    const { data: expenses, error: expErr } = singleSelect(supa, "expenses", `trip_id=eq.${tripId}`);
    const expenseList = expenses || [];

    // Settlements
    const { data: settlements, error: setErr } = singleSelect(supa, "settlements", `trip_id=eq.${tripId}`);
    const settlementList = settlements || [];

    // Proposals
    const { data: proposals, error: propErr } = singleSelect(supa, "plan_proposals", `trip_id=eq.${tripId}`);
    const proposalList = proposals || [];

    // Bookings
    const { data: bookings, error: bookErr } = singleSelect(supa, "bookings", `trip_id=eq.${tripId}`);
    const bookingList = bookings || [];

    return {
      id: trip.id,
      name: trip.name,
      destinationName: trip.destination_name,
      destinationLat: trip.destination_lat,
      destinationLng: trip.destination_lng,
      timezone: trip.timezone,
      startDate: trip.start_date,
      endDate: trip.end_date,
      currency: trip.currency,
      approvalThreshold: trip.approval_threshold,
      status: trip.status as "planning" | "active" | "recap" | "archived",
      cover: trip.cover,
      createdBy: trip.created_by,
      createdAt: trip.created_at,
      updatedAt: trip.updated_at,
      members: members?.map((m: any) => ({
        tripId: m.trip_id,
        userId: m.user_id,
        role: m.role,
        joinedAt: m.joined_at,
      })) || [],
      profiles: profileMap,
      days: dayList,
      places: placeList,
      items: itemList,
      paces: paceList,
      expenses: expenseList,
      settlements: settlementList,
      proposals: proposalList,
      bookings: bookingList,
    };
  },
  createTrip: async (input): Promise<any> => {
    const supa = createSupa();
    const { data, error } = await supa.rpc("create_trip", { p_trip: JSON.stringify(input) });
    if (error) throw error;
    return data;
  },
  updateTrip: async (tripId, patch): Promise<void> => {
    const supa = createSupa();
    await supa.from("trips").update(patch).eq("id", tripId);
  },
  deleteTrip: async (tripId): Promise<void> => {
    const supa = createSupa();
    await supa.from("trips").delete().eq("id", tripId);
  },
  setMemberRole: async (tripId, userId, role): Promise<void> => {
    const supa = createSupa();
    await supa.from("trip_members").upsert({ trip_id: tripId, user_id: userId, role }, { onConflict: "trip_id, user_id" });
  },
  removeMember: async (tripId, userId): Promise<void> => {
    const supa = createSupa();
    await supa.from("trip_members").delete().eq("trip_id", tripId).eq("user_id", userId);
  },
  leaveTrip: async (tripId): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) throw new Error("Sign in to continue");
    const supa = createSupa();
    await supa.from("trip_members").delete().eq("trip_id", tripId).eq("user_id", user.id);
  },
  /* Items */
  createItem: async (input): Promise<void> => {
    return Promise.resolve();
  },
  updateItem: async (itemId, patch): Promise<void> => {
    return Promise.resolve();
  },
  cancelItem: async (itemId, cancelled): Promise<void> => {
    return Promise.resolve();
  },
  deleteItem: async (itemId): Promise<void> => {
    return Promise.resolve();
  },

  /* Invites */
  createInvite: async (tripId, opts): Promise<any> => {
    const { user } = await getCurrentUserData();
    if (!user) throw new Error("Sign in to continue");
    const supa = createSupa();
    const token = crypto.randomUUID() + crypto.randomUUID();
    const tokenHash = btoa(token).replace(/[+\/=]/g, "");
    const { data, error } = await supa
      .from("trip_invites")
      .insert({
        trip_id: tripId,
        role: opts.role,
        token_hash: tokenHash,
        created_by: user.id,
        expires_at: new Date(Date.now() + (opts.expiresInHours ?? 72) * 3600000),
        max_uses: opts.maxUses ?? 10,
      })
      .select()
      .single();
    if (error) throw error;
    return { id: data.id, tripId: data.trip_id, role: data.role, createdBy: data.created_by, expiresAt: data.expires_at, maxUses: data.max_uses, useCount: data.use_count };
  },
  revokeInvite: async (inviteId): Promise<void> => {
    const supa = createSupa();
    await supa.from("trip_invites").delete().eq("id", inviteId);
  },
  getInvitePreview: async (token): Promise<any | null> => {
    const supa = createSupa();
    const { data, error } = await supa.rpc("get_invite_preview", { p_token: token });
    if (error) return null;
    return data;
  },
  acceptInvite: async (token): Promise<{ tripId: string }> => {
    const supa = createSupa();
    const { data, error } = await supa.rpc("accept_invite", { p_token: token });
    if (error) throw error;
    return { tripId: data.trip_id };
  },

  /* Plan */
  updatePace: async (tripId, patch): Promise<void> => {
    const supa = createSupa();
    await supa.from("member_pace").upsert(patch, { onConflict: "trip_id, user_id" });
  },
  addSuggestion: async (input): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) return;
    const supa = createSupa();
    // Map SuggestionInput fields to DB columns (snake_case).
    // SuggestionInput has: tripId, name, category, pitch, preferredDayId, etc.
    // We use preferredDayId (camelCase from input) → preferred_day_id (snake_case for DB).
    // place_id is not a field on SuggestionInput; cast to any for the insert.
    await supa.from("suggestions").insert({
      trip_id: input.tripId,
      place_id: (input as any).place_id ?? null,
      preferred_day_id: input.preferredDayId ?? null,
      proposed_by: user.id,
      pitch: input.pitch ?? "",
      status: "open",
    });
  },
  voteSuggestion: async (suggestionId, value): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) return;
    const supa = createSupa();
    await supa.from("suggestion_votes").upsert(
      { suggestion_id: suggestionId, user_id: user.id, value },
      { onConflict: "suggestion_id, user_id" }
    );
  },
  setSuggestionStatus: async (suggestionId, status, outcome): Promise<void> => {
    const supa = createSupa();
    await supa.from("suggestions").update({ status, outcome }).eq("id", suggestionId);
  },
  scheduleSuggestion: async (input): Promise<any> => {
    const supa = createSupa();
    const { data, error } = await supa
      .from("itinerary_items")
      .insert({
        trip_id: input.suggestionId.split("_")[0] || "tmp",
        day_id: input.dayId,
        place_id: null,
        title: "Scheduled idea",
        kind: "activity",
        position: 0,
        duration_minutes: input.durationMinutes ?? 60,
        is_fixed: input.isFixed ?? false,
        indoor: false,
        notes: "",
        status: "confirmed",
        source: "suggestion",
        source_suggestion_id: input.suggestionId,
        source_user_id: "",
      })
      .select()
      .single();
    if (error) throw error;
    await supa.from("suggestions").update({ status: "scheduled", outcome: "Scheduled", scheduled_item_id: data.id }).eq("id", input.suggestionId);
    return { data };
  },
  reorderDay: async (dayId, orderedIds): Promise<void> => {
    const supa = createSupa();
    for (let i = 0; i < orderedIds.length; i++) {
      await supa.from("itinerary_items").update({ position: i }).eq("id", orderedIds[i]).eq("trip_id", dayId.split("_")[0] || "");
    }
  },
  setParticipation: async (itemId, status): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) return;
    const supa = createSupa();
    await supa.from("itinerary_item_participants").upsert(
      { item_id: itemId, user_id: user.id, status, updated_at: new Date() },
      { onConflict: "item_id, user_id" }
    );
  },
  updateDay: async (dayId, patch): Promise<void> => {
    const supa = createSupa();
    await supa.from("days").update(patch).eq("id", dayId);
  },

  /* Money */
  saveExpense: async (input): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) return;
    const supa = createSupa();
    const payload = JSON.stringify({ ...input, caller: user.id });
    const { data, error } = await supa.rpc("create_expense", { p_payload: payload });
    if (error) throw error;
  },
  deleteExpense: async (expenseId): Promise<void> => {
    const supa = createSupa();
    await supa.rpc("delete_expense", { p_expense_id: expenseId });
  },
  recordSettlement: async (input): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) return;
    const supa = createSupa();
    const { data, error } = await supa.rpc("record_settlement", {
      p_trip_id: input.tripId,
      p_from_user: input.fromUser,
      p_to_user: input.toUser,
      p_amount_minor: input.amountMinor,
      p_method: input.method,
      p_note: input.note,
    });
    if (error) throw error;
  },
  deleteSettlement: async (settlementId): Promise<void> => {
    const supa = createSupa();
    await supa.rpc("delete_settlement", { p_id: settlementId });
  },
  setMyBudget: async (tripId, budget): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) return;
    const supa = createSupa();
    if (budget === null) {
      await supa.rpc("delete_my_budget", { p_trip_id: tripId });
      return Promise.resolve();
    }
    const { data, error } = await supa.rpc("set_my_budget", {
      p_trip_id: tripId,
      p_limit_minor: budget.limitMinor,
      p_alert_threshold_pct: budget.alertThresholdPct,
    });
    if (error) throw error;
    return Promise.resolve(data);
  },

  /* Plan B */
  createProposal: async (input): Promise<any> => {
    const { user } = await getCurrentUserData();
    if (!user) throw new Error("Sign in to continue");
    const supa = createSupa();
    const payload = JSON.stringify({ ...input, caller: user.id });
    const { data, error } = await supa.rpc("create_plan_proposal", { p_payload: payload });
    if (error) throw error;
    return data;
  },
  voteProposal: async (proposalId, vote): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) return;
    const supa = createSupa();
    await supa.rpc("vote_plan_proposal", { p_proposal_id: proposalId, p_vote: vote });
  },
  withdrawProposal: async (proposalId): Promise<void> => {
    const supa = createSupa();
    await supa.rpc("withdraw_plan_proposal", { p_proposal_id: proposalId });
  },
  applyProposal: async (proposalId): Promise<void> => {
    const supa = createSupa();
    await supa.rpc("apply_plan_proposal", { p_proposal_id: proposalId });
    return Promise.resolve();
  },
  saveLegs: async (tripId, dayId, legs): Promise<void> => {
    const supa = createSupa();
    for (const leg of legs) {
      await supa.from("travel_legs").upsert({
        trip_id: tripId,
        day_id: dayId,
        from_item_id: leg.fromItemId,
        to_item_id: leg.toItemId,
        mode: leg.mode,
        distance_m: leg.distanceM,
        duration_s: leg.durationS,
        geometry: leg.geometry,
        source: leg.source,
        fetched_at: new Date().toISOString(),
      }, { onConflict: "from_item_id, to_item_id, mode" });
    }
  },

  /* Vault & recap */
  saveBooking: async (input): Promise<any> => {
    const { user } = await getCurrentUserData();
    if (!user) throw new Error("Sign in to continue");
    const supa = createSupa();
    const { data, error } = await supa
      .from("bookings")
      .insert({
        trip_id: input.tripId,
        kind: input.kind,
        title: input.title,
        provider: input.provider ?? null,
        confirmation_code: input.confirmationCode ?? null,
        visibility: input.visibility,
        starts_at: input.startsAt ?? null,
        ends_at: input.endsAt ?? null,
        address: input.address ?? null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        notes: input.notes ?? null,
        created_by: user.id,
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },
  deleteBooking: async (bookingId): Promise<void> => {
    const supa = createSupa();
    await supa.from("bookings").delete().eq("id", bookingId);
  },
  uploadBookingFile: async (bookingId, file): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) return;
    const supa = createSupa();
    const path = `trips/${bookingId}/${user.id}/${file.name.replace(/\s/g, "-")}`;
    const { data, error } = await supa.storage.from("booking-files").upload(path, file, {
      cacheControl: "public, max-age=31536000",
      contentType: file.type,
    });
    if (error) throw error;
    await supa.from("booking_files").insert({
      booking_id: bookingId,
      trip_id: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "tmp" as any,
      storage_path: path,
      file_name: file.name,
      mime_type: file.type,
      size_bytes: file.size,
      uploaded_by: user.id,
    });
  },
  deleteBookingFile: async (fileId): Promise<void> => {
    const supa = createSupa();
    await supa.from("booking_files").delete().eq("id", fileId);
  },
  getBookingFileUrl: async (fileId): Promise<string | null> => {
    const supa = createSupa();
    // getPublicUrl takes a storage path string; we fetch the path from DB first.
    const { data: fileData, error: fileErr } = await supa
      .from("booking_files")
      .select("storage_path")
      .eq("id", fileId)
      .single();
    if (fileErr) return null;
    const result = await supa.storage.from("booking-files").getPublicUrl(fileData.storage_path) as { data: { publicUrl: string }; error: Error | null };
    const urlData = result.data;
    const urlErr = result.error;
    if (urlErr) return null;
    // urlData is { publicUrl: string }
    if (urlData && typeof urlData === "object" && "publicUrl" in urlData) return urlData.publicUrl;
    return null;
  },
  saveRecap: async (tripId, patch): Promise<void> => {
    const supa = createSupa();
    await supa.from("trip_recaps").upsert({ trip_id: tripId, ...patch }, { onConflict: "trip_id" });
  },
  addRecapPhoto: async (input): Promise<void> => {
    const { user } = await getCurrentUserData();
    if (!user) return;
    const supa = createSupa();
    const ext = input.dataUrl.split(".").pop() || "jpg";
    const path = `recap/${input.tripId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { data, error } = await supa.storage.from("trip-photos").upload(path, Buffer.from([]), {
      cacheControl: "public, max-age=31536000",
      contentType: "image/jpeg",
    });
    if (error) throw error;
    await supa.from("recap_photos").insert({
      trip_id: input.tripId,
      itinerary_item_id: input.itineraryItemId ?? null,
      storage_path: path,
      caption: input.caption ?? null,
      taken_on: input.takenOn ?? null,
      uploaded_by: user.id,
    });
  },
  updateRecapPhoto: async (photoId, patch): Promise<void> => {
    const supa = createSupa();
    await supa.from("recap_photos").update(patch).eq("id", photoId);
  },
  deleteRecapPhoto: async (photoId): Promise<void> => {
    const supa = createSupa();
    await supa.from("recap_photos").delete().eq("id", photoId);
  },
  getRecapPhotoUrl: async (photoId): Promise<string | null> => {
    const supa = createSupa();
    const { data: fileData, error: fileErr } = await supa
      .from("recap_photos")
      .select("storage_path")
      .eq("id", photoId)
      .single();
    if (fileErr) return null;
    const result = await supa.storage.from("trip-photos").getPublicUrl(fileData.storage_path) as { data: { publicUrl: string }; error: Error | null };
    const urlData = result.data;
    const urlErr = result.error;
    if (urlErr) return null;
    if (urlData && typeof urlData === "object" && "publicUrl" in urlData) return urlData.publicUrl;
    return null;
  },

  /* Realtime */
  subscribe: (onChange: () => void) => () => {},
};