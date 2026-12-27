import type {
  ActivityEntry,
  Booking,
  BookingFile,
  BudgetLimit,
  Category,
  Day,
  Expense,
  ExpenseCategory,
  ExpenseParticipant,
  ID,
  ItemCompletion,
  ItemKind,
  ItemParticipant,
  ItineraryItem,
  MemberAvatar,
  MemberPace,
  Place,
  PlanProposal,
  Profile,
  ProposalVote,
  RecapPhoto,
  Settlement,
  SettlementReminder,
  SplitMode,
  Suggestion,
  SuggestionVote,
  TravelLeg,
  Trip,
  TripCelebration,
  TripInvite,
  TripMember,
  TripRecap,
  TripWidgetPref,
  WeatherDay,
} from "@/lib/data/types";
import { computeFairness } from "@/lib/domain/fairness";
import { allocateEqual, allocateExact, allocateShares } from "@/lib/domain/money";
import { buildPlanB } from "@/lib/domain/plan-b";
import { addDays, eachDate, formatDayDate, localInputToISO, todayInTimezone } from "@/lib/domain/time";
import { sampleWeatherDay } from "./weather";

/**
 * SAMPLE DATA — everything here is fictional demo content for sample mode.
 * Nothing in this file is real, live or private. Real trips live in Supabase.
 */

export const SAMPLE_VERSION = 4;
export const DEMO_TRIP_ID = "trip-lisbon-demo";
export const DEMO_TIMEZONE = "Europe/Lisbon";
export const DEMO_JOIN_CODE = "LISB2468";

export interface SampleInvite extends TripInvite {
  /** Sample mode stores the token in the browser; the real backend stores only its hash. */
  token: string;
}

export interface SampleProfileContact {
  userId: ID;
  phoneNumber: string | null;
  showPhone: boolean;
}

export interface SampleJoinCode {
  tripId: ID;
  code: string;
  enabled: boolean;
  updatedAt: string;
}

export interface SampleJoinAttempt {
  userId: ID;
  attemptedAt: string;
}

