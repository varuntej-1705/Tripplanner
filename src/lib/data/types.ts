/**
 * Shared domain types. These mirror the Postgres schema in `supabase/migrations/`
 * (see docs/02-schema.md). All money values are integer minor units (cents).
 */

export type ID = string;
export type Role = "owner" | "planner" | "member";

export type FoodPreference = "any" | "veg" | "non_veg" | "vegan" | "jain" | "eggetarian" | "halal";

export const FOOD_PREFERENCE_LABELS: Record<FoodPreference, string> = {
  any: "Anything",
  veg: "Vegetarian",
  non_veg: "Non-vegetarian",
  vegan: "Vegan",
  jain: "Jain",
  eggetarian: "Eggetarian",
  halal: "Halal",
};

export const TRAVEL_INTERESTS = [
  "Beaches",
  "Mountains",
  "Food & cafes",
  "History",
  "Nightlife",
  "Nature",
  "Road trips",
  "Photography",
  "Shopping",
  "Spiritual",
  "Adventure",
  "Art & museums",
] as const;

export type TravelBadge =
  | "planner"
  | "foodie"
  | "explorer"
  | "chill"
  | "shutterbug"
  | "budget_pro"
  | "early_bird"
  | "night_owl";

export const TRAVEL_BADGES: Array<{
  id: TravelBadge;
  label: string;
  emoji: string;
  tone: string;
}> = [
  { id: "planner", label: "Master Planner", emoji: "🗺️", tone: "bg-primary text-primary-foreground" },
  { id: "foodie", label: "Foodie Scout", emoji: "🍜", tone: "bg-sun text-sun-foreground" },
  { id: "explorer", label: "Map Explorer", emoji: "🧭", tone: "bg-secondary text-secondary-foreground" },
  { id: "chill", label: "Chill Vibes", emoji: "😎", tone: "bg-sky text-sky-foreground" },
  { id: "shutterbug", label: "Photo Buff", emoji: "📸", tone: "bg-primary text-primary-foreground" },
  { id: "budget_pro", label: "Budget Boss", emoji: "💸", tone: "bg-sun text-sun-foreground" },
  { id: "early_bird", label: "Sunrise Crew", emoji: "🌅", tone: "bg-sky text-sky-foreground" },
  { id: "night_owl", label: "Night Owl", emoji: "🌙", tone: "bg-secondary text-secondary-foreground" },
];

export function travelBadgeMeta(id: string | null | undefined) {
  if (!id) return null;
  return TRAVEL_BADGES.find((b) => b.id === id) ?? null;
}

export interface Profile {
  id: ID;
  displayName: string;
  email?: string | null;
  avatarUrl?: string | null;
  accent: string;
  homeCity?: string | null;
  bio?: string | null;
  travelBadge?: TravelBadge | null;
  foodPreference?: FoodPreference;
  travelInterests?: string[];
  /** Returned only for yourself or for accepted friends who opted in via `showPhone`. */
  phoneNumber?: string | null;
  showPhone?: boolean;
}

export interface UpdateMyProfileInput {
  displayName?: string;
  avatarUrl?: string | null;
  accent?: string;
  homeCity?: string | null;
  bio?: string | null;
  travelBadge?: TravelBadge | "" | null;
  foodPreference?: FoodPreference;
  travelInterests?: string[];
  phoneNumber?: string | null;
  showPhone?: boolean;
}

export interface TripJoinCodeInfo {
  tripId: ID;
  code: string;
  enabled: boolean;
  updatedAt: string;
}

export interface JoinRequest {
  id: ID;
  tripId: ID;
  userId: ID;
  status: "pending" | "approved" | "declined";
  reviewedBy: ID | null;
  reviewedAt: string | null;
  createdAt: string;
  user: {
    id: ID;
    displayName: string;
    avatarUrl?: string | null;
    accent: string;
    homeCity?: string | null;
  };
}

export interface JoinByCodeResult {
  status: "requested" | "already_member";
  requestId?: ID;
  tripId: ID;
  tripName: string;
  destinationName: string;
}

export interface SharedTripRef {
  id: ID;
  name: string;
  destinationName: string;
  startDate: string;
  endDate: string;
}

