import { beforeEach, describe, expect, it } from "vitest";
import { sampleBackend } from "@/lib/data/sample/backend";
import { DEMO_TRIP_ID, SAMPLE_USERS } from "@/lib/data/sample/seed";
import { computeTripProgress, nextCelebration } from "@/lib/domain/completion";
import { defaultLookForUser, isWidgetHidden, resolveRider } from "@/lib/domain/widgets";
import type { Day, ItemCompletion, ItineraryItem, TripCelebration } from "@/lib/data/types";

const DAYS: Day[] = [
  {
    id: "day-1",
    tripId: "t1",
    date: "2027-01-01",
    startTime: "09:00",
    delayMinutes: 0,
    title: null,
    notes: null,
  },
  {
    id: "day-2",
    tripId: "t1",
    date: "2027-01-02",
    startTime: "09:00",
    delayMinutes: 0,
    title: null,
    notes: null,
  },
];

function item(id: string, dayId: string, status: ItineraryItem["status"] = "confirmed"): ItineraryItem {
  return {
    id,
    tripId: "t1",
    dayId,
    placeId: null,
    title: `Stop ${id}`,
    kind: "activity",
    position: 0,
    durationMinutes: 60,
    fixedStartTime: null,
    isFixed: false,
    status,
    notes: null,
    costEstimateMinor: null,
    sourceUserId: null,
    createdBy: "u1",
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
  } as ItineraryItem;
}

describe("completion & celebration helpers", () => {
  it("computes per-day progress from confirmed stops only", () => {
    const items = [item("a", "day-1"), item("b", "day-1"), item("c", "day-2"), item("x", "day-1", "cancelled")];
    const comps: ItemCompletion[] = [
      { itemId: "a", tripId: "t1", completedBy: "u1", completedAt: "2027-01-01T10:00:00.000Z" },
      { itemId: "x", tripId: "t1", completedBy: "u1", completedAt: "2027-01-01T10:00:00.000Z" },
    ];

    const progress = computeTripProgress(DAYS, items, comps);
    expect(progress.totalStops).toBe(3);
    expect(progress.doneStops).toBe(1);
    expect(progress.days[0].allDone).toBe(false);
    expect(progress.currentDay?.day.id).toBe("day-1");
    expect(progress.allDone).toBe(false);

    const doneAll = computeTripProgress(
      DAYS,
      items,
      ["a", "b", "c"].map((itemId) => ({
        itemId,
        tripId: "t1",
        completedBy: "u1",
        completedAt: "2027-01-01T10:00:00.000Z",
      })),
    );
    expect(doneAll.allDone).toBe(true);
    expect(doneAll.ratio).toBe(1);
    expect(doneAll.currentDay).toBeNull();
  });

  it("celebrates Day 1 first, then later days, then the trip once marked complete", () => {
    const items = [item("a", "day-1"), item("b", "day-1"), item("c", "day-2")];
    const comps: ItemCompletion[] = ["a", "b"].map((itemId) => ({
      itemId,
      tripId: "t1",
      completedBy: "u1",
      completedAt: "2027-01-01T10:00:00.000Z",
    }));

    // Day 1 is done → Day 1 celebration, even while the trip is still active.
    const first = nextCelebration({ days: DAYS, items, completions: comps, tripStatus: "active" });
    expect(first?.kind).toBe("day");
    if (first?.kind === "day") {
      expect(first.dayNumber).toBe(1);
      expect(first.refId).toBe("day-1");
    }

    // Already seen → no repeat, and trip not marked complete yet.
    const seenDay1: TripCelebration[] = [
      { tripId: "t1", userId: "u1", kind: "day", refId: "day-1", celebratedAt: "2027-01-01T10:01:00.000Z" },
    ];
    expect(
      nextCelebration({ days: DAYS, items, completions: comps, celebrations: seenDay1, tripStatus: "active" }),
    ).toBeNull();

    // Mark remaining stop done + trip complete → trip celebration.
    const allComps = [...comps, { itemId: "c", tripId: "t1", completedBy: "u1", completedAt: "2027-01-02T10:00:00.000Z" }];
    const day2 = nextCelebration({ days: DAYS, items, completions: allComps, celebrations: seenDay1, tripStatus: "active" });
    expect(day2?.kind).toBe("day");
    if (day2?.kind === "day") expect(day2.dayNumber).toBe(2);

    const seenAll: TripCelebration[] = [
      ...seenDay1,
      { tripId: "t1", userId: "u1", kind: "day", refId: "day-2", celebratedAt: "2027-01-02T10:01:00.000Z" },
    ];
    const trip = nextCelebration({ days: DAYS, items, completions: allComps, celebrations: seenAll, tripStatus: "recap" });
    expect(trip?.kind).toBe("trip");
    expect(trip && trip.kind === "trip" ? trip.totalStops : 0).toBe(3);

    const seenTrip: TripCelebration[] = [
      ...seenAll,
      { tripId: "t1", userId: "u1", kind: "trip", refId: "trip", celebratedAt: "2027-01-02T10:02:00.000Z" },
    ];
    expect(nextCelebration({ days: DAYS, items, completions: allComps, celebrations: seenTrip, tripStatus: "recap" })).toBeNull();
  });

  it("never celebrates a day with no confirmed stops", () => {
    const emptyDay = [{ ...DAYS[0] }];
    expect(nextCelebration({ days: emptyDay, items: [], tripStatus: "recap" })).toBeNull();
  });
});

