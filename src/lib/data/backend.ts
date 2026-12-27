import type { PlanBResult } from "@/lib/domain/plan-b";
import type {
  Booking,
  BookingKind,
  CartoonLook,
  Category,
  CreateTripInput,
  ExpenseCategory,
  FriendsDirectory,
  ID,
  InvitePreview,
  ItineraryItem,
  ItemKind,
  JoinByCodeResult,
  JoinRequest,
  MemberPace,
  PayeeUpiInfo,
  PlanProposal,
  Profile,
  Role,
  SplitMode,
  TravelLeg,
  Trip,
  TripBundle,
  TripInvite,
  TripJoinCodeInfo,
  TripSummary,
  UpdateMyProfileInput,
  UserUpiInfo,
  WeatherDay,
  WidgetKey,
} from "./types";

/**
 * The single data-access contract the UI talks to. Two implementations exist:
 *  - `sample`   — browser-only demo backend with clearly labelled sample data
 *  - `supabase` — Server Actions backed by Postgres with RLS
 * UI code never imports a backend directly; it uses hooks from `@/lib/hooks`.
 */

export interface SuggestionInput {
  tripId: ID;
  name: string;
  category: Category;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  externalUrl?: string | null;
  pitch?: string | null;
  preferredDayId?: ID | null;
  indoor?: boolean;
  estimatedCostMinor?: number | null;
  estimatedDurationMinutes?: number | null;
}

export interface ItemInput {
  tripId: ID;
  dayId: ID;
  title: string;
  kind: ItemKind;
  durationMinutes: number;
  fixedStartTime?: string | null;
  isFixed?: boolean;
  indoor?: boolean;
  notes?: string | null;
  costEstimateMinor?: number | null;
  placeId?: ID | null;
  newPlace?: {
    name: string;
    category: Category;
    address?: string | null;
    lat?: number | null;
    lng?: number | null;
    indoor?: boolean;
  } | null;
}

export type ItemPatch = Partial<
  Pick<
    ItineraryItem,
    | "title"
    | "kind"
    | "durationMinutes"
    | "fixedStartTime"
    | "isFixed"
    | "indoor"
    | "notes"
    | "costEstimateMinor"
    | "placeId"
    | "dayId"
    | "position"
  >
>;

export interface ExpenseInput {
  id?: ID;
  tripId: ID;
  title: string;
  amountMinor: number;
  paidBy: ID;
  category: ExpenseCategory;
  itineraryItemId: ID | null;
  splitMode: SplitMode;
  spentOn: string;
  notes?: string | null;
  shares: Array<{ userId: ID; shareMinor: number; weight?: number }>;
}

export interface SettlementInput {
  tripId: ID;
  fromUser: ID;
  toUser: ID;
  amountMinor: number;
  method: string;
  note?: string | null;
  upiRef?: string | null;
}

export interface ProposalInput {
  tripId: ID;
  result: Pick<PlanBResult, "kind" | "dayId" | "trigger" | "summary" | "rationale" | "diff" | "ops" | "beforeSnapshot">;
  expiresInHours?: number;
}

export interface BookingInput {
  id?: ID;
  tripId: ID;
  kind: BookingKind;
  title: string;
  provider?: string | null;
  confirmationCode?: string | null;
  visibility: "group" | "private";
  startsAt?: string | null;
  endsAt?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  notes?: string | null;
}

export interface RecapPhotoInput {
  tripId: ID;
  itineraryItemId?: ID | null;
  caption?: string | null;
  takenOn?: string | null;
  dataUrl: string;
}

export interface LegInput {
  fromItemId: ID;
  toItemId: ID;
  mode: TravelLeg["mode"];
  distanceM: number;
  durationS: number;
  geometry: TravelLeg["geometry"];
  source: TravelLeg["source"];
}

export type TripPatch = Partial<
  Pick<Trip, "name" | "destinationName" | "destinationLat" | "destinationLng" | "timezone" | "currency" | "approvalThreshold" | "status" | "cover">
>;

export interface Backend {
  readonly kind: "sample" | "supabase";

  /* Identity */
  getCurrentUser(): Promise<Profile | null>;
  /** Sample mode only: the list of demo identities for the "Preview as" switcher. */
  listProfiles(): Promise<Profile[]>;
  signInAs(userId: ID): Promise<void>;
  signOut(): Promise<void>;
  updateProfile(patch: { displayName?: string; accent?: string }): Promise<void>;
  getMyProfile(): Promise<Profile | null>;
  saveMyProfile(input: UpdateMyProfileInput): Promise<Profile>;
  deleteMyProfile(): Promise<void>;

  /* Trips, join codes & members */
  listTrips(): Promise<TripSummary[]>;
  getTripBundle(tripId: ID): Promise<TripBundle>;
  createTrip(input: CreateTripInput): Promise<Trip>;
  updateTrip(tripId: ID, patch: TripPatch): Promise<void>;
  deleteTrip(tripId: ID): Promise<void>;
  setMemberRole(tripId: ID, userId: ID, role: Role): Promise<void>;
  removeMember(tripId: ID, userId: ID): Promise<void>;
  leaveTrip(tripId: ID): Promise<void>;
  getTripJoinCode(tripId: ID): Promise<TripJoinCodeInfo>;
  regenerateJoinCode(tripId: ID): Promise<TripJoinCodeInfo>;
  setJoinCodeEnabled(tripId: ID, enabled: boolean): Promise<TripJoinCodeInfo>;
  requestJoinByCode(code: string): Promise<JoinByCodeResult>;
  listJoinRequests(tripId: ID): Promise<JoinRequest[]>;
  reviewJoinRequest(requestId: ID, decision: "approve" | "decline"): Promise<{ status: "approve" | "decline"; tripId: ID }>;
  createInvite(tripId: ID, opts: { role: "planner" | "member"; expiresInHours?: number; maxUses?: number }): Promise<TripInvite>;
  revokeInvite(tripId: ID, inviteId: ID): Promise<void>;
  getInvitePreview(token: string): Promise<InvitePreview | null>;
  acceptInvite(token: string): Promise<{ tripId: ID }>;

