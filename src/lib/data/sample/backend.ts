import type {
  Backend,
  BookingInput,
  ExpenseInput,
  ItemInput,
  ItemPatch,
  LegInput,
  ProposalInput,
  RecapPhotoInput,
  SettlementInput,
  SuggestionInput,
  TripPatch,
} from "@/lib/data/backend";
import { ALLOWED_BOOKING_FILE_TYPES, MAX_UPLOAD_BYTES } from "@/lib/data/backend";
import {
  ACCENT_KEYS,
  CARTOON_LOOKS,
  COVER_KEYS,
  WIDGET_KEYS,
  type ActivityEntry,
  type Booking,
  type BookingFile,
  type Category,
  type CreateTripInput,
  type EnergyProfile,
  type Expense,
  type ExpenseCategory,
  type FoodPreference,
  type FriendRequestItem,
  type FriendSummary,
  type FriendsDirectory,
  type ID,
  type InvitePreview,
  type ItineraryItem,
  type ItemKind,
  type JoinByCodeResult,
  type JoinRequest,
  type MemberPace,
  type PayeeUpiInfo,
  type PlanProposal,
  type Profile,
  type ProposalVote,
  type SuggestionVote,
  type Trip,
  type TripBundle,
  type TripInvitationItem,
  type TripJoinCodeInfo,
  type TripMateSuggestion,
  type TripMember,
  type TripSummary,
  type TravelBadge,
  type UpdateMyProfileInput,
  type UserUpiInfo,
} from "@/lib/data/types";
import { isValidAvatarUrl } from "@/lib/avatar-upload";
import { computeBalances } from "@/lib/domain/money";
import { generateJoinCode, isValidJoinCode, normalizeJoinCode } from "@/lib/join-code";
import { isValidUpiId, isValidUpiRef, normalizeUpiId } from "@/lib/upi";
import { canEditBooking, canEditExpense, canManage, canViewBooking } from "@/lib/domain/permissions";
import { sharesAreValid } from "@/lib/domain/money";
import { nextPosition } from "@/lib/domain/schedule";
import {
  addDays,
  diffDays,
  eachDate,
  formatDayDate,
  isValidISODate,
  isValidTime,
  parseTime,
  todayInTimezone,
} from "@/lib/domain/time";
import { describeQuorum, requiredApprovals, tallyVotes } from "@/lib/domain/voting";
import { idbDelete, idbGet, idbPut } from "@/lib/offline/idb";
import { samplePhotoDataUrl } from "./photos";
import {
  DEMO_TIMEZONE,
  DEMO_TRIP_ID,
  SAMPLE_USERS,
  SAMPLE_VERSION,
  createSeedBudgets,
  createSeedState,
  type SampleBudgetMap,
  type SampleInvite,
  type SampleState,
} from "./seed";
import { sampleWeatherSnapshots } from "./weather";

/**
 * SAMPLE BACKEND — an in-browser implementation of the Backend contract, persisted
 * to localStorage with cross-tab sync (BroadcastChannel + storage events).
 *
 * It intentionally mirrors the server rules (roles, tally thresholds, apply-only-when-
 * approved, private bookings, owner-only budgets) so sample mode behaves like the real
 * thing. It is NOT a security boundary: there are no real accounts. Real enforcement is
 * in Postgres RLS + RPCs when NEXT_PUBLIC_DATA_BACKEND=supabase.
 */

const STATE_KEY = "quorum-sample-state-v1";
const BUDGET_KEY = "quorum-sample-budgets-v1";
const USER_KEY = "quorum-sample-user-v1";
const CHANNEL_NAME = "quorum-sample-sync";

const isBrowser = typeof window !== "undefined";
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;
let storageBound = false;

function ensureChannel() {
  if (!isBrowser) return;
  if (!channel && typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = () => listeners.forEach((l) => l());
  }
  if (!storageBound) {
    storageBound = true;
    window.addEventListener("storage", (e) => {
      if (e.key === STATE_KEY || e.key === BUDGET_KEY || e.key === USER_KEY) listeners.forEach((l) => l());
    });
    window.addEventListener("focus", () => {
      // another tab may have seeded or changed state without a storage event reaching us
      listeners.forEach((l) => l());
    });
  }
}

function notify() {
  ensureChannel();
  listeners.forEach((l) => l());
  try {
    channel?.postMessage({ t: Date.now() });
  } catch {
    /* channel closed */
  }
}