export interface FriendSummary {
  friendshipId: ID;
  userId: ID;
  displayName: string;
  avatarUrl?: string | null;
  accent: string;
  homeCity?: string | null;
  bio?: string | null;
  travelBadge?: TravelBadge | null;
  foodPreference: FoodPreference;
  travelInterests: string[];
  /** Always null unless the friend explicitly enabled `showPhone`. */
  phoneNumber: string | null;
  showPhone: boolean;
  sharedTrips: SharedTripRef[];
}

export interface FriendRequestItem {
  id: ID;
  requesterId: ID;
  addresseeId: ID;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
  user: {
    id: ID;
    displayName: string;
    avatarUrl?: string | null;
    accent: string;
    homeCity?: string | null;
    foodPreference: FoodPreference;
    travelInterests: string[];
  };
}

export interface TripInvitationItem {
  id: ID;
  tripId: ID;
  tripName: string;
  destinationName: string;
  startDate: string;
  endDate: string;
  inviterId: ID;
  inviterName: string;
  inviterAccent: string;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
}

export interface TripMateSuggestion {
  userId: ID;
  displayName: string;
  avatarUrl?: string | null;
  accent: string;
  homeCity?: string | null;
  sharedTripCount: number;
  latestTripName: string;
}

export interface FriendsDirectory {
  friends: FriendSummary[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  incomingInvitations: TripInvitationItem[];
  tripMates: TripMateSuggestion[];
}

export type Category = "sight" | "food" | "stay" | "transport" | "activity" | "nightlife" | "nature" | "other";
export type ItemKind = "activity" | "food" | "transport" | "stay" | "note";
export type EnergyProfile = "low" | "moderate" | "high";
export type SplitMode = "equal" | "exact" | "shares";
export type ExpenseCategory = "food" | "transport" | "stay" | "activity" | "shopping" | "other";
export type BookingKind = "flight" | "train" | "bus" | "ferry" | "stay" | "car" | "restaurant" | "ticket" | "other";
export type ProposalKind = "weather" | "closure" | "delay" | "energy";
export type ProposalStatus = "open" | "approved" | "rejected" | "withdrawn" | "expired";

export interface Trip {
  id: ID;
  name: string;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  timezone: string;
  startDate: string; // YYYY-MM-DD (local to trip timezone)
  endDate: string;
  currency: string; // ISO 4217
  approvalThreshold: number; // 0.50 – 0.90
  status: "planning" | "active" | "recap" | "archived";
  cover: string;
  createdBy: ID;
  createdAt: string;
  updatedAt: string;
}

export interface TripMember {
  tripId: ID;
  userId: ID;
  role: Role;
  joinedAt: string;
}

export interface TripInvite {
  id: ID;
  tripId: ID;
  role: "planner" | "member";
  createdBy: ID;
  expiresAt: string;
  maxUses: number;
  useCount: number;
  revokedAt: string | null;
  createdAt: string;
  /** Only present in the response that creates the invite (shown once). */
  token?: string;
}

export interface InvitePreview {
  tripName: string;
  destinationName: string;
  startDate: string;
  endDate: string;
  inviterName: string;
  memberCount: number;
  alreadyMember: boolean;
}

export interface Day {
  id: ID;
  tripId: ID;
  date: string;
  startTime: string; // HH:MM local
  delayMinutes: number;
  title: string | null;
  notes: string | null;
}

export interface Place {
  id: ID;
  tripId: ID;
  name: string;
  category: Category;
  address: string | null;
  lat: number | null;
  lng: number | null;
  externalUrl: string | null;
  notes: string | null;
  indoor: boolean;
  estimatedCostMinor: number | null;
  estimatedDurationMinutes: number | null;
  createdBy: ID;
  createdAt: string;
}

export interface Suggestion {
  id: ID;
  tripId: ID;
  placeId: ID;
  preferredDayId: ID | null;
  proposedBy: ID;
  pitch: string | null;
  status: "open" | "scheduled" | "declined" | "withdrawn";
  outcome: string | null;
  scheduledItemId: ID | null;
  createdAt: string;
  updatedAt: string;
}

export interface SuggestionVote {
  suggestionId: ID;
  tripId: ID;
  userId: ID;
  value: 1 | -1;
  createdAt: string;
}

export interface ItineraryItem {
  id: ID;
  tripId: ID;
  dayId: ID;
  placeId: ID | null;
  title: string;
  kind: ItemKind;
  position: number;
  durationMinutes: number;
  fixedStartTime: string | null;
  isFixed: boolean;
  indoor: boolean;
  notes: string | null;
  costEstimateMinor: number | null;
  status: "confirmed" | "cancelled";
  source: "manual" | "suggestion" | "plan_b";
  sourceSuggestionId: ID | null;
  sourceUserId: ID | null;
  createdBy: ID;
  createdAt: string;
  updatedAt: string;
}

export interface ItemParticipant {
  itemId: ID;
  tripId: ID;
  userId: ID;
  status: "in" | "out";
}

export interface MemberPace {
  tripId: ID;
  userId: ID;
  maxWalkingMinutes: number;
  earliestStart: string; // HH:MM
  latestEnd: string; // HH:MM
  energyProfile: EnergyProfile;
  needsRestBreaks: boolean;
  notes: string | null;
}

export interface Expense {
  id: ID;
  tripId: ID;
  title: string;
  amountMinor: number;
  paidBy: ID;
  category: ExpenseCategory;
  itineraryItemId: ID | null;
  splitMode: SplitMode;
  spentOn: string;
  notes: string | null;
  createdBy: ID;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseParticipant {
  expenseId: ID;
  tripId: ID;
  userId: ID;
  shareMinor: number;
  weight?: number;
}

export type SettlementStatus = "pending" | "confirmed" | "rejected";

export interface Settlement {
  id: ID;
  tripId: ID;
  fromUser: ID;
  toUser: ID;
  amountMinor: number;
  method: string;
  note: string | null;
  status?: SettlementStatus;
  upiRef?: string | null;
  confirmedBy?: ID | null;
  confirmedAt?: string | null;
  rejectionReason?: string | null;
  createdBy: ID;
  settledAt: string;
}

export interface UserUpiInfo {
  upiId: string;
  updatedAt: string;
}

export interface PayeeUpiInfo {
  payeeId: ID;
  payeeName: string;
  upiId: string;
}

export interface SettlementReminder {
  id: ID;
  tripId: ID;
  fromUser: ID;
  toUser: ID;
  amountMinor: number;
  createdAt: string;
}

export interface BudgetLimit {
  tripId: ID;
  userId: ID;
  limitMinor: number;
  currency: string;
  alertThresholdPct: number;
  updatedAt: string;
}

/* ── Plan B ──────────────────────────────────────────────────────────────── */

export type PlanBOp =
  | {
      op: "patch";
      itemId: ID;
      patch: {
        dayId?: ID;
        position?: number;
        durationMinutes?: number;
        title?: string;
        fixedStartTime?: string | null;
        indoor?: boolean;
        notes?: string | null;
        placeId?: ID | null;
        costEstimateMinor?: number | null;
        sourceSuggestionId?: ID | null;
        sourceUserId?: ID | null;
      };
    }
  | { op: "cancel"; itemId: ID; reason: string }
  | {
      op: "insert";
      tempId: string;
      item: {
        dayId: ID;
        placeId: ID | null;
        title: string;
        kind: ItemKind;
        position: number;
        durationMinutes: number;
        indoor: boolean;
        costEstimateMinor: number | null;
        notes: string | null;
        sourceSuggestionId: ID | null;
        sourceUserId: ID | null;
      };
    }
  | { op: "delay_day"; dayId: ID; minutes: number };

export type PlanBTrigger =
  | { type: "weather"; dayId: ID; kind: "rain" | "heat"; reportedBy?: ID }
  | { type: "closure"; dayId: ID; itemId: ID; reason: string; reportedBy?: ID }
  | { type: "delay"; dayId: ID; itemId: ID; delayMinutes: number; reason?: string; reportedBy?: ID }
  | { type: "energy"; dayId: ID; reportedBy?: ID };

export interface RationaleEntry {
  code: string;
  text: string;
  evidence: string;
}

export interface DiffEntry {
  kind: "swap" | "move" | "cancel" | "delay" | "shorten" | "drop" | "insert";
  text: string;
}

export interface PlanProposal {
  id: ID;
  tripId: ID;
  dayId: ID;
  kind: ProposalKind;
  trigger: PlanBTrigger;
  summary: string;
  rationale: RationaleEntry[];
  diff: DiffEntry[];
  ops: PlanBOp[];
  beforeSnapshot: DaySnapshot;
  status: ProposalStatus;
  threshold: number;
  eligibleCount: number;
  requiredApprovals: number;
  proposedBy: ID;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  appliedAt: string | null;
  appliedBy: ID | null;
}

export interface DaySnapshot {
  dayId: ID;
  startTime: string;
  delayMinutes: number;
  items: Array<{
    id: ID;
    title: string;
    position: number;
    startMin: number;
    endMin: number;
    indoor: boolean;
    isFixed: boolean;
    kind: ItemKind;
    placeId: ID | null;
    sourceUserId: ID | null;
  }>;
  energyLoad: number;
}

export interface ProposalVote {
  proposalId: ID;
  tripId: ID;
  userId: ID;
  vote: "approve" | "reject";
  comment: string | null;
  createdAt: string;
}

/* ── Vault, recap, caches ────────────────────────────────────────────────── */

export interface Booking {
  id: ID;
  tripId: ID;
  kind: BookingKind;
  title: string;
  provider: string | null;
  confirmationCode: string | null;
  visibility: "group" | "private";
  startsAt: string | null; // ISO instant
  endsAt: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  notes: string | null;
  createdBy: ID;
  createdAt: string;
  updatedAt: string;
}

export interface BookingFile {
  id: ID;
  bookingId: ID;
  tripId: ID;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: ID;
  createdAt: string;
}

export interface RecapPhoto {
  id: ID;
  tripId: ID;
  itineraryItemId: ID | null;
  storagePath: string;
  caption: string | null;
  takenOn: string | null;
  uploadedBy: ID;
  createdAt: string;
}

export interface TripRecap {
  tripId: ID;
  title: string | null;
  story: string | null;
  highlights: string[];
  updatedBy: ID | null;
  updatedAt: string;
}

export interface TravelLeg {
  id: ID;
  tripId: ID;
  dayId: ID;
  fromItemId: ID;
  toItemId: ID;
  mode: "foot" | "car" | "bike";
  distanceM: number;
  durationS: number;
  geometry: { type: "LineString"; coordinates: [number, number][] } | null;
  source: "ors" | "estimate";
  fetchedAt: string;
}

export interface WeatherHour {
  time: string; // HH:MM local to trip timezone
  tempC: number;
  feelsLikeC: number;
  precipProb: number; // %
  precipMm: number;
  gustKmh: number;
  code: number;
}

export interface WeatherDay {
  date: string;
  code: number;
  label: string;
  tMinC: number;
  tMaxC: number;
  feelsLikeMaxC: number;
  precipProbMax: number;
  precipMm: number;
  windGustKmh: number;
  hourly: WeatherHour[];
}

export interface WeatherSnapshot {
  tripId: ID;
  date: string;
  payload: WeatherDay;
  fetchedAt: string;
  source: "open-meteo" | "sample";
}

export interface ActivityEntry {
  id: string;
  tripId: ID;
  actorId: ID | null;
  verb: string;
  entityType: string;
  entityId: ID | null;
  summary: string;
  createdAt: string;
}

/* ── Trip widgets, stop completion & celebrations ────────────────────────── */

export const WIDGET_KEYS = ["mini_travellers", "city_mascot", "trip_plant", "living_postcard"] as const;
export type WidgetKey = (typeof WIDGET_KEYS)[number];

export const WIDGET_LABELS: Record<WidgetKey, string> = {
  mini_travellers: "Mini Travellers",
  city_mascot: "City Mascot",
  trip_plant: "Trip Plant",
  living_postcard: "Living Postcard",
};

/** Per-traveller visibility preference for a fun trip widget. */
export interface TripWidgetPref {
  tripId: ID;
  userId: ID;
  widget: WidgetKey;
  hidden: boolean;
  updatedAt: string;
}

export const CARTOON_LOOKS = ["explorer", "foodie", "shutter", "chill", "trekker", "dreamer"] as const;
export type CartoonLook = (typeof CARTOON_LOOKS)[number];

export const CARTOON_LOOK_LABELS: Record<CartoonLook, string> = {
  explorer: "Explorer",
  foodie: "Foodie",
  shutter: "Shutterbug",
  chill: "Chiller",
  trekker: "Trekker",
  dreamer: "Dreamer",
};

/** A member's chosen cartoon rider for the Mini Travellers widget (per trip). */
export interface MemberAvatar {
  tripId: ID;
  userId: ID;
  look: CartoonLook;
  color: string;
  updatedAt: string;
}

/** A stop marked done by any trip member (shared across the room). */
export interface ItemCompletion {
  itemId: ID;
  tripId: ID;
  completedBy: ID;
  completedAt: string;
}

/** A day or trip celebration already shown to this traveller. */
export interface TripCelebration {
  tripId: ID;
  userId: ID;
  kind: "day" | "trip";
  /** Day id for `day` celebrations, or `"trip"` for the whole-trip celebration. */
  refId: string;
  celebratedAt: string;
}

/* ── Aggregate shapes used by the UI ─────────────────────────────────────── */

export interface TripBundle {
  trip: Trip;
  members: TripMember[];
  profiles: Record<ID, Profile>;
  days: Day[];
  places: Place[];
  suggestions: Suggestion[];
  suggestionVotes: SuggestionVote[];
  items: ItineraryItem[];
  participants: ItemParticipant[];
  paces: MemberPace[];
  expenses: Expense[];
  expenseParticipants: ExpenseParticipant[];
  settlements: Settlement[];
  reminders?: SettlementReminder[];
  proposals: PlanProposal[];
  proposalVotes: ProposalVote[];
  bookings: Booking[];
  bookingFiles: BookingFile[];
  recapPhotos: RecapPhoto[];
  recap: TripRecap | null;
  activity: ActivityEntry[];
  legs: TravelLeg[];
  weather: WeatherSnapshot[];
  invites: TripInvite[];
  /** The caller's own budget only. Never contains anyone else's limit. */
  myBudget: BudgetLimit | null;
  /** Trip-wide stop completion records. */
  completions?: ItemCompletion[];
  /** The caller's own widget visibility preferences. */
  widgetPrefs?: TripWidgetPref[];
  /** Cartoon avatars chosen by members for the Mini Travellers widget. */
  avatars?: MemberAvatar[];
  /** Celebrations already shown to the caller. */
  celebrations?: TripCelebration[];
  /** True when the backend is the built-in sample store. */
  isSample: boolean;
}

export interface TripSummary {
  trip: Trip;
  role: Role;
  memberCount: number;
  memberNames: string[];
  itemCount: number;
  openIdeas: number;
  nextUp: string | null;
}

export interface CreateTripInput {
  name: string;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  timezone: string;
  startDate: string;
  endDate: string;
  currency: string;
  approvalThreshold: number;
  cover: string;
}

export const COVER_KEYS = ["persimmon", "cobalt", "lime", "sky", "sun", "ink"] as const;
export const ACCENT_KEYS = ["persimmon", "cobalt", "lime", "sky", "sun", "ink"] as const;

export const CATEGORY_LABELS: Record<Category, string> = {
  sight: "Sight",
  food: "Food & drink",
  stay: "Stay",
  transport: "Transport",
  activity: "Activity",
  nightlife: "Nightlife",
  nature: "Nature",
  other: "Other",
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  food: "Food & drink",
  transport: "Transport",
  stay: "Stay",
  activity: "Activities",
  shopping: "Shopping",
  other: "Other",
};

export const BOOKING_KIND_LABELS: Record<BookingKind, string> = {
  flight: "Flight",
  train: "Train",
  bus: "Bus",
  ferry: "Ferry",
  stay: "Stay",
  car: "Car",
  restaurant: "Restaurant",
  ticket: "Ticket",
  other: "Other",
};

export const ITEM_KIND_LABELS: Record<ItemKind, string> = {
  activity: "Activity",
  food: "Food",
  transport: "Transport",
  stay: "Stay",
  note: "Note",
};

export const SPLIT_MODE_LABELS: Record<SplitMode, string> = {
  equal: "Equally",
  exact: "Exact amounts",
  shares: "By shares",
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  planner: "Planner",
  member: "Member",
};

export const SETTLEMENT_METHODS = ["upi", "cash", "bank transfer", "other"] as const;

export const CURRENCIES = [
  { code: "EUR", symbol: "€", label: "Euro" },
  { code: "USD", symbol: "$", label: "US dollar" },
  { code: "GBP", symbol: "£", label: "British pound" },
  { code: "INR", symbol: "₹", label: "Indian rupee" },
  { code: "JPY", symbol: "¥", label: "Japanese yen" },
  { code: "CHF", symbol: "Fr", label: "Swiss franc" },
  { code: "CAD", symbol: "C$", label: "Canadian dollar" },
  { code: "AUD", symbol: "A$", label: "Australian dollar" },
  { code: "SEK", symbol: "kr", label: "Swedish krona" },
  { code: "BRL", symbol: "R$", label: "Brazilian real" },
] as const;

/** Currencies whose smallest unit is not 1/100. */
export const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "CLP"]);