  /* Saved friends & trip invitations */
  getFriendsDirectory(): Promise<FriendsDirectory>;
  sendFriendRequest(targetUserId: ID): Promise<void>;
  respondFriendRequest(friendshipId: ID, action: "accept" | "decline" | "cancel" | "remove"): Promise<void>;
  inviteFriendToTrip(tripId: ID, friendUserId: ID): Promise<void>;
  respondTripInvitation(invitationId: ID, action: "accept" | "decline"): Promise<{ status: "accept" | "decline"; tripId: ID }>;

  /* Plan */
  updatePace(tripId: ID, patch: Partial<Omit<MemberPace, "tripId" | "userId">>): Promise<void>;
  addSuggestion(input: SuggestionInput): Promise<void>;
  voteSuggestion(suggestionId: ID, value: 1 | -1 | 0): Promise<void>;
  setSuggestionStatus(suggestionId: ID, status: "declined" | "withdrawn", outcome?: string | null): Promise<void>;
  scheduleSuggestion(input: { suggestionId: ID; dayId: ID; durationMinutes?: number; fixedStartTime?: string | null; isFixed?: boolean }): Promise<void>;
  createItem(input: ItemInput): Promise<void>;
  updateItem(itemId: ID, patch: ItemPatch): Promise<void>;
  cancelItem(itemId: ID, cancelled: boolean): Promise<void>;
  deleteItem(itemId: ID): Promise<void>;
  reorderDay(dayId: ID, orderedIds: ID[]): Promise<void>;
  setParticipation(itemId: ID, status: "in" | "out"): Promise<void>;
  updateDay(dayId: ID, patch: { startTime?: string; delayMinutes?: number; title?: string | null; notes?: string | null }): Promise<void>;

  /* Completion, celebrations & fun widgets */
  /** Marks a stop done/not done for the whole trip room. */
  setItemCompleted(itemId: ID, completed: boolean): Promise<void>;
  /** Marks the trip finished (status `recap`) so the recap and celebration unlock. */
  completeTrip(tripId: ID): Promise<void>;
  setWidgetHidden(tripId: ID, widget: WidgetKey, hidden: boolean): Promise<void>;
  saveMemberAvatar(tripId: ID, avatar: { look: CartoonLook; color: string }): Promise<void>;
  recordCelebration(tripId: ID, kind: "day" | "trip", refId: string): Promise<void>;

  /* Money */
  saveExpense(input: ExpenseInput): Promise<void>;
  deleteExpense(expenseId: ID): Promise<void>;
  recordSettlement(input: SettlementInput): Promise<void>;
  respondSettlement(settlementId: ID, decision: "confirm" | "reject", reason?: string | null): Promise<void>;
  deleteSettlement(settlementId: ID): Promise<void>;
  getMyUpiId(): Promise<UserUpiInfo | null>;
  saveMyUpiId(upiId: string): Promise<UserUpiInfo>;
  deleteMyUpiId(): Promise<void>;
  getPayeeUpiForTrip(tripId: ID, payeeId: ID): Promise<PayeeUpiInfo | null>;
  sendSettlementReminder(tripId: ID, fromUserId: ID, amountMinor: number): Promise<{ createdAt: string; nextAllowedAt: string }>;
  setMyBudget(tripId: ID, budget: { limitMinor: number; alertThresholdPct: number } | null): Promise<void>;

  /* Plan B */
  createProposal(input: ProposalInput): Promise<PlanProposal>;
  voteProposal(proposalId: ID, vote: "approve" | "reject"): Promise<void>;
  withdrawProposal(proposalId: ID): Promise<void>;
  applyProposal(proposalId: ID): Promise<void>;
  saveLegs(tripId: ID, dayId: ID, legs: LegInput[]): Promise<void>;

  /* Vault & recap */
  saveBooking(input: BookingInput): Promise<Booking>;
  deleteBooking(bookingId: ID): Promise<void>;
  uploadBookingFile(bookingId: ID, file: File): Promise<void>;
  deleteBookingFile(fileId: ID): Promise<void>;
  getBookingFileUrl(fileId: ID): Promise<string | null>;
  saveRecap(tripId: ID, patch: { title?: string | null; story?: string | null; highlights?: string[] }): Promise<void>;
  addRecapPhoto(input: RecapPhotoInput): Promise<void>;
  updateRecapPhoto(photoId: ID, patch: { caption?: string | null; itineraryItemId?: ID | null; takenOn?: string | null }): Promise<void>;
  deleteRecapPhoto(photoId: ID): Promise<void>;
  getRecapPhotoUrl(photoId: ID): Promise<string | null>;

  /* Realtime-ish change notifications (no-op promise for remote; Supabase hooks handle realtime) */
  subscribe?(onChange: () => void): () => void;
}

export type { WeatherDay };

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ALLOWED_BOOKING_FILE_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