export interface SampleJoinRequest {
  id: ID;
  tripId: ID;
  userId: ID;
  status: "pending" | "approved" | "declined";
  reviewedBy: ID | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface SampleFriendship {
  id: ID;
  requesterId: ID;
  addresseeId: ID;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
  updatedAt: string;
}

export interface SampleInvitation {
  id: ID;
  tripId: ID;
  inviterId: ID;
  inviteeId: ID;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
  respondedAt: string | null;
}

export interface SampleUserUpi {
  userId: ID;
  upiId: string;
  updatedAt: string;
}

export interface SampleState {
  version: number;
  anchorDate: string;
  seededAt: string;
  profiles: Profile[];
  contacts: SampleProfileContact[];
  upiIds?: SampleUserUpi[];
  trips: Trip[];
  members: TripMember[];
  joinCodes: SampleJoinCode[];
  joinAttempts: SampleJoinAttempt[];
  joinRequests: SampleJoinRequest[];
  friendships: SampleFriendship[];
  invitations: SampleInvitation[];
  invites: SampleInvite[];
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
  recaps: TripRecap[];
  legs: TravelLeg[];
  activity: ActivityEntry[];
  completions?: ItemCompletion[];
  widgetPrefs?: TripWidgetPref[];
  memberAvatars?: MemberAvatar[];
  celebrations?: TripCelebration[];
}

export type SampleBudgetMap = Record<string, BudgetLimit>;

export const SAMPLE_USERS = {
  maya: "u-maya",
  sam: "u-sam",
  priya: "u-priya",
  tomas: "u-tomas",
  jules: "u-jules",
} as const;

export const SAMPLE_PASSWORD_HINT = "Sample mode: you are previewing a fictional member. No account or password is involved.";

export function createSeedState(now: Date = new Date()): SampleState {
  const today = todayInTimezone(DEMO_TIMEZONE, now);
  const nowIso = now.toISOString();
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const local = (date: string, time: string) => localInputToISO(`${date}T${time}`, DEMO_TIMEZONE) ?? nowIso;
  const d1 = addDays(today, -1);
  const d2 = today;
  const d3 = addDays(today, 1);
  const d4 = addDays(today, 2);

  const profiles: Profile[] = [
    {
      id: SAMPLE_USERS.maya,
      displayName: "Maya Okafor",
      email: "maya@sample.quorum",
      accent: "persimmon",
      homeCity: "Bengaluru",
      foodPreference: "any",
      travelInterests: ["History", "Food & cafes", "Photography"],
    },
    {
      id: SAMPLE_USERS.sam,
      displayName: "Sam Lindqvist",
      email: "sam@sample.quorum",
      accent: "cobalt",
      homeCity: "Hyderabad",
      foodPreference: "veg",
      travelInterests: ["Mountains", "Nature", "Road trips"],
    },
    {
      id: SAMPLE_USERS.priya,
      displayName: "Priya Raman",
      email: "priya@sample.quorum",
      accent: "lime",
      homeCity: "Chennai",
      foodPreference: "veg",
      travelInterests: ["Beaches", "Art & museums", "Food & cafes"],
    },
    {
      id: SAMPLE_USERS.tomas,
      displayName: "Tomás Ferreira",
      email: "tomas@sample.quorum",
      accent: "sky",
      homeCity: "Goa",
      foodPreference: "non_veg",
      travelInterests: ["Nightlife", "Beaches", "Photography"],
    },
    {
      id: SAMPLE_USERS.jules,
      displayName: "Jules Martin",
      email: "jules@sample.quorum",
      accent: "sun",
      homeCity: "Kochi",
      foodPreference: "vegan",
      travelInterests: ["Art & museums", "Shopping", "History"],
    },
  ];

  const contacts: SampleProfileContact[] = [
    { userId: SAMPLE_USERS.maya, phoneNumber: "+91 90000 10001", showPhone: false },
    { userId: SAMPLE_USERS.sam, phoneNumber: "+91 90000 10002", showPhone: true },
    { userId: SAMPLE_USERS.priya, phoneNumber: "+91 90000 10003", showPhone: false },
    { userId: SAMPLE_USERS.tomas, phoneNumber: null, showPhone: false },
    { userId: SAMPLE_USERS.jules, phoneNumber: null, showPhone: false },
  ];

  const trip: Trip = {
    id: DEMO_TRIP_ID,
    name: "Lisbon Long Weekend",
    destinationName: "Lisbon, Portugal",
    destinationLat: 38.7223,
    destinationLng: -9.1393,
    timezone: DEMO_TIMEZONE,
    startDate: d1,
    endDate: d4,
    currency: "EUR",
    approvalThreshold: 0.5,
    status: "active",
    cover: "persimmon",
    createdBy: SAMPLE_USERS.maya,
    createdAt: ago(60 * 24 * 21),
    updatedAt: ago(45),
  };

  const members: TripMember[] = [
    { tripId: trip.id, userId: SAMPLE_USERS.maya, role: "owner", joinedAt: ago(60 * 24 * 21) },
    { tripId: trip.id, userId: SAMPLE_USERS.sam, role: "planner", joinedAt: ago(60 * 24 * 20) },
    { tripId: trip.id, userId: SAMPLE_USERS.priya, role: "member", joinedAt: ago(60 * 24 * 20) },
    { tripId: trip.id, userId: SAMPLE_USERS.tomas, role: "member", joinedAt: ago(60 * 24 * 19) },
    { tripId: trip.id, userId: SAMPLE_USERS.jules, role: "member", joinedAt: ago(60 * 24 * 18) },
  ];

  const days: Day[] = [
    { id: "lis-day-1", tripId: trip.id, date: d1, startTime: "09:30", delayMinutes: 0, title: "Arrival & Alfama", notes: "Landing early, dropping bags, easing in." },
    { id: "lis-day-2", tripId: trip.id, date: d2, startTime: "09:00", delayMinutes: 0, title: "Belém & the river", notes: "Pastéis first. Always pastéis first." },
    { id: "lis-day-3", tripId: trip.id, date: d3, startTime: "09:30", delayMinutes: 0, title: "Graça viewpoints & LX Factory", notes: null },
    { id: "lis-day-4", tripId: trip.id, date: d4, startTime: "08:00", delayMinutes: 0, title: "Sintra day trip & farewell", notes: "Early train. Comfy shoes." },
  ];

  /* ── Places ─────────────────────────────────────────────────────────────── */
  type PlaceSeed = [ID, string, Category, string, number, number, boolean, number | null, number | null, ID];
  const placeSeeds: PlaceSeed[] = [
    ["p-apt", "Baixa apartment", "stay", "Rua dos Fanqueiros 112, Baixa", 38.7102, -9.1368, true, null, 30, SAMPLE_USERS.maya],
    ["p-timeout", "Time Out Market", "food", "Av. 24 de Julho 49, Cais do Sodré", 38.7071, -9.1459, true, 1500, 75, SAMPLE_USERS.sam],
    ["p-alfama", "Alfama & Portas do Sol", "sight", "Largo das Portas do Sol, Alfama", 38.7118, -9.13, false, 0, 90, SAMPLE_USERS.sam],
    ["p-castelo", "Castelo de São Jorge", "sight", "Rua de Santa Cruz do Castelo", 38.7139, -9.1335, false, 1500, 75, SAMPLE_USERS.maya],
    ["p-manteigaria", "Manteigaria", "food", "Rua do Loreto 2, Chiado", 38.7106, -9.143, true, 350, 30, SAMPLE_USERS.sam],
    ["p-graca", "Miradouro da Graça", "sight", "Calçada da Graça, Graça", 38.7166, -9.1315, false, 0, 45, SAMPLE_USERS.maya],
    ["p-taberna", "Taberna da Rua das Flores", "food", "Rua das Flores 103, Baixa", 38.7107, -9.1434, true, 3000, 90, SAMPLE_USERS.maya],
    ["p-pasteis", "Pastéis de Belém", "food", "Rua de Belém 84–92, Belém", 38.6975, -9.2032, true, 500, 40, SAMPLE_USERS.tomas],
    ["p-jeronimos", "Jerónimos Monastery", "sight", "Praça do Império, Belém", 38.6979, -9.2066, true, 1200, 90, SAMPLE_USERS.sam],
    ["p-torre", "Belém Tower", "sight", "Av. Brasília, Belém", 38.6916, -9.216, false, 800, 60, SAMPLE_USERS.maya],
    ["p-maat", "MAAT", "sight", "Av. Brasília, Belém", 38.6957, -9.1943, true, 1100, 90, SAMPLE_USERS.tomas],
    ["p-ribeira", "Ribeira das Naus", "sight", "Av. Ribeira das Naus, Cais do Sodré", 38.7067, -9.144, false, 0, 60, SAMPLE_USERS.priya],
    ["p-ramiro", "Cervejaria Ramiro", "food", "Av. Almirante Reis 1, Intendente", 38.7215, -9.1355, true, 3500, 90, SAMPLE_USERS.maya],
    ["p-saovicente", "São Vicente de Fora terrace", "sight", "Largo de São Vicente, Graça", 38.7146, -9.1275, false, 800, 75, SAMPLE_USERS.sam],
    ["p-lunch-graca", "Tasca da Graça", "food", "Calçada da Graça 18, Graça", 38.7175, -9.1305, true, 1800, 60, SAMPLE_USERS.tomas],
    ["p-lxfactory", "LX Factory & Ler Devagar", "activity", "Rua Rodrigues de Faria 103, Alcântara", 38.7033, -9.1794, false, 0, 90, SAMPLE_USERS.maya],
    ["p-pilar7", "Pilar 7 Bridge Experience", "sight", "Av. da Ponte 25 de Abril, Alcântara", 38.7005, -9.178, false, 600, 60, SAMPLE_USERS.priya],
    ["p-fado", "Tasca de fado in Mouraria", "food", "Rua dos Lagares, Mouraria", 38.713, -9.131, true, 3800, 120, SAMPLE_USERS.maya],
    ["p-train", "Rossio Station", "transport", "Praça Dom Pedro IV, Rossio", 38.7146, -9.1407, true, 640, 45, SAMPLE_USERS.maya],
    ["p-regaleira", "Quinta da Regaleira", "sight", "Rua Barbosa du Bocage, Sintra", 38.7965, -9.396, false, 1200, 120, SAMPLE_USERS.sam],
    ["p-lunch-sintra", "Lunch in Sintra old town", "food", "Rua das Padarias, Sintra", 38.7975, -9.39, true, 1800, 60, SAMPLE_USERS.priya],
    ["p-pena", "Pena Palace", "sight", "Estrada da Pena, Sintra", 38.7876, -9.3906, false, 2000, 120, SAMPLE_USERS.tomas],
    ["p-sintra-station", "Sintra Station", "transport", "Estação de Sintra", 38.8004, -9.378, true, 640, 45, SAMPLE_USERS.maya],
    ["p-bairroalto", "Bairro Alto petiscos", "food", "Rua da Atalaia, Bairro Alto", 38.7123, -9.1462, true, 3200, 120, SAMPLE_USERS.maya],
    // Open ideas
    ["p-azulejo", "Museu Nacional do Azulejo", "sight", "Rua da Madre de Deus 4, Xabregas", 38.7246, -9.1146, true, 1000, 90, SAMPLE_USERS.jules],
    ["p-gulbenkian", "Museu Calouste Gulbenkian", "sight", "Av. de Berna 45A, Avenidas Novas", 38.7376, -9.1537, true, 1400, 90, SAMPLE_USERS.tomas],
    ["p-oceanario", "Oceanário de Lisboa", "activity", "Esplanada Dom Carlos I, Parque das Nações", 38.7633, -9.0939, true, 2500, 150, SAMPLE_USERS.priya],
    ["p-ladra", "Feira da Ladra flea market", "activity", "Campo de Santa Clara, Alfama", 38.7153, -9.1255, false, 0, 60, SAMPLE_USERS.jules],
    ["p-monte", "Senhora do Monte viewpoint", "sight", "Largo Monte, Graça", 38.7192, -9.1327, false, 0, 60, SAMPLE_USERS.priya],
    ["p-belém-bike", "Belém riverside bike ride", "activity", "Docas de Belém", 38.693, -9.2, false, 1200, 120, SAMPLE_USERS.sam],
    ["p-cascais", "Cascais day trip", "activity", "Cascais old town", 38.697, -9.4215, false, 500, 240, SAMPLE_USERS.tomas],
  ];
  const places: Place[] = placeSeeds.map(([id, name, category, address, lat, lng, indoor, cost, dur, by], i) => ({
    id,
    tripId: trip.id,
    name,
    category,
    address,
    lat,
    lng,
    externalUrl: null,
    notes: null,
    indoor,
    estimatedCostMinor: cost,
    estimatedDurationMinutes: dur,
    createdBy: by,
    createdAt: ago(60 * 24 * 12 - i * 60),
  }));

  /* ── Itinerary items ────────────────────────────────────────────────────── */
  interface ItemSeed {
    id: ID;
    dayId: ID;
    placeId: ID;
    title: string;
    kind: ItemKind;
    dur: number;
    fixed?: string;
    anchor?: boolean;
    notes?: string | null;
    sugg?: ID;
    credit: ID;
    out?: ID[];
  }
  const itemSeeds: ItemSeed[] = [
    // Day 1
    { id: "it-d1-1", dayId: "lis-day-1", placeId: "p-apt", title: "Drop bags at the Baixa apartment", kind: "stay", dur: 30, credit: SAMPLE_USERS.maya, notes: "Check-in is officially 15:00 — the host lets us leave bags at 10:00." },
    { id: "it-d1-2", dayId: "lis-day-1", placeId: "p-timeout", title: "Time Out Market lunch", kind: "food", dur: 75, sugg: "sug-timeout", credit: SAMPLE_USERS.sam },
    { id: "it-d1-3", dayId: "lis-day-1", placeId: "p-alfama", title: "Wander Alfama & Portas do Sol", kind: "activity", dur: 90, credit: SAMPLE_USERS.sam },
    { id: "it-d1-4", dayId: "lis-day-1", placeId: "p-castelo", title: "Castelo de São Jorge", kind: "activity", dur: 75, credit: SAMPLE_USERS.maya, out: [SAMPLE_USERS.jules] },
    { id: "it-d1-5", dayId: "lis-day-1", placeId: "p-manteigaria", title: "Pastel de nata break at Manteigaria", kind: "food", dur: 30, credit: SAMPLE_USERS.sam, notes: "Warm from the oven, dusted with cinnamon." },
    { id: "it-d1-6", dayId: "lis-day-1", placeId: "p-graca", title: "Sunset at Miradouro da Graça", kind: "activity", dur: 45, fixed: "17:30", credit: SAMPLE_USERS.maya },
    { id: "it-d1-7", dayId: "lis-day-1", placeId: "p-taberna", title: "Dinner at Taberna da Rua das Flores", kind: "food", dur: 90, fixed: "20:00", credit: SAMPLE_USERS.maya, notes: "No reservations — Maya will queue at 19:30." },
    // Day 2 (today)
    { id: "it-d2-1", dayId: "lis-day-2", placeId: "p-pasteis", title: "Pastéis de Belém", kind: "food", dur: 40, fixed: "09:30", sugg: "sug-pasteis", credit: SAMPLE_USERS.tomas },
    { id: "it-d2-2", dayId: "lis-day-2", placeId: "p-jeronimos", title: "Jerónimos Monastery", kind: "activity", dur: 90, sugg: "sug-jeronimos", credit: SAMPLE_USERS.sam, out: [SAMPLE_USERS.jules] },
    { id: "it-d2-3", dayId: "lis-day-2", placeId: "p-torre", title: "Belém Tower", kind: "activity", dur: 60, credit: SAMPLE_USERS.maya, out: [SAMPLE_USERS.jules] },
    { id: "it-d2-4", dayId: "lis-day-2", placeId: "p-maat", title: "MAAT", kind: "activity", dur: 90, fixed: "14:30", sugg: "sug-maat", credit: SAMPLE_USERS.tomas, notes: "Timed tickets for 14:30.", out: [SAMPLE_USERS.jules] },
    { id: "it-d2-5", dayId: "lis-day-2", placeId: "p-ribeira", title: "Golden hour at Ribeira das Naus", kind: "activity", dur: 60, credit: SAMPLE_USERS.priya },
    { id: "it-d2-6", dayId: "lis-day-2", placeId: "p-ramiro", title: "Dinner at Cervejaria Ramiro", kind: "food", dur: 90, fixed: "20:00", credit: SAMPLE_USERS.maya, notes: "Table for 5 under Maya. Order the garlic prawns.", out: [SAMPLE_USERS.jules] },
    // Day 3
    { id: "it-d3-1", dayId: "lis-day-3", placeId: "p-graca", title: "Miradouro da Graça", kind: "activity", dur: 45, credit: SAMPLE_USERS.priya },
    { id: "it-d3-2", dayId: "lis-day-3", placeId: "p-saovicente", title: "São Vicente de Fora terrace", kind: "activity", dur: 75, credit: SAMPLE_USERS.sam },
    { id: "it-d3-3", dayId: "lis-day-3", placeId: "p-lunch-graca", title: "Lunch at Tasca da Graça", kind: "food", dur: 60, credit: SAMPLE_USERS.tomas },
    { id: "it-d3-4", dayId: "lis-day-3", placeId: "p-lxfactory", title: "Explore LX Factory & Ler Devagar", kind: "activity", dur: 90, credit: SAMPLE_USERS.maya },
    { id: "it-d3-5", dayId: "lis-day-3", placeId: "p-pilar7", title: "Pilar 7 Bridge Experience", kind: "activity", dur: 60, credit: SAMPLE_USERS.priya },
    { id: "it-d3-6", dayId: "lis-day-3", placeId: "p-fado", title: "Fado dinner in Mouraria", kind: "food", dur: 120, fixed: "20:00", credit: SAMPLE_USERS.maya, notes: "Live fado from 21:00.", out: [SAMPLE_USERS.jules] },
    // Day 4
    { id: "it-d4-1", dayId: "lis-day-4", placeId: "p-train", title: "Train to Sintra", kind: "transport", dur: 45, fixed: "08:00", credit: SAMPLE_USERS.maya, notes: "Buy the day pass at Rossio — it covers the Sintra buses too." },
    { id: "it-d4-2", dayId: "lis-day-4", placeId: "p-regaleira", title: "Quinta da Regaleira", kind: "activity", dur: 120, sugg: "sug-regaleira", credit: SAMPLE_USERS.sam, notes: "Go straight to the Initiation Well before the tour buses." },
    { id: "it-d4-3", dayId: "lis-day-4", placeId: "p-lunch-sintra", title: "Lunch in Sintra old town", kind: "food", dur: 60, credit: SAMPLE_USERS.priya },
    { id: "it-d4-4", dayId: "lis-day-4", placeId: "p-pena", title: "Pena Palace", kind: "activity", dur: 120, credit: SAMPLE_USERS.tomas, notes: "Park + palace ticket. The hill up is steep." },
    { id: "it-d4-5", dayId: "lis-day-4", placeId: "p-sintra-station", title: "Train back to Lisbon", kind: "transport", dur: 45, credit: SAMPLE_USERS.maya },
    { id: "it-d4-6", dayId: "lis-day-4", placeId: "p-bairroalto", title: "Farewell petiscos crawl in Bairro Alto", kind: "food", dur: 120, fixed: "20:00", credit: SAMPLE_USERS.maya, notes: "Last night — three petiscos bars, one toast." },
  ];
  const placeMap = new Map(places.map((p) => [p.id, p]));
  const items: ItineraryItem[] = itemSeeds.map((s, i) => {
    const place = placeMap.get(s.placeId)!;
    const pos = itemSeeds.filter((x) => x.dayId === s.dayId).findIndex((x) => x.id === s.id);
    return {
      id: s.id,
      tripId: trip.id,
      dayId: s.dayId,
      placeId: s.placeId,
      title: s.title,
      kind: s.kind,
      position: pos,
      durationMinutes: s.dur,
      fixedStartTime: s.fixed ?? null,
      isFixed: s.anchor ?? false,
      indoor: place.indoor,
      notes: s.notes ?? null,
      costEstimateMinor: place.estimatedCostMinor,
      status: "confirmed",
      source: s.sugg ? "suggestion" : "manual",
      sourceSuggestionId: s.sugg ?? null,
      sourceUserId: s.credit,
      createdBy: s.credit,
      createdAt: ago(60 * 24 * 10 - i * 30),
      updatedAt: ago(60 * 24 * 4 - i * 5),
    };
  });

  const participants: ItemParticipant[] = [];
  for (const seed of itemSeeds) {
    for (const p of profiles) {
      participants.push({
        itemId: seed.id,
        tripId: trip.id,
        userId: p.id,
        status: seed.out?.includes(p.id) ? "out" : "in",
      });
    }
  }

  /* ── Paces ──────────────────────────────────────────────────────────────── */
  const paces: MemberPace[] = [
    { tripId: trip.id, userId: SAMPLE_USERS.maya, maxWalkingMinutes: 120, earliestStart: "08:30", latestEnd: "22:30", energyProfile: "moderate", needsRestBreaks: true, notes: "Chief planner. Will happily walk 15 km, but needs coffee." },
    { tripId: trip.id, userId: SAMPLE_USERS.sam, maxWalkingMinutes: 80, earliestStart: "09:00", latestEnd: "21:30", energyProfile: "low", needsRestBreaks: true, notes: "Knees complain after long walking days — lifts and taxis welcome." },
    { tripId: trip.id, userId: SAMPLE_USERS.priya, maxWalkingMinutes: 150, earliestStart: "08:00", latestEnd: "23:00", energyProfile: "high", needsRestBreaks: false, notes: "Early riser. Happiest with a packed day." },
    { tripId: trip.id, userId: SAMPLE_USERS.tomas, maxWalkingMinutes: 130, earliestStart: "08:00", latestEnd: "23:00", energyProfile: "high", needsRestBreaks: false, notes: "Will walk anywhere for a good lunch." },
    { tripId: trip.id, userId: SAMPLE_USERS.jules, maxWalkingMinutes: 100, earliestStart: "09:30", latestEnd: "22:00", energyProfile: "moderate", needsRestBreaks: true, notes: "Slower mornings. Needs a proper lunch stop." },
  ];

  /* ── Suggestions & votes ────────────────────────────────────────────────── */
  const sug = (
    id: ID,
    placeId: ID,
    by: ID,
    pitch: string,
    status: Suggestion["status"],
    outcome: string | null,
    preferredDayId: ID | null,
    daysAgo: number,
    scheduledItemId: ID | null = null,
  ): Suggestion => ({
    id,
    tripId: trip.id,
    placeId,
    preferredDayId,
    proposedBy: by,
    pitch,
    status,
    outcome,
    scheduledItemId,
    createdAt: ago(60 * 24 * daysAgo),
    updatedAt: ago(60 * 12),
  });

  const suggestions: Suggestion[] = [
    sug("sug-azulejo", "p-azulejo", SAMPLE_USERS.jules, "The blue-tile museum in a former convent. Quieter than Belém and honestly stunning.", "open", null, "lis-day-3", 6),
    sug("sug-gulbenkian", "p-gulbenkian", SAMPLE_USERS.tomas, "World-class art plus a garden with shade and a great café. A perfect escape if it rains.", "open", null, "lis-day-3", 5),
    sug("sug-oceanario", "p-oceanario", SAMPLE_USERS.priya, "Huge aquarium by the river. Sunken tunnel, two sunfish, otters.", "open", null, null, 5),
    sug("sug-ladra", "p-ladra", SAMPLE_USERS.jules, "Tuesday flea market in Alfama — tiles, old maps, questionable records. Right next to where we're having lunch.", "open", null, "lis-day-3", 4),
    sug("sug-monte", "p-monte", SAMPLE_USERS.priya, "The highest viewpoint in the city. Shorter queue than Senhora do Monte's cousins, views for days.", "open", null, null, 4),
    sug("sug-bike", "p-belém-bike", SAMPLE_USERS.sam, "Flat riverside cycle path from Belém to Cais do Sodré. No hills, bikes included.", "open", null, null, 3),
    sug("sug-cascais", "p-cascais", SAMPLE_USERS.tomas, "Beach town 40 minutes by train. Ice cream, sand, obligatory sunset.", "declined", "Too far for a 4-day trip — saving it for next time.", null, 7),
    sug("sug-timeout", "p-timeout", SAMPLE_USERS.sam, "Thirty kitchens under one roof. Everyone gets what they want, no debate.", "scheduled", `Scheduled ${formatDayDate(d1)} · Day 1`, "lis-day-1", 14, "it-d1-2"),
    sug("sug-pasteis", "p-pasteis", SAMPLE_USERS.tomas, "The original custard tarts. Warm, blistered tops, cinnamon. Non-negotiable.", "scheduled", `Scheduled ${formatDayDate(d2)} · Day 2`, "lis-day-2", 13, "it-d2-1"),
    sug("sug-jeronimos", "p-jeronimos", SAMPLE_USERS.sam, "Manueline cloisters that look like carved lace. Go at opening time.", "scheduled", `Scheduled ${formatDayDate(d2)} · Day 2`, "lis-day-2", 12, "it-d2-2"),
    sug("sug-maat", "p-maat", SAMPLE_USERS.tomas, "Swooping modern building on the water. Rooftop for the bridge views.", "scheduled", `Scheduled ${formatDayDate(d2)} · Day 2`, "lis-day-2", 12, "it-d2-4"),
    sug("sug-regaleira", "p-regaleira", SAMPLE_USERS.sam, "Mossy gardens, secret tunnels and the Initiation Well. The one Sintra thing we cannot skip.", "scheduled", `Scheduled ${formatDayDate(d4)} · Day 4`, "lis-day-4", 11, "it-d4-2"),
  ];

  const votes: SuggestionVote[] = [];
  const addVotes = (suggestionId: ID, up: ID[], down: ID[] = []) => {
    for (const userId of up) votes.push({ suggestionId, tripId: trip.id, userId, value: 1, createdAt: ago(60 * 30) });
    for (const userId of down) votes.push({ suggestionId, tripId: trip.id, userId, value: -1, createdAt: ago(60 * 30) });
  };
  addVotes("sug-azulejo", [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.tomas, SAMPLE_USERS.jules]);
  addVotes("sug-gulbenkian", [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.tomas]);
  addVotes("sug-oceanario", [SAMPLE_USERS.jules, SAMPLE_USERS.tomas], [SAMPLE_USERS.sam]);
  addVotes("sug-ladra", [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.jules]);
  addVotes("sug-monte", [SAMPLE_USERS.maya, SAMPLE_USERS.jules]);
  addVotes("sug-bike", [SAMPLE_USERS.maya, SAMPLE_USERS.priya]);
  addVotes("sug-cascais", [SAMPLE_USERS.maya], [SAMPLE_USERS.sam, SAMPLE_USERS.priya]);
  addVotes("sug-timeout", [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.tomas, SAMPLE_USERS.jules]);
  addVotes("sug-pasteis", [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.tomas, SAMPLE_USERS.jules]);
  addVotes("sug-jeronimos", [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.tomas]);
  addVotes("sug-maat", [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.tomas]);
  addVotes("sug-regaleira", [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.tomas, SAMPLE_USERS.jules]);

  /* ── Expenses & settlements ─────────────────────────────────────────────── */
  const all5 = [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.tomas, SAMPLE_USERS.jules];
  const fourNoJules = [SAMPLE_USERS.maya, SAMPLE_USERS.sam, SAMPLE_USERS.priya, SAMPLE_USERS.tomas];
  const expenses: Expense[] = [];
  const expenseParticipants: ExpenseParticipant[] = [];
  const addExpense = (e: {
    id: ID;
    title: string;
    amountMinor: number;
    paidBy: ID;
    category: ExpenseCategory;
    item?: ID;
    mode: SplitMode;
    spentOn: string;
    notes?: string;
    createdBy?: ID;
    daysAgo: number;
    shares: Record<string, number>;
    weights?: Record<string, number>;
  }) => {
    expenses.push({
      id: e.id,
      tripId: trip.id,
      title: e.title,
      amountMinor: e.amountMinor,
      paidBy: e.paidBy,
      category: e.category,
      itineraryItemId: e.item ?? null,
      splitMode: e.mode,
      spentOn: e.spentOn,
      notes: e.notes ?? null,
      createdBy: e.createdBy ?? e.paidBy,
      createdAt: ago(60 * 24 * e.daysAgo),
      updatedAt: ago(60 * 24 * e.daysAgo),
    });
    for (const [userId, shareMinor] of Object.entries(e.shares)) {
      expenseParticipants.push({ expenseId: e.id, tripId: trip.id, userId, shareMinor, weight: e.weights?.[userId] });
    }
  };
  addExpense({ id: "exp-apt", title: "Baixa apartment — 3 nights", amountMinor: 54000, paidBy: SAMPLE_USERS.maya, category: "stay", mode: "equal", spentOn: d1, notes: "Paid in full by Maya; everyone's share is 1/5.", daysAgo: 15, shares: allocateEqual(54000, all5, "exp-apt") });
  addExpense({ id: "exp-timeout", title: "Time Out Market lunch", amountMinor: 7650, paidBy: SAMPLE_USERS.sam, category: "food", item: "it-d1-2", mode: "equal", spentOn: d1, daysAgo: 1, shares: allocateEqual(7650, all5, "exp-timeout") });
  addExpense({ id: "exp-castelo", title: "Castelo de São Jorge tickets", amountMinor: 6000, paidBy: SAMPLE_USERS.maya, category: "activity", item: "it-d1-4", mode: "equal", spentOn: d1, notes: "Four tickets — Jules sat this one out.", daysAgo: 1, shares: allocateEqual(6000, fourNoJules, "exp-castelo") });
  addExpense({ id: "exp-pasteis", title: "Pastéis de Belém", amountMinor: 1380, paidBy: SAMPLE_USERS.tomas, category: "food", item: "it-d2-1", mode: "equal", spentOn: d2, daysAgo: 0.3, shares: allocateEqual(1380, all5, "exp-pasteis") });
  addExpense({ id: "exp-jeronimos", title: "Jerónimos Monastery tickets", amountMinor: 4800, paidBy: SAMPLE_USERS.sam, category: "activity", item: "it-d2-2", mode: "equal", spentOn: d2, daysAgo: 0.2, shares: allocateEqual(4800, fourNoJules, "exp-jeronimos") });
  const maat = allocateEqual(4400, fourNoJules, "exp-maat");
  addExpense({ id: "exp-maat", title: "MAAT tickets", amountMinor: 4400, paidBy: SAMPLE_USERS.tomas, category: "activity", item: "it-d2-4", mode: "equal", spentOn: d2, daysAgo: 0.15, shares: maat });
  const ramiro = allocateExact(14800, [
    { userId: SAMPLE_USERS.maya, amountMinor: 3600 },
    { userId: SAMPLE_USERS.sam, amountMinor: 3200 },
    { userId: SAMPLE_USERS.priya, amountMinor: 2800 },
    { userId: SAMPLE_USERS.tomas, amountMinor: 3300 },
    { userId: SAMPLE_USERS.jules, amountMinor: 1900 },
  ]);
  if (!ramiro.ok) throw new Error("Seed expense is invalid");
  addExpense({ id: "exp-ramiro", title: "Cervejaria Ramiro dinner", amountMinor: 14800, paidBy: SAMPLE_USERS.maya, category: "food", item: "it-d2-6", mode: "exact", spentOn: d2, notes: "Jules had the prawns and one beer; everyone else went for the full seafood spread.", daysAgo: 0.05, shares: ramiro.shares });
  addExpense({ id: "exp-viva", title: "Viva Viagem travel cards", amountMinor: 4500, paidBy: SAMPLE_USERS.priya, category: "transport", mode: "equal", spentOn: d1, notes: "€9 each for trams, metro and the Sintra train top-up.", daysAgo: 1.1, shares: allocateEqual(4500, all5, "exp-viva") });
  addExpense({ id: "exp-sintra-train", title: "Sintra train tickets (return)", amountMinor: 6400, paidBy: SAMPLE_USERS.sam, category: "transport", item: "it-d4-1", mode: "equal", spentOn: d4, notes: "Bought online in advance.", daysAgo: 2, shares: allocateEqual(6400, all5, "exp-sintra-train") });
  const fadoWeights = { [SAMPLE_USERS.maya]: 2, [SAMPLE_USERS.sam]: 2, [SAMPLE_USERS.priya]: 1, [SAMPLE_USERS.tomas]: 2 };
  const fado = allocateShares(15500, Object.entries(fadoWeights).map(([userId, weight]) => ({ userId, weight })), "exp-fado");
  if (!fado.ok) throw new Error("Seed expense is invalid");
  addExpense({ id: "exp-fado", title: "Fado dinner in Mouraria", amountMinor: 15500, paidBy: SAMPLE_USERS.maya, category: "food", item: "it-d3-6", mode: "shares", spentOn: d3, notes: "Split 2:2:1:2 — Priya just had soup and a glass of vinho verde.", daysAgo: 0.02, shares: fado.shares, weights: fadoWeights });

  const settlements: Settlement[] = [
    { id: "set-1", tripId: trip.id, fromUser: SAMPLE_USERS.sam, toUser: SAMPLE_USERS.maya, amountMinor: 5000, method: "revolut", note: "Apartment, first instalment", createdBy: SAMPLE_USERS.sam, settledAt: ago(60 * 20) },
  ];

  /* ── Weather & Plan B proposal (generated by the real engine) ───────────── */
  const weatherByDate: Record<string, WeatherDay> = {};
  eachDate(trip.startDate, trip.endDate).forEach((date, index) => {
    weatherByDate[date] = sampleWeatherDay(trip, date, index);
  });

  const fairness = computeFairness(
    profiles.map((p) => p.id),
    items,
    suggestions,
  );

  const weatherPlan = buildPlanB({
    trip,
    days,
    items,
    places,
    suggestions,
    votes,
    paces,
    fairness,
    weatherByDate,
    legs: [],
    trigger: { type: "weather", dayId: "lis-day-3", kind: "rain", reportedBy: SAMPLE_USERS.tomas },
    sourceLabel: "sample forecast",
  });

  const proposals: PlanProposal[] = [];
  const proposalVotes: ProposalVote[] = [];
  if (weatherPlan) {
    proposals.push({
      id: "prop-rain-d3",
      tripId: trip.id,
      dayId: "lis-day-3",
      kind: "weather",
      trigger: weatherPlan.trigger,
      summary: weatherPlan.summary,
      rationale: weatherPlan.rationale,
      diff: weatherPlan.diff,
      ops: weatherPlan.ops,
      beforeSnapshot: weatherPlan.beforeSnapshot,
      status: "open",
      threshold: trip.approvalThreshold,
      eligibleCount: profiles.length,
      requiredApprovals: Math.floor(trip.approvalThreshold * profiles.length + 1e-9) + 1,
      proposedBy: SAMPLE_USERS.tomas,
      createdAt: ago(180),
      expiresAt: new Date(now.getTime() + 1000 * 60 * 60 * 20).toISOString(),
      decidedAt: null,
      appliedAt: null,
      appliedBy: null,
    });
    proposalVotes.push(
      { proposalId: "prop-rain-d3", tripId: trip.id, userId: SAMPLE_USERS.maya, vote: "approve", comment: "Better than soggy viewpoints.", createdAt: ago(150) },
      { proposalId: "prop-rain-d3", tripId: trip.id, userId: SAMPLE_USERS.tomas, vote: "approve", comment: null, createdAt: ago(120) },
      { proposalId: "prop-rain-d3", tripId: trip.id, userId: SAMPLE_USERS.sam, vote: "reject", comment: "Can we not just take ponchos?", createdAt: ago(90) },
    );
  }

  /* ── Bookings ───────────────────────────────────────────────────────────── */
  const bookings: Booking[] = [
    { id: "bk-flight", tripId: trip.id, kind: "flight", title: "Flight TP1351 · London → Lisbon", provider: "TAP Air Portugal", confirmationCode: "K7XQ2M", visibility: "group", startsAt: local(d1, "06:20"), endsAt: local(d1, "08:50"), address: "Humberto Delgado Airport, Terminal 1", lat: 38.7742, lng: -9.1342, notes: "Hand luggage only. Check-in closes 40 min before departure.", createdBy: SAMPLE_USERS.maya, createdAt: ago(60 * 24 * 18), updatedAt: ago(60 * 24 * 18) },
    { id: "bk-stay", tripId: trip.id, kind: "stay", title: "Baixa apartment — 3 nights", provider: "Casa Fanqueiros", confirmationCode: "482917", visibility: "group", startsAt: local(d1, "15:00"), endsAt: local(d4, "11:00"), address: "Rua dos Fanqueiros 112, Baixa", lat: 38.7102, lng: -9.1368, notes: "Door code in the host's message. Bags can be dropped at 10:00.", createdBy: SAMPLE_USERS.maya, createdAt: ago(60 * 24 * 16), updatedAt: ago(60 * 24 * 16) },
    { id: "bk-ramiro", tripId: trip.id, kind: "restaurant", title: "Cervejaria Ramiro — table for 5", provider: "Cervejaria Ramiro", confirmationCode: "RM-2041", visibility: "group", startsAt: local(d2, "20:00"), endsAt: local(d2, "21:30"), address: "Av. Almirante Reis 1, Intendente", lat: 38.7215, lng: -9.1355, notes: "They take walk-ins, but we have a booking. Order the garlic prawns first.", createdBy: SAMPLE_USERS.maya, createdAt: ago(60 * 24 * 9), updatedAt: ago(60 * 24 * 9) },
    { id: "bk-fado", tripId: trip.id, kind: "restaurant", title: "Fado dinner in Mouraria", provider: "Tasca de fado", confirmationCode: "FADO-030", visibility: "group", startsAt: local(d3, "20:00"), endsAt: local(d3, "22:00"), address: "Rua dos Lagares, Mouraria", lat: 38.713, lng: -9.131, notes: "Set menu €38. Fado starts at 21:00 sharp.", createdBy: SAMPLE_USERS.maya, createdAt: ago(60 * 24 * 8), updatedAt: ago(60 * 24 * 8) },
    { id: "bk-sintra", tripId: trip.id, kind: "train", title: "Rossio → Sintra day return", provider: "CP — Comboios de Portugal", confirmationCode: "CP-88114", visibility: "group", startsAt: local(d4, "08:00"), endsAt: local(d4, "08:45"), address: "Rossio Station, Praça Dom Pedro IV", lat: 38.7146, lng: -9.1407, notes: "Day pass covers the Sintra bus 434 too.", createdBy: SAMPLE_USERS.sam, createdAt: ago(60 * 24 * 2), updatedAt: ago(60 * 24 * 2) },
    { id: "bk-lounge", tripId: trip.id, kind: "other", title: "Airport lounge — departure evening", provider: "ANA Lounge", confirmationCode: "LN-88231", visibility: "private", startsAt: local(d4, "18:30"), endsAt: local(d4, "21:00"), address: "Humberto Delgado Airport, Terminal 1, airside", lat: 38.7742, lng: -9.1342, notes: "Just Sam — quiet seat, a shower and a very early flight home.", createdBy: SAMPLE_USERS.sam, createdAt: ago(60 * 24 * 3), updatedAt: ago(60 * 24 * 3) },
  ];

  const bookingFiles: BookingFile[] = [];

  /* ── Recap (sample) ─────────────────────────────────────────────────────── */
  const recapPhotos: RecapPhoto[] = [
    { id: "photo-1", tripId: trip.id, itineraryItemId: "it-d1-3", storagePath: "sample:photo-1", caption: "Tram 28 squeezing through Alfama", takenOn: d1, uploadedBy: SAMPLE_USERS.maya, createdAt: ago(60 * 30) },
    { id: "photo-2", tripId: trip.id, itineraryItemId: "it-d2-1", storagePath: "sample:photo-2", caption: "Pastéis de Belém, still warm", takenOn: d2, uploadedBy: SAMPLE_USERS.tomas, createdAt: ago(60 * 6) },
    { id: "photo-3", tripId: trip.id, itineraryItemId: "it-d3-4", storagePath: "sample:photo-3", caption: "LX Factory under a very grey sky", takenOn: d3, uploadedBy: SAMPLE_USERS.sam, createdAt: ago(60 * 2) },
    { id: "photo-4", tripId: trip.id, itineraryItemId: "it-d4-4", storagePath: "sample:photo-4", caption: "Pena Palace, finally above the clouds", takenOn: d4, uploadedBy: SAMPLE_USERS.priya, createdAt: ago(60) },
  ];
  const recaps: TripRecap[] = [
    {
      tripId: trip.id,
      title: "Four days, 25 stops and one very rainy Tuesday",
      story:
        "We arrived for the pastéis and stayed for the viewpoints. Sam's knees held up, Priya saw two sunrises we slept through, Tomás ordered for the table every single night, and Jules's tile-museum idea turned out to be the quiet hero of the wettest afternoon. Twenty-five stops, one Plan B approved by the group, and at least a hundred custard tarts.",
      highlights: [
        "Jules' Azulejo museum idea won five votes out of five — and became the Plan B anchor for the rainy day.",
        "Cervejaria Ramiro: garlic prawns, one giant crab, and a bill split to the cent.",
        "Sintra day was heavy: the energy meter called it Tiring long before the rest of us admitted it.",
      ],
      updatedBy: SAMPLE_USERS.maya,
      updatedAt: ago(60 * 5),
    },
  ];

  /* ── Activity feed ──────────────────────────────────────────────────────── */
  const activity: ActivityEntry[] = [
    { id: "act-1", tripId: trip.id, actorId: SAMPLE_USERS.maya, verb: "created", entityType: "trip", entityId: trip.id, summary: "Maya created the trip", createdAt: ago(60 * 24 * 21) },
    { id: "act-2", tripId: trip.id, actorId: SAMPLE_USERS.sam, verb: "scheduled", entityType: "suggestion", entityId: "sug-timeout", summary: "Sam scheduled Time Out Market lunch on Day 1", createdAt: ago(60 * 24 * 12) },
    { id: "act-3", tripId: trip.id, actorId: SAMPLE_USERS.tomas, verb: "proposed", entityType: "proposal", entityId: "prop-rain-d3", summary: `Tomás proposed a Rain Plan for Day 3`, createdAt: ago(180) },
    { id: "act-4", tripId: trip.id, actorId: SAMPLE_USERS.maya, verb: "voted", entityType: "proposal", entityId: "prop-rain-d3", summary: "Maya approved the Rain Plan for Day 3", createdAt: ago(150) },
    { id: "act-5", tripId: trip.id, actorId: SAMPLE_USERS.sam, verb: "voted", entityType: "proposal", entityId: "prop-rain-d3", summary: "Sam rejected the Rain Plan for Day 3", createdAt: ago(90) },
  ];

  return {
    version: SAMPLE_VERSION,
    anchorDate: today,
    seededAt: nowIso,
    profiles,
    contacts,
    upiIds: [
      { userId: SAMPLE_USERS.maya, upiId: "maya@okaxis", updatedAt: ago(60 * 24 * 10) },
    ],
    trips: [trip],
    members,
    joinCodes: [
      { tripId: trip.id, code: DEMO_JOIN_CODE, enabled: true, updatedAt: ago(60 * 24 * 21) },
    ],
    joinAttempts: [],
    joinRequests: [],
    friendships: [
      {
        id: "fr-maya-sam",
        requesterId: SAMPLE_USERS.maya,
        addresseeId: SAMPLE_USERS.sam,
        status: "accepted",
        createdAt: ago(60 * 24 * 15),
        updatedAt: ago(60 * 24 * 14),
      },
    ],
    invitations: [],
    invites: [],
    days,
    places,
    suggestions,
    suggestionVotes: votes,
    items,
    participants,
    paces,
    expenses,
    expenseParticipants,
    settlements,
    reminders: [],
    proposals,
    proposalVotes,
    bookings,
    bookingFiles,
    recapPhotos,
    recaps,
    legs: [] as TravelLeg[],
    activity,
  };
}

export function createSeedBudgets(today: string): SampleBudgetMap {
  void today;
  return {
    [`${DEMO_TRIP_ID}:${SAMPLE_USERS.maya}`]: {
      tripId: DEMO_TRIP_ID,
      userId: SAMPLE_USERS.maya,
      limitMinor: 42000,
      currency: "EUR",
      alertThresholdPct: 80,
      updatedAt: new Date().toISOString(),
    },
  };
}