function uid4(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `id-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  }
}

function randomToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/* ── Persistence ─────────────────────────────────────────────────────────── */

function writeState(state: SampleState) {
  if (!isBrowser) return;
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    throw new Error("This browser's storage is full. Delete a photo or reset the sample data, then try again.");
  }
}

function shiftIso(iso: string | null, days: number): string | null {
  if (!iso) return iso;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  return new Date(t + days * 86_400_000).toISOString();
}

/** Keeps the demo trip aligned with the real "today" so the Today view and forecast stay useful. */
function shiftDemoToToday(state: SampleState, today: string) {
  const delta = diffDays(state.anchorDate, today);
  if (delta === 0) return;
  const trip = state.trips.find((t) => t.id === DEMO_TRIP_ID);
  if (trip) {
    trip.startDate = addDays(trip.startDate, delta);
    trip.endDate = addDays(trip.endDate, delta);
    for (const d of state.days) if (d.tripId === DEMO_TRIP_ID) d.date = addDays(d.date, delta);
    for (const e of state.expenses) if (e.tripId === DEMO_TRIP_ID) e.spentOn = addDays(e.spentOn, delta);
    for (const p of state.recapPhotos) if (p.tripId === DEMO_TRIP_ID && p.takenOn) p.takenOn = addDays(p.takenOn, delta);
    for (const b of state.bookings) {
      if (b.tripId !== DEMO_TRIP_ID) continue;
      b.startsAt = shiftIso(b.startsAt, delta);
      b.endsAt = shiftIso(b.endsAt, delta);
    }
  }
  state.anchorDate = today;
}

function freshState(): SampleState {
  const s = createSeedState();
  if (isBrowser) {
    writeState(s);
    writeBudgets(createSeedBudgets(s.anchorDate));
    try {
      if (!window.localStorage.getItem(USER_KEY)) window.localStorage.setItem(USER_KEY, SAMPLE_USERS.maya);
    } catch {
      /* ignore */
    }
  }
  return s;
}

function ensureRoomArrays(state: SampleState): SampleState {
  if (!Array.isArray(state.contacts)) state.contacts = [];
  if (!Array.isArray(state.upiIds)) state.upiIds = [];
  if (!Array.isArray(state.reminders)) state.reminders = [];
  if (!Array.isArray(state.joinCodes)) state.joinCodes = [];
  if (!Array.isArray(state.joinAttempts)) state.joinAttempts = [];
  if (!Array.isArray(state.joinRequests)) state.joinRequests = [];
  if (!Array.isArray(state.friendships)) state.friendships = [];
  if (!Array.isArray(state.invitations)) state.invitations = [];
  if (!Array.isArray(state.completions)) state.completions = [];
  if (!Array.isArray(state.widgetPrefs)) state.widgetPrefs = [];
  if (!Array.isArray(state.memberAvatars)) state.memberAvatars = [];
  if (!Array.isArray(state.celebrations)) state.celebrations = [];
  return state;
}

function readState(): SampleState {
  if (!isBrowser) return createSeedState();
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STATE_KEY);
  } catch {
    return createSeedState();
  }
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as SampleState;
      if (parsed && parsed.version === SAMPLE_VERSION && Array.isArray(parsed.trips)) {
        ensureRoomArrays(parsed);
        const today = todayInTimezone(DEMO_TIMEZONE);
        if (parsed.anchorDate !== today) {
          shiftDemoToToday(parsed, today);
          writeState(parsed);
        }
        return parsed;
      }
    } catch {
      /* corrupt state — reseed below */
    }
  }
  return freshState();
}

function commit(state: SampleState) {
  writeState(state);
  notify();
}

function readBudgets(): SampleBudgetMap {
  if (!isBrowser) return {};
  try {
    const raw = window.localStorage.getItem(BUDGET_KEY);
    return raw ? (JSON.parse(raw) as SampleBudgetMap) : {};
  } catch {
    return {};
  }
}

function writeBudgets(map: SampleBudgetMap) {
  if (!isBrowser) return;
  try {
    window.localStorage.setItem(BUDGET_KEY, JSON.stringify(map));
  } catch {
    throw new Error("This browser's storage is full.");
  }
}

function getUid(): string | null {
  if (!isBrowser) return null;
  try {
    const id = window.localStorage.getItem(USER_KEY);
    return id && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

/* ── Guards & helpers ────────────────────────────────────────────────────── */

function requireUid(state: SampleState): string {
  const uid = getUid();
  if (!uid || !state.profiles.some((p) => p.id === uid)) throw new Error("Sign in to continue.");
  return uid;
}

function memberOf(state: SampleState, tripId: ID, userId: ID): TripMember | undefined {
  return state.members.find((m) => m.tripId === tripId && m.userId === userId);
}

function requireMember(state: SampleState, tripId: ID, userId: ID): TripMember {
  const m = memberOf(state, tripId, userId);
  if (!m) throw new Error("You're not a member of this trip.");
  return m;
}

function requireManager(state: SampleState, tripId: ID, userId: ID): TripMember {
  const m = requireMember(state, tripId, userId);
  if (!canManage(m.role)) throw new Error("Only the trip owner or a planner can do that.");
  return m;
}

function requireOwner(state: SampleState, tripId: ID, userId: ID): TripMember {
  const m = requireMember(state, tripId, userId);
  if (m.role !== "owner") throw new Error("Only the trip owner can do that.");
  return m;
}

function tripOf(state: SampleState, tripId: ID): Trip {
  const t = state.trips.find((x) => x.id === tripId);
  if (!t) throw new Error("That trip no longer exists.");
  return t;
}

function logActivity(
  state: SampleState,
  tripId: ID,
  actorId: ID | null,
  verb: string,
  entityType: string,
  entityId: ID | null,
  summary: string,
): void {
  const entry: ActivityEntry = {
    id: `act-${uid4()}`,
    tripId,
    actorId,
    verb,
    entityType,
    entityId,
    summary,
    createdAt: new Date().toISOString(),
  };
  state.activity.push(entry);
  const forTrip = state.activity.filter((a) => a.tripId === tripId);
  if (forTrip.length > 200) {
    const drop = new Set(forTrip.slice(0, forTrip.length - 200).map((a) => a.id));
    state.activity = state.activity.filter((a) => !drop.has(a.id));
  }
}

function firstName(state: SampleState, userId: ID): string {
  return state.profiles.find((p) => p.id === userId)?.displayName.split(" ")[0] ?? "Someone";
}

function dayNumber(state: SampleState, tripId: ID, dayId: ID): number {
  const days = state.days.filter((d) => d.tripId === tripId).sort((a, b) => a.date.localeCompare(b.date));
  return days.findIndex((d) => d.id === dayId) + 1;
}

function defaultPace(tripId: ID, userId: ID): MemberPace {
  return {
    tripId,
    userId,
    maxWalkingMinutes: 90,
    earliestStart: "09:00",
    latestEnd: "22:00",
    energyProfile: "moderate",
    needsRestBreaks: true,
    notes: null,
  };
}

function kindFromCategory(category: Category): ItemKind {
  if (category === "food") return "food";
  if (category === "transport") return "transport";
  if (category === "stay") return "stay";
  return "activity";
}

function addParticipantsForItem(state: SampleState, tripId: ID, itemId: ID) {
  for (const m of state.members.filter((x) => x.tripId === tripId)) {
    if (!state.participants.some((p) => p.itemId === itemId && p.userId === m.userId)) {
      state.participants.push({ itemId, tripId, userId: m.userId, status: "in" });
    }
  }
}

function cleanText(value: string | null | undefined, max: number, label: string, required = false): string | null {
  const v = (value ?? "").trim();
  if (!v) {
    if (required) throw new Error(`${label} is required.`);
    return null;
  }
  if (v.length > max) throw new Error(`${label} must be ${max} characters or fewer.`);
  return v;
}

function validCoord(lat: number | null | undefined, lng: number | null | undefined): { lat: number | null; lng: number | null } {
  const okLat = typeof lat === "number" && Number.isFinite(lat) && lat >= -90 && lat <= 90;
  const okLng = typeof lng === "number" && Number.isFinite(lng) && lng >= -180 && lng <= 180;
  if (okLat !== okLng) throw new Error("Enter both latitude and longitude, or neither.");
  return { lat: okLat ? (lat as number) : null, lng: okLng ? (lng as number) : null };
}

function optionalCost(value: number | null | undefined): number | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Estimated cost must be zero or more.");
  return value;
}

/* ── Trip deletion helper ────────────────────────────────────────────────── */

function deleteTripRows(state: SampleState, tripId: ID) {
  const dropFiles = state.bookingFiles.filter((f) => f.tripId === tripId);
  const dropPhotos = state.recapPhotos.filter((p) => p.tripId === tripId);
  for (const f of dropFiles) if (f.storagePath.startsWith("sample/")) void idbDelete("files", f.storagePath);
  for (const p of dropPhotos) if (p.storagePath.startsWith("sample:")) void idbDelete("photos", p.storagePath);
  state.trips = state.trips.filter((t) => t.id !== tripId);
  state.members = state.members.filter((r) => r.tripId !== tripId);
  state.joinCodes = state.joinCodes.filter((r) => r.tripId !== tripId);
  state.joinRequests = state.joinRequests.filter((r) => r.tripId !== tripId);
  state.invitations = state.invitations.filter((r) => r.tripId !== tripId);
  state.invites = state.invites.filter((r) => r.tripId !== tripId);
  state.days = state.days.filter((r) => r.tripId !== tripId);
  state.places = state.places.filter((r) => r.tripId !== tripId);
  state.suggestions = state.suggestions.filter((r) => r.tripId !== tripId);
  state.suggestionVotes = state.suggestionVotes.filter((r) => r.tripId !== tripId);
  state.items = state.items.filter((r) => r.tripId !== tripId);
  state.participants = state.participants.filter((r) => r.tripId !== tripId);
  state.paces = state.paces.filter((r) => r.tripId !== tripId);
  state.expenses = state.expenses.filter((r) => r.tripId !== tripId);
  state.expenseParticipants = state.expenseParticipants.filter((r) => r.tripId !== tripId);
  state.settlements = state.settlements.filter((r) => r.tripId !== tripId);
  state.proposals = state.proposals.filter((r) => r.tripId !== tripId);
  state.proposalVotes = state.proposalVotes.filter((r) => r.tripId !== tripId);
  state.bookings = state.bookings.filter((r) => r.tripId !== tripId);
  state.bookingFiles = state.bookingFiles.filter((r) => r.tripId !== tripId);
  state.recapPhotos = state.recapPhotos.filter((r) => r.tripId !== tripId);
  state.recaps = state.recaps.filter((r) => r.tripId !== tripId);
  state.legs = state.legs.filter((r) => r.tripId !== tripId);
  state.activity = state.activity.filter((r) => r.tripId !== tripId);
}

/* ── Applying approved Plan B ops ────────────────────────────────────────── */

function applyOpsToDraft(draft: SampleState, proposal: PlanProposal, actorId: ID, nowIso: string) {
  const tripId = proposal.tripId;
  const markSuggestionScheduled = (suggestionId: ID | null | undefined, itemId: ID, dayId: ID) => {
    if (!suggestionId) return;
    const s = draft.suggestions.find((x) => x.id === suggestionId && x.tripId === tripId);
    if (s && s.status === "open") {
      const day = draft.days.find((d) => d.id === dayId);
      s.status = "scheduled";
      s.scheduledItemId = itemId;
      s.outcome = `Scheduled ${day ? formatDayDate(day.date) : ""} via Plan B`.trim();
      s.updatedAt = nowIso;
    }
  };
  const dayInTrip = (dayId: ID) => {
    const d = draft.days.find((x) => x.id === dayId && x.tripId === tripId);
    if (!d) throw new Error("This proposal points at a day that no longer exists.");
    return d;
  };
  for (const op of proposal.ops) {
    if (op.op === "patch") {
      const item = draft.items.find((i) => i.id === op.itemId && i.tripId === tripId);
      if (!item) throw new Error("A stop in this proposal no longer exists. Withdraw it and check again.");
      if (item.isFixed || item.status === "cancelled") continue;
      const p = op.patch;
      if (p.dayId !== undefined) {
        dayInTrip(p.dayId);
        if (p.dayId !== item.dayId) {
          item.dayId = p.dayId;
          item.position = p.position ?? nextPosition(draft.items, p.dayId);
        } else if (p.position !== undefined) {
          item.position = p.position;
        }
      } else if (p.position !== undefined) {
        item.position = p.position;
      }
      if (p.durationMinutes !== undefined) item.durationMinutes = Math.max(1, Math.min(1440, Math.round(p.durationMinutes)));
      if (p.title !== undefined) item.title = p.title;
      if (p.fixedStartTime !== undefined) item.fixedStartTime = p.fixedStartTime;
      if (p.indoor !== undefined) item.indoor = p.indoor;
      if (p.notes !== undefined) item.notes = p.notes;
      if (p.placeId !== undefined) item.placeId = p.placeId;
      if (p.costEstimateMinor !== undefined) item.costEstimateMinor = p.costEstimateMinor;
      if (p.sourceSuggestionId !== undefined) item.sourceSuggestionId = p.sourceSuggestionId;
      if (p.sourceUserId !== undefined) item.sourceUserId = p.sourceUserId;
      if (p.sourceSuggestionId) item.source = "suggestion";
      item.updatedAt = nowIso;
      markSuggestionScheduled(item.sourceSuggestionId, item.id, item.dayId);
    } else if (op.op === "cancel") {
      const item = draft.items.find((i) => i.id === op.itemId && i.tripId === tripId);
      if (!item) continue;
      if (item.isFixed) continue; // a fixed anchor can never be cancelled by a proposal
      item.status = "cancelled";
      item.updatedAt = nowIso;
    } else if (op.op === "insert") {
      const day = dayInTrip(op.item.dayId);
      const id = `it-${uid4()}`;
      const newItem: ItineraryItem = {
        id,
        tripId,
        dayId: day.id,
        placeId: op.item.placeId,
        title: op.item.title,
        kind: op.item.kind,
        position: op.item.position ?? nextPosition(draft.items, day.id),
        durationMinutes: op.item.durationMinutes,
        fixedStartTime: null,
        isFixed: false,
        indoor: op.item.indoor,
        notes: op.item.notes,
        costEstimateMinor: op.item.costEstimateMinor,
        status: "confirmed",
        source: "plan_b",
        sourceSuggestionId: op.item.sourceSuggestionId,
        sourceUserId: op.item.sourceUserId,
        createdBy: actorId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      draft.items.push(newItem);
      addParticipantsForItem(draft, tripId, id);
      markSuggestionScheduled(op.item.sourceSuggestionId, id, day.id);
    } else if (op.op === "delay_day") {
      const day = dayInTrip(op.dayId);
      day.delayMinutes = Math.max(0, Math.min(480, day.delayMinutes + Math.max(0, Math.round(op.minutes))));
    }
  }
}

/* ── Backend implementation ──────────────────────────────────────────────── */

function emptyBundle(trip: Trip, uid: ID, profiles: Record<ID, Profile>): TripBundle {
  return {
    trip,
    members: [],
    profiles,
    days: [],
    places: [],
    suggestions: [],
    suggestionVotes: [],
    items: [],
    participants: [],
    paces: [],
    expenses: [],
    expenseParticipants: [],
    settlements: [],
    proposals: [],
    proposalVotes: [],
    bookings: [],
    bookingFiles: [],
    recapPhotos: [],
    recap: null,
    activity: [],
    legs: [],
    weather: [],
    invites: [],
    myBudget: null,
    isSample: true,
  };
  void uid;
}

export const sampleBackend: Backend = {
  kind: "sample",

  /* Identity */
  async getCurrentUser() {
    const state = readState();
    const uid = getUid();
    return state.profiles.find((p) => p.id === uid) ?? null;
  },

  async listProfiles() {
    return structuredClone(readState().profiles);
  },

  async signInAs(userId) {
    const state = readState();
    if (!state.profiles.some((p) => p.id === userId)) throw new Error("Unknown sample member.");
    if (isBrowser) window.localStorage.setItem(USER_KEY, userId);
    notify();
  },

  async signOut() {
    if (isBrowser) window.localStorage.removeItem(USER_KEY);
    notify();
  },

  async updateProfile(patch) {
    const state = readState();
    const uid = requireUid(state);
    const profile = state.profiles.find((p) => p.id === uid);
    if (!profile) throw new Error("Profile not found.");
    if (patch.displayName !== undefined) {
      const name = cleanText(patch.displayName, 60, "Name", true)!;
      profile.displayName = name;
      for (const tripId of state.members.filter((m) => m.userId === uid).map((m) => m.tripId)) {
        // keep seeded "Maya did X" activity text readable but do not rewrite history
        void tripId;
      }
    }
    if (patch.accent !== undefined) {
      if (!(ACCENT_KEYS as readonly string[]).includes(patch.accent)) throw new Error("Pick one of the sticker colours.");
      profile.accent = patch.accent;
    }
    commit(state);
  },

  async getMyProfile(): Promise<Profile | null> {
    const state = readState();
    const uid = getUid();
    if (!uid) return null;
    const p = state.profiles.find((x) => x.id === uid);
    if (!p) return null;
    const contact = state.contacts.find((c) => c.userId === uid);
    return structuredClone({
      ...p,
      homeCity: p.homeCity ?? null,
      bio: p.bio ?? null,
      travelBadge: p.travelBadge ?? null,
      foodPreference: p.foodPreference ?? "any",
      travelInterests: p.travelInterests ?? [],
      phoneNumber: contact?.phoneNumber ?? null,
      showPhone: contact?.showPhone ?? false,
    });
  },

  async saveMyProfile(input: UpdateMyProfileInput): Promise<Profile> {
    const state = readState();
    const uid = requireUid(state);
    const profile = state.profiles.find((p) => p.id === uid);
    if (!profile) throw new Error("Profile not found.");

    if (input.displayName !== undefined) {
      profile.displayName = cleanText(input.displayName, 60, "Name", true)!;
    }
    if (input.avatarUrl !== undefined) {
      const cleaned = (input.avatarUrl ?? "").trim();
      if (cleaned && !isValidAvatarUrl(cleaned)) {
        throw new Error("Please upload a valid JPG, PNG, or WebP photo.");
      }
      profile.avatarUrl = cleaned || null;
    }
    if (input.accent !== undefined) {
      if (!(ACCENT_KEYS as readonly string[]).includes(input.accent)) {
        throw new Error("Pick one of the profile colours.");
      }
      profile.accent = input.accent;
    }
    if (input.homeCity !== undefined) {
      profile.homeCity = cleanText(input.homeCity, 80, "Home city");
    }
    if (input.bio !== undefined) {
      profile.bio = cleanText(input.bio, 120, "Short bio");
    }
    if (input.travelBadge !== undefined) {
      const allowedBadges: TravelBadge[] = [
        "planner",
        "foodie",
        "explorer",
        "chill",
        "shutterbug",
        "budget_pro",
        "early_bird",
        "night_owl",
      ];
      if (!input.travelBadge) {
        profile.travelBadge = null;
      } else if (allowedBadges.includes(input.travelBadge)) {
        profile.travelBadge = input.travelBadge;
      } else {
        throw new Error("Invalid travel badge.");
      }
    }
    if (input.foodPreference !== undefined) {
      const allowed: FoodPreference[] = ["any", "veg", "non_veg", "vegan", "jain", "eggetarian", "halal"];
      if (!allowed.includes(input.foodPreference)) throw new Error("Invalid food preference.");
      profile.foodPreference = input.foodPreference;
    }
    if (input.travelInterests !== undefined) {
      const deduped = Array.from(
        new Set(input.travelInterests.map((x) => x.trim().slice(0, 30)).filter(Boolean)),
      ).slice(0, 8);
      profile.travelInterests = deduped;
    }

    let contact = state.contacts.find((c) => c.userId === uid);
    if (input.phoneNumber !== undefined || input.showPhone !== undefined) {
      if (!contact) {
        contact = { userId: uid, phoneNumber: null, showPhone: false };
        state.contacts.push(contact);
      }
      if (input.phoneNumber !== undefined) {
        contact.phoneNumber = cleanText(input.phoneNumber, 24, "Phone number");
      }
      if (input.showPhone !== undefined) {
        contact.showPhone = Boolean(input.showPhone);
      }
    }

    commit(state);
    return structuredClone({
      ...profile,
      homeCity: profile.homeCity ?? null,
      bio: profile.bio ?? null,
      travelBadge: profile.travelBadge ?? null,
      foodPreference: profile.foodPreference ?? "any",
      travelInterests: profile.travelInterests ?? [],
      phoneNumber: contact?.phoneNumber ?? null,
      showPhone: contact?.showPhone ?? false,
    });
  },

  async deleteMyProfile(): Promise<void> {
    const state = readState();
    const uid = requireUid(state);

    const soleOwned = state.members.filter(
      (m) =>
        m.userId === uid &&
        m.role === "owner" &&
        !state.members.some((o) => o.tripId === m.tripId && o.role === "owner" && o.userId !== uid),
    );
    if (soleOwned.length > 0) {
      throw new Error("You are the only admin on one or more trips. Transfer admin role or delete those trips first.");
    }

    state.contacts = state.contacts.filter((c) => c.userId !== uid);
    state.joinAttempts = state.joinAttempts.filter((a) => a.userId !== uid);
    state.friendships = state.friendships.filter((f) => f.requesterId !== uid && f.addresseeId !== uid);
    state.invitations = state.invitations.filter((i) => i.inviterId !== uid && i.inviteeId !== uid);
    state.joinRequests = state.joinRequests.filter((r) => r.userId !== uid);
    state.members = state.members.filter((m) => m.userId !== uid);
    state.paces = state.paces.filter((p) => p.userId !== uid);

    const profile = state.profiles.find((p) => p.id === uid);
    if (profile) {
      profile.displayName = "Deleted traveller";
      profile.avatarUrl = null;
      profile.accent = "ink";
      profile.homeCity = null;
      profile.foodPreference = "any";
      profile.travelInterests = [];
    }
    if (isBrowser) window.localStorage.removeItem(USER_KEY);
    commit(state);
  },

  /* Trips */
  async listTrips(): Promise<TripSummary[]> {
    const state = readState();
    const uid = getUid();
    if (!uid) return [];
    const out: TripSummary[] = [];
    for (const m of state.members.filter((x) => x.userId === uid)) {
      const trip = state.trips.find((t) => t.id === m.tripId);
      if (!trip) continue;
      const members = state.members.filter((x) => x.tripId === trip.id);
      const names = members.map((x) => state.profiles.find((p) => p.id === x.userId)?.displayName ?? "?");
      const items = state.items.filter((i) => i.tripId === trip.id && i.status === "confirmed");
      const openIdeas = state.suggestions.filter((s) => s.tripId === trip.id && s.status === "open").length;
      const days = state.days.filter((d) => d.tripId === trip.id);
      const todayDay = days.find((d) => d.date === todayInTimezone(trip.timezone || DEMO_TIMEZONE));
      const nextItem = todayDay
        ? [...items].filter((i) => i.dayId === todayDay.id).sort((a, b) => a.position - b.position)[0]
        : undefined;
      out.push({
        trip,
        role: m.role,
        memberCount: members.length,
        memberNames: names,
        itemCount: items.length,
        openIdeas,
        nextUp: nextItem ? nextItem.title : null,
      });
    }
    return structuredClone(out.sort((a, b) => a.trip.startDate.localeCompare(b.trip.startDate)));
  },

  async getTripBundle(tripId): Promise<TripBundle> {
    const state = readState();
    const uid = requireUid(state);
    const member = requireMember(state, tripId, uid);
    const trip = tripOf(state, tripId);
    const nowIso = new Date().toISOString();

    // lazy expiry of stale proposals (mirrors expire_plan_proposals RPC)
    let changed = false;
    for (const p of state.proposals) {
      if (p.tripId === tripId && p.status === "open" && p.expiresAt <= nowIso) {
        p.status = "expired";
        p.decidedAt = nowIso;
        changed = true;
      }
    }
    if (changed) writeState(state);

    const members = state.members.filter((m) => m.tripId === tripId);
    const profiles: Record<ID, Profile> = {};
    for (const m of members) {
      const p = state.profiles.find((x) => x.id === m.userId);
      if (p) profiles[p.id] = p;
    }
    const bookings = state.bookings.filter((b) => b.tripId === tripId && canViewBooking(b, uid));
    const bookingIds = new Set(bookings.map((b) => b.id));
    const budgets = readBudgets();
    const myBudget = budgets[`${tripId}:${uid}`] ?? null;

    const bundle: TripBundle = {
      trip,
      members,
      profiles,
      days: state.days.filter((d) => d.tripId === tripId).sort((a, b) => a.date.localeCompare(b.date)),
      places: state.places.filter((p) => p.tripId === tripId),
      suggestions: state.suggestions.filter((s) => s.tripId === tripId),
      suggestionVotes: state.suggestionVotes.filter((v) => v.tripId === tripId),
      items: state.items.filter((i) => i.tripId === tripId),
      participants: state.participants.filter((p) => p.tripId === tripId),
      paces: state.paces.filter((p) => p.tripId === tripId),
      expenses: state.expenses.filter((e) => e.tripId === tripId),
      expenseParticipants: state.expenseParticipants.filter((p) => p.tripId === tripId),
      settlements: state.settlements.filter((s) => s.tripId === tripId),
      reminders: (state.reminders ?? []).filter(
        (r) => r.tripId === tripId && (r.fromUser === uid || r.toUser === uid),
      ),
      proposals: state.proposals.filter((p) => p.tripId === tripId),
      proposalVotes: state.proposalVotes.filter((v) => v.tripId === tripId),
      bookings,
      bookingFiles: state.bookingFiles.filter((f) => f.tripId === tripId && bookingIds.has(f.bookingId)),
      recapPhotos: state.recapPhotos.filter((p) => p.tripId === tripId),
      recap: state.recaps.find((r) => r.tripId === tripId) ?? null,
      activity: state.activity
        .filter((a) => a.tripId === tripId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 60),
      legs: state.legs.filter((l) => l.tripId === tripId),
      weather: sampleWeatherSnapshots(trip, nowIso),
      invites: canManage(member.role)
        ? state.invites
            .filter((i) => i.tripId === tripId)
            .map((i) => {
              const { token: _token, ...rest } = i;
              void _token;
              return rest;
            })
        : [],
      myBudget,
      completions: (state.completions ?? []).filter((c) => c.tripId === tripId),
      widgetPrefs: (state.widgetPrefs ?? []).filter((p) => p.tripId === tripId && p.userId === uid),
      avatars: (state.memberAvatars ?? []).filter((a) => a.tripId === tripId),
      celebrations: (state.celebrations ?? []).filter((c) => c.tripId === tripId && c.userId === uid),
      isSample: true,
    };
    void emptyBundle;
    return structuredClone(bundle);
  },

  async createTrip(input: CreateTripInput) {
    const state = readState();
    const uid = requireUid(state);
    const name = cleanText(input.name, 80, "Trip name", true)!;
    const destinationName = cleanText(input.destinationName, 120, "Destination", true)!;
    if (!isValidISODate(input.startDate) || !isValidISODate(input.endDate)) throw new Error("Pick valid start and end dates.");
    if (input.endDate < input.startDate) throw new Error("The end date must be on or after the start date.");
    const span = eachDate(input.startDate, input.endDate, 60);
    if (span.length > 46) throw new Error("Trips can be at most 45 days long.");
    const threshold = Math.round(Number(input.approvalThreshold) * 100) / 100;
    if (!(threshold >= 0.5 && threshold <= 0.9)) throw new Error("The approval threshold must be between 50% and 90%.");
    if (!/^[A-Z]{3}$/.test(input.currency)) throw new Error("Pick a currency.");
    const { lat, lng } = validCoord(input.destinationLat, input.destinationLng);
    if (lat === null || lng === null) throw new Error("Pick a destination from the list or enter coordinates.");
    let timezone = input.timezone || "UTC";
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: timezone }).format();
    } catch {
      timezone = "UTC";
    }
    const nowIso = new Date().toISOString();
    const trip: Trip = {
      id: `trip-${uid4()}`,
      name,
      destinationName,
      destinationLat: lat,
      destinationLng: lng,
      timezone,
      startDate: input.startDate,
      endDate: input.endDate,
      currency: input.currency,
      approvalThreshold: threshold,
      status: "planning",
      cover: (COVER_KEYS as readonly string[]).includes(input.cover) ? input.cover : "persimmon",
      createdBy: uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.trips.push(trip);
    state.members.push({ tripId: trip.id, userId: uid, role: "owner", joinedAt: nowIso });
    state.paces.push(defaultPace(trip.id, uid));
    let code = generateJoinCode();
    let tries = 0;
    while (state.joinCodes.some((c) => c.code === code) && tries < 32) {
      code = generateJoinCode();
      tries += 1;
    }
    state.joinCodes.push({ tripId: trip.id, code, enabled: true, updatedAt: nowIso });
    span.forEach((date, index) => {
      state.days.push({
        id: `day-${uid4()}`,
        tripId: trip.id,
        date,
        startTime: "09:00",
        delayMinutes: 0,
        title: null,
        notes: null,
      });
      void index;
    });
    logActivity(state, trip.id, uid, "created", "trip", trip.id, `${firstName(state, uid)} created ${name}`);
    commit(state);
    return trip;
  },

  async updateTrip(tripId: ID, patch: TripPatch) {
    const state = readState();
    const uid = requireUid(state);
    requireManager(state, tripId, uid);
    const trip = tripOf(state, tripId);
    if (patch.name !== undefined) trip.name = cleanText(patch.name, 80, "Trip name", true)!;
    if (patch.destinationName !== undefined) trip.destinationName = cleanText(patch.destinationName, 120, "Destination", true)!;
    if (patch.destinationLat !== undefined || patch.destinationLng !== undefined) {
      const { lat, lng } = validCoord(patch.destinationLat ?? trip.destinationLat, patch.destinationLng ?? trip.destinationLng);
      if (lat !== null && lng !== null) {
        trip.destinationLat = lat;
        trip.destinationLng = lng;
      }
    }
    if (patch.timezone !== undefined) {
      try {
        new Intl.DateTimeFormat("en-GB", { timeZone: patch.timezone }).format();
        trip.timezone = patch.timezone;
      } catch {
        throw new Error("Invalid timezone.");
      }
    }
    if (patch.currency !== undefined) {
      if (!/^[A-Z]{3}$/.test(patch.currency)) throw new Error("Pick a currency.");
      trip.currency = patch.currency;
    }
    if (patch.approvalThreshold !== undefined) {
      const t = Math.round(Number(patch.approvalThreshold) * 100) / 100;
      if (!(t >= 0.5 && t <= 0.9)) throw new Error("The approval threshold must be between 50% and 90%.");
      trip.approvalThreshold = t;
    }
    if (patch.status !== undefined) {
      if (!["planning", "active", "recap", "archived"].includes(patch.status)) throw new Error("Unknown trip status.");
      trip.status = patch.status;
    }
    if (patch.cover !== undefined) {
      if (!(COVER_KEYS as readonly string[]).includes(patch.cover)) throw new Error("Pick a cover colour.");
      trip.cover = patch.cover;
    }
    trip.updatedAt = new Date().toISOString();
    commit(state);
  },

  async deleteTrip(tripId) {
    const state = readState();
    const uid = requireUid(state);
    requireOwner(state, tripId, uid);
    deleteTripRows(state, tripId);
    commit(state);
  },

  async setMemberRole(tripId, userId, role) {
    const state = readState();
    const uid = requireUid(state);
    requireOwner(state, tripId, uid);
    const target = requireMember(state, tripId, userId);
    if (!["owner", "planner", "member"].includes(role)) throw new Error("Unknown role.");
    if (target.role === "owner" && role !== "owner") {
      const owners = state.members.filter((m) => m.tripId === tripId && m.role === "owner");
      if (owners.length <= 1) throw new Error("A trip needs at least one owner. Make someone else owner first.");
    }
    target.role = role;
    logActivity(state, tripId, uid, "changed_role", "member", userId, `${firstName(state, uid)} made ${firstName(state, userId)} ${role === "owner" ? "an owner" : role === "planner" ? "a planner" : "a member"}`);
    commit(state);
  },

  async removeMember(tripId, userId) {
    const state = readState();
    const uid = requireUid(state);
    requireOwner(state, tripId, uid);
    const target = requireMember(state, tripId, userId);
    if (userId === uid) throw new Error("Use “Leave trip” to leave yourself.");
    if (target.role === "owner") throw new Error("Demote this owner before removing them.");
    state.members = state.members.filter((m) => !(m.tripId === tripId && m.userId === userId));
    state.paces = state.paces.filter((p) => !(p.tripId === tripId && p.userId === userId));
    logActivity(state, tripId, uid, "removed_member", "member", userId, `${firstName(state, uid)} removed ${firstName(state, userId)} from the trip`);
    commit(state);
  },

  async leaveTrip(tripId) {
    const state = readState();
    const uid = requireUid(state);
    const me = requireMember(state, tripId, uid);
    if (me.role === "owner") {
      const owners = state.members.filter((m) => m.tripId === tripId && m.role === "owner");
      if (owners.length <= 1) throw new Error("You're the last owner — make someone else owner before leaving.");
    }
    state.members = state.members.filter((m) => !(m.tripId === tripId && m.userId === uid));
    state.paces = state.paces.filter((p) => !(p.tripId === tripId && p.userId === uid));
    commit(state);
  },

  async getTripJoinCode(tripId): Promise<TripJoinCodeInfo> {
    const state = readState();
    const uid = requireUid(state);
    requireOwner(state, tripId, uid);
    tripOf(state, tripId);
    let row = state.joinCodes.find((c) => c.tripId === tripId);
    if (!row) {
      let code = generateJoinCode();
      let tries = 0;
      while (state.joinCodes.some((c) => c.code === code) && tries < 32) {
        code = generateJoinCode();
        tries += 1;
      }
      row = { tripId, code, enabled: true, updatedAt: new Date().toISOString() };
      state.joinCodes.push(row);
      commit(state);
    }
    return structuredClone(row);
  },

  async regenerateJoinCode(tripId): Promise<TripJoinCodeInfo> {
    const state = readState();
    const uid = requireUid(state);
    requireOwner(state, tripId, uid);
    tripOf(state, tripId);
    let code = generateJoinCode();
    let tries = 0;
    while (state.joinCodes.some((c) => c.code === code) && tries < 32) {
      code = generateJoinCode();
      tries += 1;
    }
    const nowIso = new Date().toISOString();
    let row = state.joinCodes.find((c) => c.tripId === tripId);
    if (!row) {
      row = { tripId, code, enabled: true, updatedAt: nowIso };
      state.joinCodes.push(row);
    } else {
      row.code = code;
      row.enabled = true;
      row.updatedAt = nowIso;
    }
    logActivity(state, tripId, uid, "rotated_code", "trip", tripId, `${firstName(state, uid)} regenerated the join code`);
    commit(state);
    return structuredClone(row);
  },

  async setJoinCodeEnabled(tripId, enabled): Promise<TripJoinCodeInfo> {
    const state = readState();
    const uid = requireUid(state);
    requireOwner(state, tripId, uid);
    tripOf(state, tripId);
    const nowIso = new Date().toISOString();
    let row = state.joinCodes.find((c) => c.tripId === tripId);
    if (!row) {
      row = { tripId, code: generateJoinCode(), enabled: Boolean(enabled), updatedAt: nowIso };
      state.joinCodes.push(row);
    } else {
      row.enabled = Boolean(enabled);
      row.updatedAt = nowIso;
    }
    commit(state);
    return structuredClone(row);
  },

  async requestJoinByCode(rawCode: string): Promise<JoinByCodeResult> {
    const state = readState();
    const uid = requireUid(state);
    const nowMs = Date.now();
    const cutoffMs = nowMs - 10 * 60_000;
    const nowIso = new Date(nowMs).toISOString();

    state.joinAttempts = state.joinAttempts.filter((a) => new Date(a.attemptedAt).getTime() >= nowMs - 86_400_000);
    const recentFailures = state.joinAttempts.filter(
      (a) => a.userId === uid && new Date(a.attemptedAt).getTime() >= cutoffMs,
    ).length;

    if (recentFailures >= 5) {
      throw new Error("Too many wrong attempts. Please wait 10 minutes before trying again.");
    }

    const code = normalizeJoinCode(rawCode);
    if (!isValidJoinCode(code)) {
      state.joinAttempts.push({ userId: uid, attemptedAt: nowIso });
      writeState(state);
      throw new Error("Invalid or disabled join code.");
    }

    const match = state.joinCodes.find((c) => c.code === code && c.enabled);
    const trip = match ? state.trips.find((t) => t.id === match.tripId) : undefined;
    if (!match || !trip) {
      state.joinAttempts.push({ userId: uid, attemptedAt: nowIso });
      writeState(state);
      throw new Error("Invalid or disabled join code.");
    }

    if (state.members.some((m) => m.tripId === trip.id && m.userId === uid)) {
      return {
        status: "already_member",
        tripId: trip.id,
        tripName: trip.name,
        destinationName: trip.destinationName,
      };
    }

    if (state.joinRequests.some((r) => r.tripId === trip.id && r.userId === uid && r.status === "pending")) {
      throw new Error("You already have a pending request for this trip. Wait for the admin to approve it.");
    }

    state.joinAttempts = state.joinAttempts.filter((a) => a.userId !== uid);
    const req = {
      id: `jr-${uid4()}`,
      tripId: trip.id,
      userId: uid,
      status: "pending" as const,
      reviewedBy: null,
      reviewedAt: null,
      createdAt: nowIso,
    };
    state.joinRequests.push(req);
    commit(state);
    return {
      status: "requested",
      requestId: req.id,
      tripId: trip.id,
      tripName: trip.name,
      destinationName: trip.destinationName,
    };
  },

  async listJoinRequests(tripId): Promise<JoinRequest[]> {
    const state = readState();
    const uid = requireUid(state);
    requireOwner(state, tripId, uid);
    const out: JoinRequest[] = state.joinRequests
      .filter((r) => r.tripId === tripId && r.status === "pending")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => {
        const p = state.profiles.find((x) => x.id === r.userId);
        return {
          ...r,
          user: {
            id: r.userId,
            displayName: p?.displayName ?? "Traveller",
            avatarUrl: p?.avatarUrl ?? null,
            accent: p?.accent ?? "persimmon",
            homeCity: p?.homeCity ?? null,
          },
        };
      });
    return structuredClone(out);
  },

  async reviewJoinRequest(requestId, decision) {
    const state = readState();
    const uid = requireUid(state);
    const req = state.joinRequests.find((r) => r.id === requestId);
    if (!req) throw new Error("Join request not found.");
    requireOwner(state, req.tripId, uid);
    if (req.status !== "pending") throw new Error("This join request has already been handled.");
    const nowIso = new Date().toISOString();
    req.reviewedBy = uid;
    req.reviewedAt = nowIso;
    if (decision === "approve") {
      req.status = "approved";
      if (!state.members.some((m) => m.tripId === req.tripId && m.userId === req.userId)) {
        state.members.push({ tripId: req.tripId, userId: req.userId, role: "member", joinedAt: nowIso });
      }
      if (!state.paces.some((p) => p.tripId === req.tripId && p.userId === req.userId)) {
        state.paces.push(defaultPace(req.tripId, req.userId));
      }
      logActivity(
        state,
        req.tripId,
        uid,
        "approved_join",
        "member",
        req.userId,
        `${firstName(state, uid)} approved ${firstName(state, req.userId)} to join the trip`,
      );
    } else {
      req.status = "declined";
    }
    commit(state);
    return { status: decision, tripId: req.tripId };
  },

  async getFriendsDirectory(): Promise<FriendsDirectory> {
    const state = readState();
    const uid = requireUid(state);

    const myTripIds = new Set(state.members.filter((m) => m.userId === uid).map((m) => m.tripId));
    const shareTrip = (otherId: ID) =>
      state.members.some((m) => m.userId === otherId && myTripIds.has(m.tripId));

    const friends: FriendSummary[] = state.friendships
      .filter((f) => f.status === "accepted" && (f.requesterId === uid || f.addresseeId === uid))
      .map((f) => {
        const otherId = f.requesterId === uid ? f.addresseeId : f.requesterId;
        const p = state.profiles.find((x) => x.id === otherId);
        const contact = state.contacts.find((c) => c.userId === otherId);
        const showPhone = Boolean(contact?.showPhone);
        const sharedTrips = state.trips
          .filter((t) => myTripIds.has(t.id) && state.members.some((m) => m.tripId === t.id && m.userId === otherId))
          .sort((a, b) => b.startDate.localeCompare(a.startDate))
          .map((t) => ({
            id: t.id,
            name: t.name,
            destinationName: t.destinationName,
            startDate: t.startDate,
            endDate: t.endDate,
          }));
        return {
          friendshipId: f.id,
          userId: otherId,
          displayName: p?.displayName ?? "Traveller",
          avatarUrl: p?.avatarUrl ?? null,
          accent: p?.accent ?? "persimmon",
          homeCity: p?.homeCity ?? null,
          bio: p?.bio ?? null,
          travelBadge: p?.travelBadge ?? null,
          foodPreference: p?.foodPreference ?? "any",
          travelInterests: p?.travelInterests ?? [],
          phoneNumber: showPhone ? contact?.phoneNumber ?? null : null,
          showPhone,
          sharedTrips,
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));

    const mapReqUser = (userId: ID): FriendRequestItem["user"] => {
      const p = state.profiles.find((x) => x.id === userId);
      return {
        id: userId,
        displayName: p?.displayName ?? "Traveller",
        avatarUrl: p?.avatarUrl ?? null,
        accent: p?.accent ?? "persimmon",
        homeCity: p?.homeCity ?? null,
        foodPreference: p?.foodPreference ?? "any",
        travelInterests: p?.travelInterests ?? [],
      };
    };

    const incomingRequests: FriendRequestItem[] = state.friendships
      .filter((f) => f.addresseeId === uid && f.status === "pending")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((f) => ({
        id: f.id,
        requesterId: f.requesterId,
        addresseeId: f.addresseeId,
        status: f.status,
        createdAt: f.createdAt,
        user: mapReqUser(f.requesterId),
      }));

    const outgoingRequests: FriendRequestItem[] = state.friendships
      .filter((f) => f.requesterId === uid && f.status === "pending")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((f) => ({
        id: f.id,
        requesterId: f.requesterId,
        addresseeId: f.addresseeId,
        status: f.status,
        createdAt: f.createdAt,
        user: mapReqUser(f.addresseeId),
      }));

    const incomingInvitations: TripInvitationItem[] = state.invitations
      .filter((i) => i.inviteeId === uid && i.status === "pending")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .flatMap((i) => {
        const trip = state.trips.find((t) => t.id === i.tripId);
        if (!trip) return [];
        const inviter = state.profiles.find((x) => x.id === i.inviterId);
        return [
          {
            id: i.id,
            tripId: i.tripId,
            tripName: trip.name,
            destinationName: trip.destinationName,
            startDate: trip.startDate,
            endDate: trip.endDate,
            inviterId: i.inviterId,
            inviterName: inviter?.displayName ?? "A friend",
            inviterAccent: inviter?.accent ?? "persimmon",
            status: i.status,
            createdAt: i.createdAt,
          },
        ];
      });

    const connected = new Set<ID>();
    for (const f of state.friendships) {
      if (f.status === "pending" || f.status === "accepted") {
        if (f.requesterId === uid) connected.add(f.addresseeId);
        if (f.addresseeId === uid) connected.add(f.requesterId);
      }
    }

    const tripMates: TripMateSuggestion[] = state.profiles
      .filter((p) => p.id !== uid && shareTrip(p.id) && !connected.has(p.id) && p.displayName !== "Deleted traveller")
      .map((p) => {
        const shared = state.trips
          .filter((t) => myTripIds.has(t.id) && state.members.some((m) => m.tripId === t.id && m.userId === p.id))
          .sort((a, b) => b.startDate.localeCompare(a.startDate));
        return {
          userId: p.id,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl ?? null,
          accent: p.accent,
          homeCity: p?.homeCity ?? null,
          sharedTripCount: shared.length,
          latestTripName: shared[0]?.name ?? "Shared trip",
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));

    return structuredClone({
      friends,
      incomingRequests,
      outgoingRequests,
      incomingInvitations,
      tripMates,
    });
  },

  async sendFriendRequest(targetUserId: ID): Promise<void> {
    const state = readState();
    const uid = requireUid(state);
    if (!targetUserId || targetUserId === uid) {
      throw new Error("You cannot send a friend request to yourself.");
    }
    const myTripIds = new Set(state.members.filter((m) => m.userId === uid).map((m) => m.tripId));
    const sharesTrip = state.members.some((m) => m.userId === targetUserId && myTripIds.has(m.tripId));
    if (!sharesTrip) {
      throw new Error("You can send friend requests only after joining the same trip.");
    }

    const nowIso = new Date().toISOString();
    const existing = state.friendships.find(
      (f) =>
        (f.requesterId === uid && f.addresseeId === targetUserId) ||
        (f.addresseeId === uid && f.requesterId === targetUserId),
    );
    if (existing) {
      if (existing.status === "accepted") throw new Error("You are already friends.");
      if (existing.status === "pending") throw new Error("A friend request is already pending between you two.");
      existing.requesterId = uid;
      existing.addresseeId = targetUserId;
      existing.status = "pending";
      existing.updatedAt = nowIso;
    } else {
      state.friendships.push({
        id: `fr-${uid4()}`,
        requesterId: uid,
        addresseeId: targetUserId,
        status: "pending",
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    commit(state);
  },

  async respondFriendRequest(friendshipId, action): Promise<void> {
    const state = readState();
    const uid = requireUid(state);
    const row = state.friendships.find((f) => f.id === friendshipId);
    if (!row) throw new Error("Friend request not found.");
    if (row.requesterId !== uid && row.addresseeId !== uid) {
      throw new Error("You do not have permission to update this friend request.");
    }
    const nowIso = new Date().toISOString();
    if (action === "accept") {
      if (row.addresseeId !== uid || row.status !== "pending") {
        throw new Error("Only the recipient can accept a pending friend request.");
      }
      row.status = "accepted";
      row.updatedAt = nowIso;
    } else if (action === "decline") {
      if (row.addresseeId !== uid || row.status !== "pending") {
        throw new Error("Only the recipient can decline a pending friend request.");
      }
      row.status = "declined";
      row.updatedAt = nowIso;
    } else if (action === "cancel") {
      if (row.requesterId !== uid || row.status !== "pending") {
        throw new Error("Only the sender can cancel a pending friend request.");
      }
      state.friendships = state.friendships.filter((f) => f.id !== friendshipId);
    } else {
      state.friendships = state.friendships.filter((f) => f.id !== friendshipId);
    }
    commit(state);
  },

  async inviteFriendToTrip(tripId, friendUserId): Promise<void> {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, tripId, uid);
    if (friendUserId === uid) throw new Error("You are already on this trip.");
    const isFriend = state.friendships.some(
      (f) =>
        f.status === "accepted" &&
        ((f.requesterId === uid && f.addresseeId === friendUserId) ||
          (f.addresseeId === uid && f.requesterId === friendUserId)),
    );
    if (!isFriend) throw new Error("You can send direct invitations only to saved friends.");
    if (state.members.some((m) => m.tripId === tripId && m.userId === friendUserId)) {
      throw new Error("This friend is already in the trip.");
    }
    if (state.invitations.some((i) => i.tripId === tripId && i.inviteeId === friendUserId && i.status === "pending")) {
      throw new Error("An invitation is already waiting for this friend.");
    }
    state.invitations.push({
      id: `tinv-${uid4()}`,
      tripId,
      inviterId: uid,
      inviteeId: friendUserId,
      status: "pending",
      createdAt: new Date().toISOString(),
      respondedAt: null,
    });
    commit(state);
  },

  async respondTripInvitation(invitationId, action) {
    const state = readState();
    const uid = requireUid(state);
    const inv = state.invitations.find((i) => i.id === invitationId);
    if (!inv) throw new Error("Invitation not found.");
    if (inv.inviteeId !== uid) throw new Error("Only the invited friend can respond to this invitation.");
    if (inv.status !== "pending") throw new Error("This invitation has already been answered.");
    const nowIso = new Date().toISOString();
    inv.respondedAt = nowIso;
    if (action === "accept") {
      inv.status = "accepted";
      if (!state.members.some((m) => m.tripId === inv.tripId && m.userId === uid)) {
        state.members.push({ tripId: inv.tripId, userId: uid, role: "member", joinedAt: nowIso });
      }
      if (!state.paces.some((p) => p.tripId === inv.tripId && p.userId === uid)) {
        state.paces.push(defaultPace(inv.tripId, uid));
      }
      logActivity(
        state,
        inv.tripId,
        uid,
        "joined_invite",
        "member",
        uid,
        `${firstName(state, uid)} joined from an invitation`,
      );
    } else {
      inv.status = "declined";
    }
    commit(state);
    return { status: action, tripId: inv.tripId };
  },

  async createInvite(tripId, opts) {
    const state = readState();
    const uid = requireUid(state);
    requireManager(state, tripId, uid);
    const role = opts.role === "planner" ? "planner" : "member";
    const hours = Math.max(1, Math.min(720, Math.round(opts.expiresInHours ?? 72)));
    const maxUses = Math.max(1, Math.min(100, Math.round(opts.maxUses ?? 10)));
    const now = new Date();
    const invite: SampleInvite = {
      id: `inv-${uid4()}`,
      tripId,
      role,
      createdBy: uid,
      expiresAt: new Date(now.getTime() + hours * 3_600_000).toISOString(),
      maxUses,
      useCount: 0,
      revokedAt: null,
      createdAt: now.toISOString(),
      token: randomToken(),
    };
    state.invites.push(invite);
    logActivity(state, tripId, uid, "created_invite", "invite", invite.id, `${firstName(state, uid)} created an invite link`);
    commit(state);
    return structuredClone(invite);
  },

  async revokeInvite(tripId, inviteId) {
    const state = readState();
    const uid = requireUid(state);
    requireManager(state, tripId, uid);
    const invite = state.invites.find((i) => i.id === inviteId && i.tripId === tripId);
    if (!invite) throw new Error("Invite not found.");
    invite.revokedAt = new Date().toISOString();
    commit(state);
  },

  async getInvitePreview(token: string): Promise<InvitePreview | null> {
    const state = readState();
    const invite = state.invites.find((i) => i.token === token);
    if (!invite) return null;
    const now = new Date().toISOString();
    if (invite.revokedAt || invite.expiresAt <= now || invite.useCount >= invite.maxUses) return null;
    const trip = state.trips.find((t) => t.id === invite.tripId);
    if (!trip) return null;
    const uid = getUid();
    return {
      tripName: trip.name,
      destinationName: trip.destinationName,
      startDate: trip.startDate,
      endDate: trip.endDate,
      inviterName: firstName(state, invite.createdBy),
      memberCount: state.members.filter((m) => m.tripId === trip.id).length,
      alreadyMember: !!uid && state.members.some((m) => m.tripId === trip.id && m.userId === uid),
    };
  },

  async acceptInvite(token: string) {
    const state = readState();
    const uid = requireUid(state);
    const invite = state.invites.find((i) => i.token === token);
    if (!invite) throw new Error("This invite link isn't valid.");
    const now = new Date().toISOString();
    if (invite.revokedAt) throw new Error("This invite link was revoked.");
    if (invite.expiresAt <= now) throw new Error("This invite link has expired. Ask for a new one.");
    if (invite.useCount >= invite.maxUses) throw new Error("This invite link has reached its maximum number of uses.");
    const existing = state.members.find((m) => m.tripId === invite.tripId && m.userId === uid);
    if (existing) return { tripId: invite.tripId };
    state.members.push({ tripId: invite.tripId, userId: uid, role: invite.role, joinedAt: now });
    state.paces.push(defaultPace(invite.tripId, uid));
    invite.useCount += 1;
    logActivity(state, invite.tripId, uid, "joined", "member", uid, `${firstName(state, uid)} joined the trip`);
    commit(state);
    return { tripId: invite.tripId };
  },

  /* Plan */
  async updatePace(tripId, patch) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, tripId, uid);
    let pace = state.paces.find((p) => p.tripId === tripId && p.userId === uid);
    if (!pace) {
      pace = defaultPace(tripId, uid);
      state.paces.push(pace);
    }
    if (patch.maxWalkingMinutes !== undefined) {
      const v = Math.round(patch.maxWalkingMinutes);
      if (v < 30 || v > 360) throw new Error("Daily walking limit must be between 30 and 360 minutes.");
      pace.maxWalkingMinutes = v;
    }
    if (patch.earliestStart !== undefined) {
      if (!isValidTime(patch.earliestStart)) throw new Error("Enter a valid earliest start time.");
      pace.earliestStart = patch.earliestStart;
    }
    if (patch.latestEnd !== undefined) {
      if (!isValidTime(patch.latestEnd)) throw new Error("Enter a valid latest end time.");
      pace.latestEnd = patch.latestEnd;
    }
    if (patch.energyProfile !== undefined) {
      if (!["low", "moderate", "high"].includes(patch.energyProfile)) throw new Error("Unknown energy profile.");
      pace.energyProfile = patch.energyProfile as EnergyProfile;
    }
    if (patch.needsRestBreaks !== undefined) pace.needsRestBreaks = !!patch.needsRestBreaks;
    if (patch.notes !== undefined) pace.notes = cleanText(patch.notes, 240, "Notes");
    commit(state);
  },

  async addSuggestion(input: SuggestionInput) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, input.tripId, uid);
    const name = cleanText(input.name, 80, "Place name", true)!;
    const pitch = cleanText(input.pitch, 280, "Pitch");
    if (!(Object.keys({ sight: 1, food: 1, stay: 1, transport: 1, activity: 1, nightlife: 1, nature: 1, other: 1 }) as string[]).includes(input.category)) {
      throw new Error("Pick a category.");
    }
    if (input.preferredDayId) {
      if (!state.days.some((d) => d.id === input.preferredDayId && d.tripId === input.tripId)) throw new Error("Pick a day from this trip.");
    }
    const { lat, lng } = validCoord(input.lat, input.lng);
    if (!Number.isFinite(input.lat ?? 0) || !Number.isFinite(input.lng ?? 0)) throw new Error("Coordinates must be numbers.");
    let duration: number | null = null;
    if (input.estimatedDurationMinutes !== undefined && input.estimatedDurationMinutes !== null) {
      const d = Math.round(input.estimatedDurationMinutes);
      if (d < 15 || d > 1440) throw new Error("Estimated duration must be between 15 and 1440 minutes.");
      duration = d;
    }
    const nowIso = new Date().toISOString();
    const placeId = `place-${uid4()}`;
    state.places.push({
      id: placeId,
      tripId: input.tripId,
      name,
      category: input.category,
      address: cleanText(input.address, 160, "Address"),
      lat,
      lng,
      externalUrl: cleanText(input.externalUrl, 500, "Link"),
      notes: null,
      indoor: !!input.indoor,
      estimatedCostMinor: optionalCost(input.estimatedCostMinor),
      estimatedDurationMinutes: duration,
      createdBy: uid,
      createdAt: nowIso,
    });
    state.suggestions.push({
      id: `sug-${uid4()}`,
      tripId: input.tripId,
      placeId,
      preferredDayId: input.preferredDayId ?? null,
      proposedBy: uid,
      pitch,
      status: "open",
      outcome: null,
      scheduledItemId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    logActivity(state, input.tripId, uid, "suggested", "suggestion", placeId, `${firstName(state, uid)} suggested ${name}`);
    commit(state);
  },

  async voteSuggestion(suggestionId, value) {
    const state = readState();
    const uid = requireUid(state);
    const suggestion = state.suggestions.find((s) => s.id === suggestionId);
    if (!suggestion) throw new Error("That idea no longer exists.");
    requireMember(state, suggestion.tripId, uid);
    if (suggestion.status !== "open") throw new Error("Voting is closed for this idea.");
    if (value !== 1 && value !== -1 && value !== 0) throw new Error("Invalid vote.");
    state.suggestionVotes = state.suggestionVotes.filter((v) => !(v.suggestionId === suggestionId && v.userId === uid));
    if (value !== 0) {
      const vote: SuggestionVote = { suggestionId, tripId: suggestion.tripId, userId: uid, value, createdAt: new Date().toISOString() };
      state.suggestionVotes.push(vote);
    }
    commit(state);
  },

  async setSuggestionStatus(suggestionId, status, outcome) {
    const state = readState();
    const uid = requireUid(state);
    const suggestion = state.suggestions.find((s) => s.id === suggestionId);
    if (!suggestion) throw new Error("That idea no longer exists.");
    const member = requireMember(state, suggestion.tripId, uid);
    if (suggestion.status !== "open") throw new Error("This idea has already been decided.");
    if (status === "withdrawn") {
      if (suggestion.proposedBy !== uid && !canManage(member.role)) throw new Error("Only the person who shared it (or a planner) can withdraw an idea.");
      suggestion.status = "withdrawn";
      suggestion.outcome = cleanText(outcome, 120, "Outcome") ?? "Withdrawn by the proposer";
    } else if (status === "declined") {
      if (!canManage(member.role)) throw new Error("Only the trip owner or a planner can decline an idea.");
      suggestion.status = "declined";
      suggestion.outcome = cleanText(outcome, 120, "Reason") ?? "Not this time";
    } else {
      throw new Error("Unsupported status.");
    }
    suggestion.updatedAt = new Date().toISOString();
    logActivity(state, suggestion.tripId, uid, status, "suggestion", suggestion.id, `${firstName(state, uid)} ${status} an idea`);
    commit(state);
  },

  async scheduleSuggestion({ suggestionId, dayId, durationMinutes, fixedStartTime, isFixed }) {
    const state = readState();
    const uid = requireUid(state);
    const suggestion = state.suggestions.find((s) => s.id === suggestionId);
    if (!suggestion) throw new Error("That idea no longer exists.");
    const member = requireManager(state, suggestion.tripId, uid);
    if (suggestion.status !== "open") throw new Error("This idea has already been decided.");
    const day = state.days.find((d) => d.id === dayId && d.tripId === suggestion.tripId);
    if (!day) throw new Error("Pick a day from this trip.");
    const place = state.places.find((p) => p.id === suggestion.placeId && p.tripId === suggestion.tripId);
    if (!place) throw new Error("The place for this idea is missing.");
    if (fixedStartTime && !isValidTime(fixedStartTime)) throw new Error("Enter a valid fixed start time.");
    const dur = Math.max(15, Math.min(1440, Math.round(durationMinutes ?? place.estimatedDurationMinutes ?? 60)));
    const nowIso = new Date().toISOString();
    const item: ItineraryItem = {
      id: `it-${uid4()}`,
      tripId: suggestion.tripId,
      dayId,
      placeId: place.id,
      title: place.name,
      kind: kindFromCategory(place.category),
      position: nextPosition(state.items, dayId),
      durationMinutes: dur,
      fixedStartTime: fixedStartTime || null,
      isFixed: !!isFixed,
      indoor: place.indoor,
      notes: place.notes,
      costEstimateMinor: place.estimatedCostMinor,
      status: "confirmed",
      source: "suggestion",
      sourceSuggestionId: suggestion.id,
      sourceUserId: suggestion.proposedBy,
      createdBy: uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.items.push(item);
    addParticipantsForItem(state, suggestion.tripId, item.id);
    suggestion.status = "scheduled";
    suggestion.scheduledItemId = item.id;
    suggestion.outcome = `Scheduled ${formatDayDate(day.date)} · Day ${dayNumber(state, suggestion.tripId, dayId)}`;
    suggestion.updatedAt = nowIso;
    logActivity(state, suggestion.tripId, uid, "scheduled", "suggestion", suggestion.id, `${firstName(state, uid)} scheduled ${place.name} on Day ${dayNumber(state, suggestion.tripId, dayId)}`);
    void member;
    commit(state);
  },

  async createItem(input: ItemInput) {
    const state = readState();
    const uid = requireUid(state);
    requireManager(state, input.tripId, uid);
    const day = state.days.find((d) => d.id === input.dayId && d.tripId === input.tripId);
    if (!day) throw new Error("Pick a day from this trip.");
    const title = cleanText(input.title, 120, "Title", true)!;
    const dur = Math.round(input.durationMinutes);
    if (!(dur >= 0 && dur <= 1440)) throw new Error("Duration must be between 0 and 1440 minutes.");
    if (input.fixedStartTime && !isValidTime(input.fixedStartTime)) throw new Error("Enter a valid fixed start time.");
    if (!["activity", "food", "transport", "stay", "note"].includes(input.kind)) throw new Error("Pick a type.");
    const nowIso = new Date().toISOString();
    let placeId: ID | null = input.placeId ?? null;
    if (placeId) {
      if (!state.places.some((p) => p.id === placeId && p.tripId === input.tripId)) throw new Error("That place isn't in this trip.");
    } else if (input.newPlace) {
      const pn = cleanText(input.newPlace.name, 80, "Place name", true)!;
      const { lat, lng } = validCoord(input.newPlace.lat, input.newPlace.lng);
      placeId = `place-${uid4()}`;
      state.places.push({
        id: placeId,
        tripId: input.tripId,
        name: pn,
        category: input.newPlace.category,
        address: cleanText(input.newPlace.address, 160, "Address"),
        lat,
        lng,
        externalUrl: null,
        notes: null,
        indoor: input.newPlace.indoor ?? !!input.indoor,
        estimatedCostMinor: optionalCost(input.costEstimateMinor),
        estimatedDurationMinutes: dur,
        createdBy: uid,
        createdAt: nowIso,
      });
    }
    const item: ItineraryItem = {
      id: `it-${uid4()}`,
      tripId: input.tripId,
      dayId: day.id,
      placeId,
      title,
      kind: input.kind,
      position: nextPosition(state.items, day.id),
      durationMinutes: dur,
      fixedStartTime: input.fixedStartTime || null,
      isFixed: !!input.isFixed,
      indoor: !!input.indoor,
      notes: cleanText(input.notes, 400, "Notes"),
      costEstimateMinor: optionalCost(input.costEstimateMinor),
      status: "confirmed",
      source: "manual",
      sourceSuggestionId: null,
      sourceUserId: uid,
      createdBy: uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.items.push(item);
    addParticipantsForItem(state, input.tripId, item.id);
    logActivity(state, input.tripId, uid, "added", "item", item.id, `${firstName(state, uid)} added ${title} to Day ${dayNumber(state, input.tripId, day.id)}`);
    commit(state);
  },

  async updateItem(itemId, patch: ItemPatch) {
    const state = readState();
    const uid = requireUid(state);
    const item = state.items.find((i) => i.id === itemId);
    if (!item) throw new Error("That stop no longer exists.");
    requireManager(state, item.tripId, uid);
    if (patch.title !== undefined) item.title = cleanText(patch.title, 120, "Title", true)!;
    if (patch.kind !== undefined) {
      if (!["activity", "food", "transport", "stay", "note"].includes(patch.kind)) throw new Error("Pick a type.");
      item.kind = patch.kind;
    }
    if (patch.durationMinutes !== undefined) {
      const d = Math.round(patch.durationMinutes);
      if (!(d >= 0 && d <= 1440)) throw new Error("Duration must be between 0 and 1440 minutes.");
      item.durationMinutes = d;
    }
    if (patch.fixedStartTime !== undefined) {
      if (patch.fixedStartTime && !isValidTime(patch.fixedStartTime)) throw new Error("Enter a valid fixed start time.");
      item.fixedStartTime = patch.fixedStartTime || null;
    }
    if (patch.isFixed !== undefined) item.isFixed = !!patch.isFixed;
    if (patch.indoor !== undefined) item.indoor = !!patch.indoor;
    if (patch.notes !== undefined) item.notes = cleanText(patch.notes, 400, "Notes");
    if (patch.costEstimateMinor !== undefined) item.costEstimateMinor = optionalCost(patch.costEstimateMinor);
    if (patch.placeId !== undefined) {
      if (patch.placeId && !state.places.some((p) => p.id === patch.placeId && p.tripId === item.tripId)) throw new Error("That place isn't in this trip.");
      item.placeId = patch.placeId ?? null;
    }
    if (patch.dayId !== undefined) {
      const day = state.days.find((d) => d.id === patch.dayId && d.tripId === item.tripId);
      if (!day) throw new Error("Pick a day from this trip.");
      if (day.id !== item.dayId) {
        item.dayId = day.id;
        item.position = patch.position ?? nextPosition(state.items, day.id);
      } else if (patch.position !== undefined) {
        item.position = patch.position;
      }
    } else if (patch.position !== undefined) {
      item.position = patch.position;
    }
    item.updatedAt = new Date().toISOString();
    commit(state);
  },

  async cancelItem(itemId, cancelled) {
    const state = readState();
    const uid = requireUid(state);
    const item = state.items.find((i) => i.id === itemId);
    if (!item) throw new Error("That stop no longer exists.");
    requireManager(state, item.tripId, uid);
    item.status = cancelled ? "cancelled" : "confirmed";
    item.updatedAt = new Date().toISOString();
    logActivity(state, item.tripId, uid, cancelled ? "cancelled" : "restored", "item", item.id, `${firstName(state, uid)} ${cancelled ? "cancelled" : "restored"} ${item.title}`);
    commit(state);
  },

  async deleteItem(itemId) {
    const state = readState();
    const uid = requireUid(state);
    const item = state.items.find((i) => i.id === itemId);
    if (!item) throw new Error("That stop no longer exists.");
    requireManager(state, item.tripId, uid);
    if (item.source !== "manual") throw new Error("Stops that came from an idea or Plan B can only be cancelled, so the history stays honest.");
    if (state.expenses.some((e) => e.itineraryItemId === itemId)) throw new Error("This stop has expenses linked to it — cancel it instead.");
    state.items = state.items.filter((i) => i.id !== itemId);
    state.participants = state.participants.filter((p) => p.itemId !== itemId);
    state.legs = state.legs.filter((l) => l.fromItemId !== itemId && l.toItemId !== itemId);
    state.proposals = state.proposals.filter((p) => !p.ops.some((o) => o.op !== "insert" && o.op !== "delay_day" && o.itemId === itemId && p.status === "open"));
    logActivity(state, item.tripId, uid, "deleted", "item", item.id, `${firstName(state, uid)} deleted ${item.title}`);
    commit(state);
  },

  async reorderDay(dayId, orderedIds) {
    const state = readState();
    const uid = requireUid(state);
    const day = state.days.find((d) => d.id === dayId);
    if (!day) throw new Error("That day no longer exists.");
    requireManager(state, day.tripId, uid);
    const dayItems = state.items.filter((i) => i.dayId === dayId);
    const ids = new Set(dayItems.map((i) => i.id));
    if (new Set(orderedIds).size !== orderedIds.length || orderedIds.some((id) => !ids.has(id))) {
      throw new Error("The new order doesn't match this day's stops.");
    }
    const nowIso = new Date().toISOString();
    orderedIds.forEach((id, index) => {
      const it = state.items.find((i) => i.id === id)!;
      it.position = index;
      it.updatedAt = nowIso;
    });
    const rest = dayItems.filter((i) => !orderedIds.includes(i.id)).sort((a, b) => a.position - b.position);
    rest.forEach((it, index) => {
      it.position = orderedIds.length + index;
    });
    commit(state);
  },

  async setParticipation(itemId, status) {
    const state = readState();
    const uid = requireUid(state);
    const item = state.items.find((i) => i.id === itemId);
    if (!item) throw new Error("That stop no longer exists.");
    requireMember(state, item.tripId, uid);
    if (status !== "in" && status !== "out") throw new Error("Invalid status.");
    const existing = state.participants.find((p) => p.itemId === itemId && p.userId === uid);
    if (existing) existing.status = status;
    else state.participants.push({ itemId, tripId: item.tripId, userId: uid, status });
    commit(state);
  },

  async updateDay(dayId, patch) {
    const state = readState();
    const uid = requireUid(state);
    const day = state.days.find((d) => d.id === dayId);
    if (!day) throw new Error("That day no longer exists.");
    requireManager(state, day.tripId, uid);
    if (patch.startTime !== undefined) {
      if (!isValidTime(patch.startTime)) throw new Error("Enter a valid start time.");
      day.startTime = patch.startTime;
    }
    if (patch.delayMinutes !== undefined) {
      const d = Math.round(patch.delayMinutes);
      if (d < 0 || d > 480) throw new Error("A day can be delayed by 0 to 480 minutes.");
      day.delayMinutes = d;
    }
    if (patch.title !== undefined) day.title = cleanText(patch.title, 80, "Day title");
    if (patch.notes !== undefined) day.notes = cleanText(patch.notes, 300, "Day notes");
    void parseTime;
    commit(state);
  },

  /* Completion, celebrations & fun widgets */
  async setItemCompleted(itemId, completed) {
    const state = readState();
    const uid = requireUid(state);
    const item = state.items.find((i) => i.id === itemId);
    if (!item) throw new Error("That stop no longer exists.");
    requireMember(state, item.tripId, uid);
    state.completions ??= [];
    const nowIso = new Date().toISOString();
    if (completed) {
      const existing = state.completions.find((c) => c.itemId === itemId);
      if (existing) {
        existing.completedBy = uid;
        existing.completedAt = nowIso;
      } else {
        state.completions.push({ itemId, tripId: item.tripId, completedBy: uid, completedAt: nowIso });
      }
    } else {
      state.completions = state.completions.filter((c) => c.itemId !== itemId);
    }
    commit(state);
  },

  async completeTrip(tripId) {
    const state = readState();
    const uid = requireUid(state);
    requireManager(state, tripId, uid);
    const trip = tripOf(state, tripId);
    if (trip.status === "recap") return;
    trip.status = "recap";
    trip.updatedAt = new Date().toISOString();
    logActivity(state, tripId, uid, "completed_trip", "trip", tripId, `${firstName(state, uid)} marked the trip complete`);
    commit(state);
  },

  async setWidgetHidden(tripId, widget, hidden) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, tripId, uid);
    if (!(WIDGET_KEYS as readonly string[]).includes(widget)) throw new Error("Unknown widget.");
    state.widgetPrefs ??= [];
    const nowIso = new Date().toISOString();
    const existing = state.widgetPrefs.find(
      (p) => p.tripId === tripId && p.userId === uid && p.widget === widget,
    );
    if (existing) {
      existing.hidden = Boolean(hidden);
      existing.updatedAt = nowIso;
    } else {
      state.widgetPrefs.push({ tripId, userId: uid, widget, hidden: Boolean(hidden), updatedAt: nowIso });
    }
    commit(state);
  },

  async saveMemberAvatar(tripId, avatar) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, tripId, uid);
    if (!(CARTOON_LOOKS as readonly string[]).includes(avatar.look)) {
      throw new Error("Pick a traveller character.");
    }
    if (!(ACCENT_KEYS as readonly string[]).includes(avatar.color)) {
      throw new Error("Pick a colour for your character.");
    }
    state.memberAvatars ??= [];
    const nowIso = new Date().toISOString();
    const existing = state.memberAvatars.find((a) => a.tripId === tripId && a.userId === uid);
    if (existing) {
      existing.look = avatar.look;
      existing.color = avatar.color;
      existing.updatedAt = nowIso;
    } else {
      state.memberAvatars.push({ tripId, userId: uid, look: avatar.look, color: avatar.color, updatedAt: nowIso });
    }
    commit(state);
  },

  async recordCelebration(tripId, kind, refId) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, tripId, uid);
    if (kind !== "day" && kind !== "trip") throw new Error("Unknown celebration.");
    const clean = refId.trim().slice(0, 64);
    if (!clean) throw new Error("Missing celebration reference.");
    state.celebrations ??= [];
    const exists = state.celebrations.some(
      (c) => c.tripId === tripId && c.userId === uid && c.kind === kind && c.refId === clean,
    );
    if (!exists) {
      state.celebrations.push({
        tripId,
        userId: uid,
        kind,
        refId: clean,
        celebratedAt: new Date().toISOString(),
      });
    }
    commit(state);
  },

  /* Money */
  async saveExpense(input: ExpenseInput) {
    const state = readState();
    const uid = requireUid(state);
    const member = requireMember(state, input.tripId, uid);
    const manager = canManage(member.role);
    const title = cleanText(input.title, 100, "Title", true)!;
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error("Enter an amount greater than zero.");
    if (!["food", "transport", "stay", "activity", "shopping", "other"].includes(input.category)) throw new Error("Pick a category.");
    if (!["equal", "exact", "shares"].includes(input.splitMode)) throw new Error("Pick how to split it.");
    if (!isValidISODate(input.spentOn)) throw new Error("Pick the date you spent it.");
    const members = state.members.filter((m) => m.tripId === input.tripId);
    const memberIds = new Set(members.map((m) => m.userId));
    if (!memberIds.has(input.paidBy)) throw new Error("The payer must be a member of this trip.");
    if (!sharesAreValid(input.amountMinor, input.shares)) throw new Error("The shares must add up exactly to the total.");
    if (new Set(input.shares.map((s) => s.userId)).size !== input.shares.length) throw new Error("Each person can only appear once in a split.");
    if (input.shares.some((s) => !memberIds.has(s.userId))) throw new Error("Everyone in the split must be a member of this trip.");
    if (input.itineraryItemId) {
      if (!state.items.some((i) => i.id === input.itineraryItemId && i.tripId === input.tripId)) throw new Error("That stop isn't part of this trip.");
    }
    const nowIso = new Date().toISOString();
    if (input.id) {
      const existing = state.expenses.find((e) => e.id === input.id && e.tripId === input.tripId);
      if (!existing) throw new Error("That expense no longer exists.");
      if (!canEditExpense(existing, uid, member.role)) throw new Error("Only the person who added this expense can edit it.");
      if (input.paidBy !== uid && !manager) throw new Error("Only a planner can record a payment on someone else's behalf.");
      existing.title = title;
      existing.amountMinor = input.amountMinor;
      existing.paidBy = input.paidBy;
      existing.category = input.category as ExpenseCategory;
      existing.itineraryItemId = input.itineraryItemId ?? null;
      existing.splitMode = input.splitMode;
      existing.spentOn = input.spentOn;
      existing.notes = cleanText(input.notes, 240, "Notes");
      existing.updatedAt = nowIso;
      state.expenseParticipants = state.expenseParticipants.filter((p) => p.expenseId !== existing.id);
      for (const s of input.shares) {
        state.expenseParticipants.push({ expenseId: existing.id, tripId: input.tripId, userId: s.userId, shareMinor: s.shareMinor, weight: s.weight });
      }
      logActivity(state, input.tripId, uid, "updated_expense", "expense", existing.id, `${firstName(state, uid)} updated “${title}”`);
    } else {
      if (input.paidBy !== uid && !manager) throw new Error("Only a planner can record a payment on someone else's behalf.");
      const expense: Expense = {
        id: `exp-${uid4()}`,
        tripId: input.tripId,
        title,
        amountMinor: input.amountMinor,
        paidBy: input.paidBy,
        category: input.category,
        itineraryItemId: input.itineraryItemId ?? null,
        splitMode: input.splitMode,
        spentOn: input.spentOn,
        notes: cleanText(input.notes, 240, "Notes"),
        createdBy: uid,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.expenses.push(expense);
      for (const s of input.shares) {
        state.expenseParticipants.push({ expenseId: expense.id, tripId: input.tripId, userId: s.userId, shareMinor: s.shareMinor, weight: s.weight });
      }
      logActivity(state, input.tripId, uid, "added_expense", "expense", expense.id, `${firstName(state, uid)} added “${title}”`);
    }
    commit(state);
  },

  async deleteExpense(expenseId) {
    const state = readState();
    const uid = requireUid(state);
    const expense = state.expenses.find((e) => e.id === expenseId);
    if (!expense) return;
    const member = requireMember(state, expense.tripId, uid);
    if (!canEditExpense(expense, uid, member.role)) throw new Error("Only the person who added this expense can delete it.");
    state.expenses = state.expenses.filter((e) => e.id !== expenseId);
    state.expenseParticipants = state.expenseParticipants.filter((p) => p.expenseId !== expenseId);
    logActivity(state, expense.tripId, uid, "deleted_expense", "expense", expenseId, `${firstName(state, uid)} deleted “${expense.title}”`);
    commit(state);
  },

  async recordSettlement(input: SettlementInput) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, input.tripId, uid);
    const members = state.members.filter((m) => m.tripId === input.tripId);
    if (!members.some((m) => m.userId === input.fromUser) || !members.some((m) => m.userId === input.toUser)) {
      throw new Error("Both people must be members of this trip.");
    }
    if (input.fromUser === input.toUser) throw new Error("Pick two different people.");
    if (input.fromUser !== uid) throw new Error("Only the payer can mark “I've paid”.");
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new Error("Enter an amount greater than zero.");
    }
    const method = (input.method || "upi").trim().toLowerCase().slice(0, 30);
    const upiRef = (input.upiRef ?? "").trim();
    if (upiRef && !isValidUpiRef(upiRef)) {
      throw new Error("UPI reference number should be 4–36 letters or digits.");
    }
    state.settlements.push({
      id: `set-${uid4()}`,
      tripId: input.tripId,
      fromUser: input.fromUser,
      toUser: input.toUser,
      amountMinor: input.amountMinor,
      method,
      note: cleanText(input.note, 120, "Note"),
      upiRef: upiRef || null,
      status: "pending",
      confirmedBy: null,
      confirmedAt: null,
      rejectionReason: null,
      createdBy: uid,
      settledAt: new Date().toISOString(),
    });
    logActivity(
      state,
      input.tripId,
      uid,
      "marked_paid",
      "settlement",
      null,
      `${firstName(state, input.fromUser)} marked a ${method === "cash" ? "cash" : "UPI"} payment to ${firstName(state, input.toUser)} (waiting for confirmation)`,
    );
    commit(state);
  },

  async respondSettlement(settlementId, decision, reason) {
    const state = readState();
    const uid = requireUid(state);
    const s = state.settlements.find((x) => x.id === settlementId);
    if (!s) throw new Error("Settlement not found.");
    if (s.toUser !== uid) throw new Error("Only the receiver can confirm or reject this payment.");
    const currentStatus = s.status ?? "confirmed";
    if (currentStatus !== "pending") throw new Error("This payment has already been reviewed.");
    const nowIso = new Date().toISOString();
    s.confirmedBy = uid;
    s.confirmedAt = nowIso;
    if (decision === "confirm") {
      s.status = "confirmed";
      s.rejectionReason = null;
      logActivity(state, s.tripId, uid, "confirmed_settlement", "settlement", s.id, `${firstName(state, uid)} confirmed a payment from ${firstName(state, s.fromUser)}`);
    } else {
      s.status = "rejected";
      s.rejectionReason = cleanText(reason, 160, "Reason");
      logActivity(state, s.tripId, uid, "rejected_settlement", "settlement", s.id, `${firstName(state, uid)} rejected a payment from ${firstName(state, s.fromUser)}`);
    }
    commit(state);
  },

  async deleteSettlement(settlementId) {
    const state = readState();
    const uid = requireUid(state);
    const s = state.settlements.find((x) => x.id === settlementId);
    if (!s) return;
    const member = requireMember(state, s.tripId, uid);
    const currentStatus = s.status ?? "confirmed";
    if ((currentStatus === "pending" && s.createdBy === uid) || member.role === "owner") {
      state.settlements = state.settlements.filter((x) => x.id !== settlementId);
      commit(state);
      return;
    }
    throw new Error("Only the payer (while pending) or trip admin can remove this payment.");
  },

  async getMyUpiId(): Promise<UserUpiInfo | null> {
    const state = readState();
    const uid = getUid();
    if (!uid) return null;
    const row = (state.upiIds ?? []).find((u) => u.userId === uid);
    return row ? { upiId: row.upiId, updatedAt: row.updatedAt } : null;
  },

  async saveMyUpiId(rawUpiId: string): Promise<UserUpiInfo> {
    const state = readState();
    const uid = requireUid(state);
    const upiId = normalizeUpiId(rawUpiId);
    if (!isValidUpiId(upiId)) {
      throw new Error("Enter a valid UPI ID like name@okaxis or name@ybl. Never enter a PIN or bank number.");
    }
    if (!state.upiIds) state.upiIds = [];
    const nowIso = new Date().toISOString();
    const existing = state.upiIds.find((u) => u.userId === uid);
    if (existing) {
      existing.upiId = upiId;
      existing.updatedAt = nowIso;
    } else {
      state.upiIds.push({ userId: uid, upiId, updatedAt: nowIso });
    }
    commit(state);
    return { upiId, updatedAt: nowIso };
  },

  async deleteMyUpiId(): Promise<void> {
    const state = readState();
    const uid = requireUid(state);
    state.upiIds = (state.upiIds ?? []).filter((u) => u.userId !== uid);
    commit(state);
  },

  async getPayeeUpiForTrip(tripId: ID, payeeId: ID): Promise<PayeeUpiInfo | null> {
    const state = readState();
    const uid = requireUid(state);
    if (!memberOf(state, tripId, uid) || !memberOf(state, tripId, payeeId) || uid === payeeId) {
      return null;
    }
    const members = state.members.filter((m) => m.tripId === tripId).map((m) => m.userId);
    const balances = computeBalances(
      members,
      state.expenses.filter((e) => e.tripId === tripId),
      state.expenseParticipants.filter((ep) => ep.tripId === tripId),
      state.settlements.filter((s) => s.tripId === tripId),
    );
    const callerNet = balances.find((b) => b.userId === uid)?.netMinor ?? 0;
    const payeeNet = balances.find((b) => b.userId === payeeId)?.netMinor ?? 0;
    if (callerNet >= 0 || payeeNet <= 0) return null;

    const upiRow = (state.upiIds ?? []).find((u) => u.userId === payeeId);
    if (!upiRow) return null;
    const profile = state.profiles.find((p) => p.id === payeeId);
    return {
      payeeId,
      payeeName: profile?.displayName ?? "Traveller",
      upiId: upiRow.upiId,
    };
  },

  async sendSettlementReminder(tripId: ID, fromUserId: ID, amountMinor: number) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, tripId, uid);
    if (fromUserId === uid) throw new Error("You cannot remind yourself.");
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new Error("Amount must be greater than zero.");
    }
    const members = state.members.filter((m) => m.tripId === tripId).map((m) => m.userId);
    const balances = computeBalances(
      members,
      state.expenses.filter((e) => e.tripId === tripId),
      state.expenseParticipants.filter((ep) => ep.tripId === tripId),
      state.settlements.filter((s) => s.tripId === tripId),
    );
    const callerNet = balances.find((b) => b.userId === uid)?.netMinor ?? 0;
    const debtorNet = balances.find((b) => b.userId === fromUserId)?.netMinor ?? 0;
    if (callerNet <= 0 || debtorNet >= 0) {
      throw new Error("No payment is currently owed between you two.");
    }
    if (!state.reminders) state.reminders = [];
    const nowMs = Date.now();
    const cutoffMs = nowMs - 24 * 60 * 60_000;
    const last = state.reminders
      .filter((r) => r.tripId === tripId && r.fromUser === fromUserId && r.toUser === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (last && new Date(last.createdAt).getTime() > cutoffMs) {
      throw new Error("A reminder was already sent recently. You can send another after 24 hours.");
    }
    const createdAt = new Date(nowMs).toISOString();
    const nextAllowedAt = new Date(nowMs + 24 * 60 * 60_000).toISOString();
    state.reminders.push({
      id: `rem-${uid4()}`,
      tripId,
      fromUser: fromUserId,
      toUser: uid,
      amountMinor,
      createdAt,
    });
    commit(state);
    return { createdAt, nextAllowedAt };
  },

  async setMyBudget(tripId, budget) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, tripId, uid);
    const key = `${tripId}:${uid}`;
    const budgets = readBudgets();
    if (budget === null) {
      delete budgets[key];
    } else {
      if (!Number.isSafeInteger(budget.limitMinor) || budget.limitMinor <= 0) throw new Error("Enter a budget greater than zero.");
      if (budget.limitMinor > 999_999_999_99) throw new Error("That budget is unrealistically large.");
      const pct = Math.round(budget.alertThresholdPct);
      if (pct < 50 || pct > 100) throw new Error("The alert threshold must be between 50% and 100%.");
      budgets[key] = { tripId, userId: uid, limitMinor: budget.limitMinor, currency: state.trips.find((t) => t.id === tripId)?.currency ?? "INR", alertThresholdPct: pct, updatedAt: new Date().toISOString() };
    }
    writeBudgets(budgets);
    notify();
  },

  /* Plan B */
  async createProposal(input: ProposalInput) {
    const state = readState();
    const uid = requireUid(state);
    const member = requireMember(state, input.tripId, uid);
    const trip = tripOf(state, input.tripId);
    const day = state.days.find((d) => d.id === input.result.dayId && d.tripId === input.tripId);
    if (!day) throw new Error("That day no longer exists.");
    if (!Array.isArray(input.result.ops) || input.result.ops.length === 0) throw new Error("A proposal needs at least one change.");
    const now = new Date();
    const nowIso = now.toISOString();
    // supersede older open proposals for the same day
    for (const p of state.proposals) {
      if (p.tripId === input.tripId && p.dayId === day.id && p.status === "open") {
        p.status = "withdrawn";
        p.decidedAt = nowIso;
      }
    }
    const eligible = state.members.filter((m) => m.tripId === input.tripId).length;
    const hours = Math.max(1, Math.min(168, Math.round(input.expiresInHours ?? 24)));
    const proposal: PlanProposal = {
      id: `prop-${uid4()}`,
      tripId: input.tripId,
      dayId: day.id,
      kind: input.result.kind,
      trigger: { ...input.result.trigger, reportedBy: uid } as PlanProposal["trigger"],
      summary: input.result.summary,
      rationale: input.result.rationale,
      diff: input.result.diff,
      ops: input.result.ops,
      beforeSnapshot: input.result.beforeSnapshot,
      status: "open",
      threshold: trip.approvalThreshold,
      eligibleCount: eligible,
      requiredApprovals: requiredApprovals(trip.approvalThreshold, eligible),
      proposedBy: uid,
      createdAt: nowIso,
      expiresAt: new Date(now.getTime() + hours * 3_600_000).toISOString(),
      decidedAt: null,
      appliedAt: null,
      appliedBy: null,
    };
    state.proposals.push(proposal);
    logActivity(state, input.tripId, uid, "proposed", "proposal", proposal.id, `${firstName(state, uid)} proposed: ${proposal.summary}`);
    commit(state);
    void member;
    return structuredClone(proposal);
  },

  async voteProposal(proposalId, vote) {
    const state = readState();
    const uid = requireUid(state);
    const proposal = state.proposals.find((p) => p.id === proposalId);
    if (!proposal) throw new Error("That proposal no longer exists.");
    requireMember(state, proposal.tripId, uid);
    const nowIso = new Date().toISOString();
    if (proposal.status !== "open") throw new Error("This proposal has already been decided.");
    if (proposal.expiresAt <= nowIso) {
      proposal.status = "expired";
      proposal.decidedAt = nowIso;
      commit(state);
      throw new Error("This proposal has expired. Check Plan B again for fresh options.");
    }
    if (vote !== "approve" && vote !== "reject") throw new Error("Invalid vote.");
    state.proposalVotes = state.proposalVotes.filter((v) => !(v.proposalId === proposalId && v.userId === uid));
    const newVote: ProposalVote = { proposalId, tripId: proposal.tripId, userId: uid, vote, comment: null, createdAt: nowIso };
    state.proposalVotes.push(newVote);
    const eligibleIds = state.members.filter((m) => m.tripId === proposal.tripId).map((m) => m.userId);
    const tally = tallyVotes(eligibleIds.length, proposal.threshold, state.proposalVotes.filter((v) => v.proposalId === proposalId), eligibleIds);
    if (tally.status === "approved" || tally.status === "rejected") {
      proposal.status = tally.status;
      proposal.decidedAt = nowIso;
      logActivity(
        state,
        proposal.tripId,
        uid,
        tally.status,
        "proposal",
        proposal.id,
        `${proposal.summary} — ${tally.status} ${tally.approvals}–${tally.rejections} (${describeQuorum(tally.required, tally.eligible, proposal.threshold)})`,
      );
    } else {
      logActivity(state, proposal.tripId, uid, "voted", "proposal", proposal.id, `${firstName(state, uid)} ${vote === "approve" ? "approved" : "rejected"}: ${proposal.summary}`);
    }
    commit(state);
  },

  async withdrawProposal(proposalId) {
    const state = readState();
    const uid = requireUid(state);
    const proposal = state.proposals.find((p) => p.id === proposalId);
    if (!proposal) return;
    const member = requireMember(state, proposal.tripId, uid);
    if (proposal.proposedBy !== uid && !canManage(member.role)) throw new Error("Only the proposer or a planner can withdraw this proposal.");
    if (proposal.status !== "open") throw new Error("Only open proposals can be withdrawn.");
    proposal.status = "withdrawn";
    proposal.decidedAt = new Date().toISOString();
    logActivity(state, proposal.tripId, uid, "withdrew", "proposal", proposal.id, `${firstName(state, uid)} withdrew: ${proposal.summary}`);
    commit(state);
  },

  async applyProposal(proposalId) {
    const state = readState();
    const uid = requireUid(state);
    const proposal = state.proposals.find((p) => p.id === proposalId);
    if (!proposal) throw new Error("That proposal no longer exists.");
    requireMember(state, proposal.tripId, uid);
    if (proposal.status !== "approved") throw new Error("Only a proposal the group has approved can be applied.");
    if (proposal.appliedAt) throw new Error("This proposal has already been applied.");
    const draft = structuredClone(state);
    const nowIso = new Date().toISOString();
    applyOpsToDraft(draft, proposal, uid, nowIso);
    const target = draft.proposals.find((p) => p.id === proposalId)!;
    target.appliedAt = nowIso;
    target.appliedBy = uid;
    logActivity(draft, proposal.tripId, uid, "applied", "proposal", proposal.id, `Applied: ${proposal.summary}`);
    commit(draft);
  },

  async saveLegs(tripId, dayId, legs: LegInput[]) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, tripId, uid);
    const day = state.days.find((d) => d.id === dayId && d.tripId === tripId);
    if (!day) throw new Error("That day no longer exists.");
    const itemIds = new Set(state.items.filter((i) => i.tripId === tripId).map((i) => i.id));
    const nowIso = new Date().toISOString();
    for (const leg of legs) {
      if (!itemIds.has(leg.fromItemId) || !itemIds.has(leg.toItemId)) throw new Error("A leg points at a stop that isn't in this trip.");
      state.legs = state.legs.filter((l) => !(l.fromItemId === leg.fromItemId && l.toItemId === leg.toItemId));
      state.legs.push({
        id: `leg-${uid4()}`,
        tripId,
        dayId,
        fromItemId: leg.fromItemId,
        toItemId: leg.toItemId,
        mode: leg.mode,
        distanceM: Math.max(0, Math.round(leg.distanceM)),
        durationS: Math.max(0, Math.round(leg.durationS)),
        geometry: leg.geometry,
        source: leg.source,
        fetchedAt: nowIso,
      });
    }
    commit(state);
  },

  /* Vault */
  async saveBooking(input: BookingInput) {
    const state = readState();
    const uid = requireUid(state);
    const member = requireMember(state, input.tripId, uid);
    const title = cleanText(input.title, 120, "Title", true)!;
    if (!["flight", "train", "bus", "ferry", "stay", "car", "restaurant", "ticket", "other"].includes(input.kind)) throw new Error("Pick a booking type.");
    if (input.visibility !== "group" && input.visibility !== "private") throw new Error("Pick who can see this booking.");
    if (input.startsAt && input.endsAt && new Date(input.endsAt).getTime() < new Date(input.startsAt).getTime()) throw new Error("The end time must be after the start time.");
    const { lat, lng } = validCoord(input.lat, input.lng);
    const nowIso = new Date().toISOString();
    const fields = {
      kind: input.kind,
      title,
      provider: cleanText(input.provider, 120, "Provider"),
      confirmationCode: cleanText(input.confirmationCode, 60, "Confirmation code"),
      visibility: input.visibility,
      startsAt: input.startsAt || null,
      endsAt: input.endsAt || null,
      address: cleanText(input.address, 200, "Address"),
      lat,
      lng,
      notes: cleanText(input.notes, 600, "Notes"),
    };
    if (input.id) {
      const existing = state.bookings.find((b) => b.id === input.id && b.tripId === input.tripId);
      if (!existing) throw new Error("That booking no longer exists.");
      if (!canEditBooking(existing, uid, member.role)) throw new Error("Only the person who added this booking or a planner can edit it.");
      if (existing.visibility === "private" && existing.createdBy !== uid) throw new Error("Private bookings can only be changed by their owner.");
      Object.assign(existing, fields, { updatedAt: nowIso });
      logActivity(state, input.tripId, uid, "updated_booking", "booking", existing.id, `${firstName(state, uid)} updated booking “${title}”`);
      commit(state);
      return structuredClone(existing);
    }
    const booking: Booking = {
      id: `bk-${uid4()}`,
      tripId: input.tripId,
      ...fields,
      createdBy: uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.bookings.push(booking);
    logActivity(state, input.tripId, uid, "added_booking", "booking", booking.id, `${firstName(state, uid)} added ${fields.visibility === "private" ? "a private booking" : "booking"} “${title}”`);
    commit(state);
    return structuredClone(booking);
  },

  async deleteBooking(bookingId) {
    const state = readState();
    const uid = requireUid(state);
    const booking = state.bookings.find((b) => b.id === bookingId);
    if (!booking) return;
    const member = requireMember(state, booking.tripId, uid);
    const allowed = booking.createdBy === uid || (canManage(member.role) && booking.visibility === "group");
    if (!allowed) throw new Error("You can't delete this booking.");
    const files = state.bookingFiles.filter((f) => f.bookingId === bookingId);
    for (const f of files) if (f.storagePath.startsWith("sample/")) void idbDelete("files", f.storagePath);
    state.bookingFiles = state.bookingFiles.filter((f) => f.bookingId !== bookingId);
    state.bookings = state.bookings.filter((b) => b.id !== bookingId);
    logActivity(state, booking.tripId, uid, "deleted_booking", "booking", bookingId, `${firstName(state, uid)} deleted a booking`);
    commit(state);
  },

  async uploadBookingFile(bookingId, file) {
    const state = readState();
    const uid = requireUid(state);
    const booking = state.bookings.find((b) => b.id === bookingId);
    if (!booking) throw new Error("That booking no longer exists.");
    requireMember(state, booking.tripId, uid);
    if (!canViewBooking(booking, uid)) throw new Error("You can't attach files to a booking you can't see.");
    if (!ALLOWED_BOOKING_FILE_TYPES.includes(file.type)) throw new Error("Attach a PDF, PNG, JPEG or WebP file.");
    if (file.size > MAX_UPLOAD_BYTES) throw new Error("Files must be 10 MB or smaller.");
    const dataUrl = await readFileAsDataUrl(file);
    const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || (file.type === "application/pdf" ? "pdf" : "img");
    const storagePath = `sample/${booking.tripId}/${booking.id}/${uid4()}.${ext}`;
    const ok = await idbPut("files", storagePath, dataUrl);
    if (!ok) throw new Error("Couldn't store the file in this browser. IndexedDB may be unavailable.");
    const meta: BookingFile = {
      id: `bf-${uid4()}`,
      bookingId: booking.id,
      tripId: booking.tripId,
      storagePath,
      fileName: file.name.slice(0, 120),
      mimeType: file.type,
      sizeBytes: file.size,
      uploadedBy: uid,
      createdAt: new Date().toISOString(),
    };
    state.bookingFiles.push(meta);
    commit(state);
  },

  async deleteBookingFile(fileId) {
    const state = readState();
    const uid = requireUid(state);
    const file = state.bookingFiles.find((f) => f.id === fileId);
    if (!file) return;
    const member = requireMember(state, file.tripId, uid);
    const booking = state.bookings.find((b) => b.id === file.bookingId);
    const allowed = file.uploadedBy === uid || booking?.createdBy === uid || (canManage(member.role) && booking?.visibility === "group");
    if (!allowed) throw new Error("You can't remove this file.");
    if (file.storagePath.startsWith("sample/")) await idbDelete("files", file.storagePath);
    state.bookingFiles = state.bookingFiles.filter((f) => f.id !== fileId);
    commit(state);
  },

  async getBookingFileUrl(fileId) {
    const state = readState();
    const uid = requireUid(state);
    const file = state.bookingFiles.find((f) => f.id === fileId);
    if (!file) return null;
    requireMember(state, file.tripId, uid);
    const booking = state.bookings.find((b) => b.id === file.bookingId);
    if (!booking || !canViewBooking(booking, uid)) return null;
    const data = await idbGet<string>("files", file.storagePath);
    return typeof data === "string" ? data : null;
  },

  /* Recap */
  async saveRecap(tripId, patch) {
    const state = readState();
    const uid = requireUid(state);
    requireManager(state, tripId, uid);
    let recap = state.recaps.find((r) => r.tripId === tripId);
    if (!recap) {
      recap = { tripId, title: null, story: null, highlights: [], updatedBy: null, updatedAt: new Date().toISOString() };
      state.recaps.push(recap);
    }
    if (patch.title !== undefined) recap.title = cleanText(patch.title, 120, "Title");
    if (patch.story !== undefined) recap.story = cleanText(patch.story, 4000, "Story");
    if (patch.highlights !== undefined) {
      recap.highlights = patch.highlights.map((h) => h.trim()).filter(Boolean).slice(0, 12).map((h) => h.slice(0, 200));
    }
    recap.updatedBy = uid;
    recap.updatedAt = new Date().toISOString();
    logActivity(state, tripId, uid, "updated_recap", "recap", tripId, `${firstName(state, uid)} updated the trip recap`);
    commit(state);
  },

  async addRecapPhoto(input: RecapPhotoInput) {
    const state = readState();
    const uid = requireUid(state);
    requireMember(state, input.tripId, uid);
    if (!input.dataUrl.startsWith("data:image/")) throw new Error("That file isn't an image.");
    if (input.dataUrl.length > 6_500_000) throw new Error("That photo is too large — try a smaller image.");
    if (input.itineraryItemId && !state.items.some((i) => i.id === input.itineraryItemId && i.tripId === input.tripId)) throw new Error("That stop isn't part of this trip.");
    const storagePath = `sample:photo-${uid4()}`;
    const ok = await idbPut("photos", storagePath, input.dataUrl);
    if (!ok) throw new Error("Couldn't store the photo in this browser. IndexedDB may be unavailable.");
    state.recapPhotos.push({
      id: `photo-${uid4()}`,
      tripId: input.tripId,
      itineraryItemId: input.itineraryItemId ?? null,
      storagePath,
      caption: cleanText(input.caption, 140, "Caption"),
      takenOn: input.takenOn && isValidISODate(input.takenOn) ? input.takenOn : null,
      uploadedBy: uid,
      createdAt: new Date().toISOString(),
    });
    logActivity(state, input.tripId, uid, "added_photo", "recap", input.tripId, `${firstName(state, uid)} added a photo to the recap`);
    commit(state);
  },

  async updateRecapPhoto(photoId, patch) {
    const state = readState();
    const uid = requireUid(state);
    const photo = state.recapPhotos.find((p) => p.id === photoId);
    if (!photo) throw new Error("That photo no longer exists.");
    const member = requireMember(state, photo.tripId, uid);
    if (photo.uploadedBy !== uid && member.role !== "owner") throw new Error("Only the person who uploaded it or the trip owner can edit this photo.");
    if (patch.caption !== undefined) photo.caption = cleanText(patch.caption, 140, "Caption");
    if (patch.takenOn !== undefined) photo.takenOn = patch.takenOn && isValidISODate(patch.takenOn) ? patch.takenOn : null;
    if (patch.itineraryItemId !== undefined) {
      if (patch.itineraryItemId && !state.items.some((i) => i.id === patch.itineraryItemId && i.tripId === photo.tripId)) throw new Error("That stop isn't part of this trip.");
      photo.itineraryItemId = patch.itineraryItemId ?? null;
    }
    commit(state);
  },

  async deleteRecapPhoto(photoId) {
    const state = readState();
    const uid = requireUid(state);
    const photo = state.recapPhotos.find((p) => p.id === photoId);
    if (!photo) return;
    const member = requireMember(state, photo.tripId, uid);
    if (photo.uploadedBy !== uid && member.role !== "owner") throw new Error("Only the person who uploaded it or the trip owner can remove this photo.");
    if (photo.storagePath.startsWith("sample:")) await idbDelete("photos", photo.storagePath);
    state.recapPhotos = state.recapPhotos.filter((p) => p.id !== photoId);
    commit(state);
  },

  async getRecapPhotoUrl(photoId) {
    const state = readState();
    const photo = state.recapPhotos.find((p) => p.id === photoId);
    if (!photo) return null;
    const uid = getUid();
    if (!uid || !memberOf(state, photo.tripId, uid)) return null;
    if (photo.storagePath.startsWith("sample:")) {
      const stored = await idbGet<string>("photos", photo.storagePath);
      return stored ?? samplePhotoDataUrl(photo.storagePath);
    }
    return null;
  },

  subscribe(onChange: () => void) {
    ensureChannel();
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  },
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Couldn't read that file."));
    reader.readAsDataURL(file);
  });
}

export { SAMPLE_USERS };