describe("cartoon rider helpers", () => {
  it("resolves saved avatar first, then profile accent, then a deterministic default look", () => {
    const look = defaultLookForUser("user-1");
    expect(defaultLookForUser("user-1")).toBe(look);

    expect(resolveRider("user-1", { accent: "sky" }, undefined)).toEqual({ look, color: "sky" });
    expect(resolveRider("user-1", { accent: "sky" }, { tripId: "t1", userId: "user-1", look: "foodie", color: "sun", updatedAt: "" })).toEqual({
      look: "foodie",
      color: "sun",
    });
    expect(resolveRider("user-1", undefined, undefined).color).toBe("persimmon");
  });

  it("reads widget hidden state for a single widget", () => {
    const prefs = [{ widget: "mini_travellers", hidden: true }];
    expect(isWidgetHidden(prefs, "mini_travellers")).toBe(true);
    expect(isWidgetHidden(prefs, "city_mascot")).toBe(false);
    expect(isWidgetHidden(undefined, "mini_travellers")).toBe(false);
  });
});

describe("sample backend: completions, widgets & celebrations", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("shares stop completion across the trip room and rejects non-members", async () => {
    await sampleBackend.signInAs(SAMPLE_USERS.maya);
    const before = await sampleBackend.getTripBundle(DEMO_TRIP_ID);
    const firstItem = before.items.find((i) => i.status === "confirmed")!;

    await sampleBackend.setItemCompleted(firstItem.id, true);

    // Another member in the same room sees the stop as done.
    await sampleBackend.signInAs(SAMPLE_USERS.sam);
    const samBundle = await sampleBackend.getTripBundle(DEMO_TRIP_ID);
    expect(samBundle.completions?.some((c) => c.itemId === firstItem.id)).toBe(true);

    await sampleBackend.setItemCompleted(firstItem.id, false);
    const after = await sampleBackend.getTripBundle(DEMO_TRIP_ID);
    expect(after.completions?.some((c) => c.itemId === firstItem.id)).toBe(false);

    // Someone outside a trip can't save widget choices for it.
    await sampleBackend.signInAs(SAMPLE_USERS.maya);
    const privateTrip = await sampleBackend.createTrip({
      name: "Private Room",
      destinationName: "Pune, Maharashtra",
      destinationLat: 18.5204,
      destinationLng: 73.8567,
      timezone: "Asia/Kolkata",
      startDate: "2027-05-01",
      endDate: "2027-05-03",
      currency: "INR",
      approvalThreshold: 0.5,
      cover: "cobalt",
    });
    await sampleBackend.signInAs(SAMPLE_USERS.priya);
    await expect(sampleBackend.setWidgetHidden(privateTrip.id, "mini_travellers", true)).rejects.toThrow(/not a member/i);
    await expect(sampleBackend.completeTrip(privateTrip.id)).rejects.toThrow(/not a member/i);
  });

  it("keeps widget prefs private per traveller and validates avatar choices", async () => {
    await sampleBackend.signInAs(SAMPLE_USERS.maya);
    await sampleBackend.setWidgetHidden(DEMO_TRIP_ID, "mini_travellers", true);
    await sampleBackend.saveMemberAvatar(DEMO_TRIP_ID, { look: "foodie", color: "sun" });

    const mayaBundle = await sampleBackend.getTripBundle(DEMO_TRIP_ID);
    expect(isWidgetHidden(mayaBundle.widgetPrefs, "mini_travellers")).toBe(true);
    expect(mayaBundle.avatars?.some((a) => a.userId === SAMPLE_USERS.maya && a.look === "foodie" && a.color === "sun")).toBe(true);

    // Sam sees Maya's rider, but not Maya's hidden pref, and edits only their own rider.
    await sampleBackend.signInAs(SAMPLE_USERS.sam);
    const samBundle = await sampleBackend.getTripBundle(DEMO_TRIP_ID);
    expect(isWidgetHidden(samBundle.widgetPrefs, "mini_travellers")).toBe(false);
    expect(samBundle.avatars?.some((a) => a.userId === SAMPLE_USERS.maya)).toBe(true);
    await sampleBackend.saveMemberAvatar(DEMO_TRIP_ID, { look: "chill", color: "cobalt" });
    await expect(
      sampleBackend.saveMemberAvatar(DEMO_TRIP_ID, { look: "explorer", color: "neon" }),
    ).rejects.toThrow(/colour/i);
    await expect(
      sampleBackend.saveMemberAvatar(DEMO_TRIP_ID, { look: "astronaut" as never, color: "sun" }),
    ).rejects.toThrow(/character|traveller/i);

    const finalMaya = await (async () => {
      await sampleBackend.signInAs(SAMPLE_USERS.maya);
      return sampleBackend.getTripBundle(DEMO_TRIP_ID);
    })();
    expect(finalMaya.avatars?.find((a) => a.userId === SAMPLE_USERS.maya)?.look).toBe("foodie");
    expect(finalMaya.avatars?.find((a) => a.userId === SAMPLE_USERS.sam)?.look).toBe("chill");
  });

  it("lets only owners/planners complete a trip and records celebrations once per user", async () => {
    await sampleBackend.signInAs(SAMPLE_USERS.priya);
    await expect(sampleBackend.completeTrip(DEMO_TRIP_ID)).rejects.toThrow(/owner|planner/i);

    await sampleBackend.signInAs(SAMPLE_USERS.maya);
    await sampleBackend.completeTrip(DEMO_TRIP_ID);
    const bundle = await sampleBackend.getTripBundle(DEMO_TRIP_ID);
    expect(bundle.trip.status).toBe("recap");

    await sampleBackend.recordCelebration(DEMO_TRIP_ID, "trip", "trip");
    await sampleBackend.recordCelebration(DEMO_TRIP_ID, "trip", "trip");
    const after = await sampleBackend.getTripBundle(DEMO_TRIP_ID);
    expect(after.celebrations?.filter((c) => c.kind === "trip")).toHaveLength(1);

    // Celebration markers are private to each account.
    await sampleBackend.signInAs(SAMPLE_USERS.sam);
    const samBundle = await sampleBackend.getTripBundle(DEMO_TRIP_ID);
    expect(samBundle.celebrations?.some((c) => c.kind === "trip")).toBe(false);
  });
});
