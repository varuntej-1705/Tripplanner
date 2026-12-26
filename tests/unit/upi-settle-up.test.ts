import { beforeEach, describe, expect, it } from "vitest";
import { sampleBackend } from "@/lib/data/sample/backend";
import { SAMPLE_USERS } from "@/lib/data/sample/seed";
import { computeBalances } from "@/lib/domain/money";
import { buildUpiPayUri, isValidUpiId, isValidUpiRef, minorToExactDecimal } from "@/lib/upi";

async function asUser(userId: string) {
  await sampleBackend.signInAs(userId);
}

describe("UPI settle-up & confirmation workflow", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("validates UPI IDs, UTR references, and builds exact upi://pay URIs", () => {
    expect(isValidUpiId("maya@okaxis")).toBe(true);
    expect(isValidUpiId("Varun.123@ybl")).toBe(true);
    expect(isValidUpiId("1234")).toBe(false);
    expect(isValidUpiId("not a upi")).toBe(false);
    expect(isValidUpiId("maya@")).toBe(false);

    expect(isValidUpiRef("")).toBe(true);
    expect(isValidUpiRef("432198765432")).toBe(true);
    expect(isValidUpiRef("bad ref with spaces")).toBe(false);

    expect(minorToExactDecimal(125050)).toBe("1250.50");
    expect(minorToExactDecimal(500)).toBe("5.00");

    const uri = buildUpiPayUri({
      pa: "Maya@OKAxis",
      pn: "Maya Okafor",
      amMinor: 125050,
      tn: "Jaipur dinner",
    });
    expect(uri.startsWith("upi://pay?")).toBe(true);
    const params = new URLSearchParams(uri.slice("upi://pay?".length));
    expect(params.get("pa")).toBe("maya@okaxis");
    expect(params.get("pn")).toBe("Maya Okafor");
    expect(params.get("am")).toBe("1250.50");
    expect(params.get("cu")).toBe("INR");
    expect(params.get("tn")).toBe("Jaipur dinner");
  });

  it("shows UPI ID only to trip members who owe money and enforces add/remove", async () => {
    await asUser(SAMPLE_USERS.maya);
    const trip = await sampleBackend.createTrip({
      name: "Goa Trip",
      destinationName: "Panaji, Goa",
      destinationLat: 15.4909,
      destinationLng: 73.8278,
      timezone: "Asia/Kolkata",
      startDate: "2027-06-01",
      endDate: "2027-06-03",
      currency: "INR",
      approvalThreshold: 0.5,
      cover: "lime",
    });

    // Invite Sam (saved friend) & approve Priya via join code.
    await sampleBackend.inviteFriendToTrip(trip.id, SAMPLE_USERS.sam);
    const joinCode = (await sampleBackend.getTripJoinCode(trip.id)).code;
    await asUser(SAMPLE_USERS.sam);
    const inv = (await sampleBackend.getFriendsDirectory()).incomingInvitations.find((i) => i.tripId === trip.id)!;
    await sampleBackend.respondTripInvitation(inv.id, "accept");

    await asUser(SAMPLE_USERS.priya);
    const req = await sampleBackend.requestJoinByCode(joinCode);
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.reviewJoinRequest(req.requestId!, "approve");

    // Save Maya's UPI ID.
    const saved = await sampleBackend.saveMyUpiId("maya.goa@ybl");
    expect(saved.upiId).toBe("maya.goa@ybl");

    // Before any expense: nobody owes Maya -> hidden even from trip members!
    await asUser(SAMPLE_USERS.sam);
    expect(await sampleBackend.getPayeeUpiForTrip(trip.id, SAMPLE_USERS.maya)).toBeNull();

    // Maya pays ₹1000 split between Maya and Sam ONLY (₹500 each). Priya does NOT owe Maya.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.saveExpense({
      tripId: trip.id,
      title: "Beach dinner",
      amountMinor: 100000,
      paidBy: SAMPLE_USERS.maya,
      category: "food",
      itineraryItemId: null,
      splitMode: "equal",
      spentOn: "2027-06-01",
      shares: [
        { userId: SAMPLE_USERS.maya, shareMinor: 50000 },
        { userId: SAMPLE_USERS.sam, shareMinor: 50000 },
      ],
    });

    // Sam owes ₹500 -> sees Maya's UPI ID.
    await asUser(SAMPLE_USERS.sam);
    const seenByDebtor = await sampleBackend.getPayeeUpiForTrip(trip.id, SAMPLE_USERS.maya);
    expect(seenByDebtor?.upiId).toBe("maya.goa@ybl");

    // Priya owes ₹0 -> gets null.
    await asUser(SAMPLE_USERS.priya);
    expect(await sampleBackend.getPayeeUpiForTrip(trip.id, SAMPLE_USERS.maya)).toBeNull();

    // Non-member (jules) -> gets null.
    await asUser(SAMPLE_USERS.jules);
    expect(await sampleBackend.getPayeeUpiForTrip(trip.id, SAMPLE_USERS.maya)).toBeNull();

    // Maya removes her UPI ID -> even Sam gets null immediately.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.deleteMyUpiId();
    expect(await sampleBackend.getMyUpiId()).toBeNull();
    await asUser(SAMPLE_USERS.sam);
    expect(await sampleBackend.getPayeeUpiForTrip(trip.id, SAMPLE_USERS.maya)).toBeNull();
  });

  it("keeps balances unchanged until receiver confirms, supports rejection, cash, and 24h anti-spam reminders", async () => {
    await asUser(SAMPLE_USERS.maya);
    const trip = await sampleBackend.createTrip({
      name: "Coorg Weekend",
      destinationName: "Madikeri, Karnataka",
      destinationLat: 12.4244,
      destinationLng: 75.7382,
      timezone: "Asia/Kolkata",
      startDate: "2027-07-01",
      endDate: "2027-07-03",
      currency: "INR",
      approvalThreshold: 0.5,
      cover: "sun",
    });

    await sampleBackend.inviteFriendToTrip(trip.id, SAMPLE_USERS.sam);
    await asUser(SAMPLE_USERS.sam);
    const inv = (await sampleBackend.getFriendsDirectory()).incomingInvitations.find((i) => i.tripId === trip.id)!;
    await sampleBackend.respondTripInvitation(inv.id, "accept");

    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.saveExpense({
      tripId: trip.id,
      title: "Homestay",
      amountMinor: 200000,
      paidBy: SAMPLE_USERS.maya,
      category: "stay",
      itineraryItemId: null,
      splitMode: "equal",
      spentOn: "2027-07-01",
      shares: [
        { userId: SAMPLE_USERS.maya, shareMinor: 100000 },
        { userId: SAMPLE_USERS.sam, shareMinor: 100000 },
      ],
    });

    const getSamNet = async () => {
      const b = await sampleBackend.getTripBundle(trip.id);
      const balances = computeBalances(
        b.members.map((m) => m.userId),
        b.expenses,
        b.expenseParticipants,
        b.settlements,
      );
      return balances.find((x) => x.userId === SAMPLE_USERS.sam)?.netMinor ?? 0;
    };

    expect(await getSamNet()).toBe(-100000);

    // Maya sends reminder -> succeeds; immediate second reminder is blocked by 24h cooldown.
    await sampleBackend.sendSettlementReminder(trip.id, SAMPLE_USERS.sam, 100000);
    await expect(sampleBackend.sendSettlementReminder(trip.id, SAMPLE_USERS.sam, 100000)).rejects.toThrow(/24 hours/i);

    // Sam marks "I've paid" via UPI with UTR -> pending, balance unchanged!
    await asUser(SAMPLE_USERS.sam);
    await sampleBackend.recordSettlement({
      tripId: trip.id,
      fromUser: SAMPLE_USERS.sam,
      toUser: SAMPLE_USERS.maya,
      amountMinor: 100000,
      method: "upi",
      upiRef: "432198765432",
    });
    expect(await getSamNet()).toBe(-100000);

    // Payer cannot confirm own payment.
    let bundle = await sampleBackend.getTripBundle(trip.id);
    const pendingUpi = bundle.settlements[0]!;
    expect(pendingUpi.status).toBe("pending");
    await expect(sampleBackend.respondSettlement(pendingUpi.id, "confirm")).rejects.toThrow(/receiver/i);

    // Receiver rejects with reason -> balance stays -100000.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.respondSettlement(pendingUpi.id, "reject", "Not received in GPay yet");
    expect(await getSamNet()).toBe(-100000);

    // Sam marks "Paid in cash" -> pending until confirmed.
    await asUser(SAMPLE_USERS.sam);
    await sampleBackend.recordSettlement({
      tripId: trip.id,
      fromUser: SAMPLE_USERS.sam,
      toUser: SAMPLE_USERS.maya,
      amountMinor: 100000,
      method: "cash",
    });
    expect(await getSamNet()).toBe(-100000);

    // Receiver confirms cash payment -> NOW balance becomes 0!
    bundle = await sampleBackend.getTripBundle(trip.id);
    const pendingCash = bundle.settlements.find((s) => s.method === "cash")!;
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.respondSettlement(pendingCash.id, "confirm");
    expect(await getSamNet()).toBe(0);
  });

  it("allows only the creator who split an expense to edit or delete it", async () => {
    await asUser(SAMPLE_USERS.maya);
    const trip = await sampleBackend.createTrip({
      name: "Varkala Trip",
      destinationName: "Varkala, Kerala",
      destinationLat: 8.7379,
      destinationLng: 76.7163,
      timezone: "Asia/Kolkata",
      startDate: "2027-08-01",
      endDate: "2027-08-03",
      currency: "INR",
      approvalThreshold: 0.5,
      cover: "sky",
    });

    await sampleBackend.inviteFriendToTrip(trip.id, SAMPLE_USERS.sam);
    await asUser(SAMPLE_USERS.sam);
    const inv = (await sampleBackend.getFriendsDirectory()).incomingInvitations.find((i) => i.tripId === trip.id)!;
    await sampleBackend.respondTripInvitation(inv.id, "accept");

    // Sam creates and splits an expense.
    await sampleBackend.saveExpense({
      tripId: trip.id,
      title: "Surf rental",
      amountMinor: 120000,
      paidBy: SAMPLE_USERS.sam,
      category: "activity",
      itineraryItemId: null,
      splitMode: "equal",
      spentOn: "2027-08-01",
      shares: [
        { userId: SAMPLE_USERS.sam, shareMinor: 60000 },
        { userId: SAMPLE_USERS.maya, shareMinor: 60000 },
      ],
    });
    const exp = (await sampleBackend.getTripBundle(trip.id)).expenses[0]!;

    // Even trip owner (Maya) cannot edit or delete Sam's expense.
    await asUser(SAMPLE_USERS.maya);
    await expect(
      sampleBackend.saveExpense({
        id: exp.id,
        tripId: trip.id,
        title: "Tampered",
        amountMinor: 120000,
        paidBy: SAMPLE_USERS.sam,
        category: "activity",
        itineraryItemId: null,
        splitMode: "equal",
        spentOn: "2027-08-01",
        shares: [
          { userId: SAMPLE_USERS.sam, shareMinor: 60000 },
          { userId: SAMPLE_USERS.maya, shareMinor: 60000 },
        ],
      }),
    ).rejects.toThrow(/only the person who added this expense/i);
    await expect(sampleBackend.deleteExpense(exp.id)).rejects.toThrow(/only the person who added this expense/i);

    // Sam (the creator) CAN edit and delete it.
    await asUser(SAMPLE_USERS.sam);
    await sampleBackend.saveExpense({
      id: exp.id,
      tripId: trip.id,
      title: "Surf rental (2 boards)",
      amountMinor: 120000,
      paidBy: SAMPLE_USERS.sam,
      category: "activity",
      itineraryItemId: null,
      splitMode: "equal",
      spentOn: "2027-08-01",
      shares: [
        { userId: SAMPLE_USERS.sam, shareMinor: 60000 },
        { userId: SAMPLE_USERS.maya, shareMinor: 60000 },
      ],
    });
    await sampleBackend.deleteExpense(exp.id);
    expect((await sampleBackend.getTripBundle(trip.id)).expenses).toHaveLength(0);
  });
});
