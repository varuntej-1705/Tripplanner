import { beforeEach, describe, expect, it } from "vitest";
import { sampleBackend } from "@/lib/data/sample/backend";
import { DEMO_TRIP_ID, SAMPLE_USERS } from "@/lib/data/sample/seed";
import { isValidJoinCode } from "@/lib/join-code";

async function asUser(userId: string) {
  await sampleBackend.signInAs(userId);
}

describe("Trip rooms, join codes & saved friends", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("creates a trip with the creator as admin and a unique 8-char join code", async () => {
    await asUser(SAMPLE_USERS.maya);
    const tripA = await sampleBackend.createTrip({
      name: "Jaipur Weekend",
      destinationName: "Jaipur, Rajasthan",
      destinationLat: 26.9124,
      destinationLng: 75.7873,
      timezone: "Asia/Kolkata",
      startDate: "2027-02-10",
      endDate: "2027-02-13",
      currency: "INR",
      approvalThreshold: 0.5,
      cover: "persimmon",
    });
    const tripB = await sampleBackend.createTrip({
      name: "Goa Break",
      destinationName: "Panaji, Goa",
      destinationLat: 15.4909,
      destinationLng: 73.8278,
      timezone: "Asia/Kolkata",
      startDate: "2027-03-01",
      endDate: "2027-03-04",
      currency: "INR",
      approvalThreshold: 0.5,
      cover: "sky",
    });

    const bundleA = await sampleBackend.getTripBundle(tripA.id);
    const myMember = bundleA.members.find((m) => m.userId === SAMPLE_USERS.maya);
    expect(myMember?.role).toBe("owner");

    const codeA = await sampleBackend.getTripJoinCode(tripA.id);
    const codeB = await sampleBackend.getTripJoinCode(tripB.id);
    expect(isValidJoinCode(codeA.code)).toBe(true);
    expect(isValidJoinCode(codeB.code)).toBe(true);
    expect(codeA.code).not.toBe(codeB.code);
    expect(codeA.enabled).toBe(true);

    // Non-admin / non-member cannot view, regenerate, or disable the code.
    await asUser(SAMPLE_USERS.priya);
    await expect(sampleBackend.getTripJoinCode(tripA.id)).rejects.toThrow(/not a member|owner|admin/i);
    await expect(sampleBackend.regenerateJoinCode(tripA.id)).rejects.toThrow(/not a member|owner|admin/i);
    await expect(sampleBackend.setJoinCodeEnabled(tripA.id, false)).rejects.toThrow(/not a member|owner|admin/i);
  });

  it("handles wrong codes, rate limiting, duplicate requests, approval, duplicate join, removal, disable & regenerate", async () => {
    await asUser(SAMPLE_USERS.maya);
    const trip = await sampleBackend.createTrip({
      name: "Hampi Heritage",
      destinationName: "Hampi, Karnataka",
      destinationLat: 15.335,
      destinationLng: 76.46,
      timezone: "Asia/Kolkata",
      startDate: "2027-04-10",
      endDate: "2027-04-12",
      currency: "INR",
      approvalThreshold: 0.5,
      cover: "sun",
    });
    const initialCode = (await sampleBackend.getTripJoinCode(trip.id)).code;

    // Account 2 (priya): 5 wrong attempts trigger rate limit lock, even for the valid code.
    await asUser(SAMPLE_USERS.priya);
    for (let i = 0; i < 5; i++) {
      await expect(sampleBackend.requestJoinByCode("ZZZZ2345")).rejects.toThrow(/Invalid or disabled/i);
    }
    await expect(sampleBackend.requestJoinByCode(initialCode)).rejects.toThrow(/Too many wrong attempts/i);

    // Account 3 (tomas): valid code creates pending request; duplicate request blocked.
    await asUser(SAMPLE_USERS.tomas);
    const reqRes = await sampleBackend.requestJoinByCode(initialCode.toLowerCase());
    expect(reqRes.status).toBe("requested");
    expect(reqRes.tripId).toBe(trip.id);
    await expect(sampleBackend.requestJoinByCode(initialCode)).rejects.toThrow(/pending request/i);

    // Non-member cannot approve.
    await asUser(SAMPLE_USERS.sam);
    await expect(sampleBackend.reviewJoinRequest(reqRes.requestId!, "approve")).rejects.toThrow(/not a member|owner|admin/i);

    // Non-admin trip member (sam after joining via invite) also cannot approve or manage join code.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.inviteFriendToTrip(trip.id, SAMPLE_USERS.sam);
    await asUser(SAMPLE_USERS.sam);
    const samInv = (await sampleBackend.getFriendsDirectory()).incomingInvitations.find((i) => i.tripId === trip.id)!;
    await sampleBackend.respondTripInvitation(samInv.id, "accept");
    await expect(sampleBackend.reviewJoinRequest(reqRes.requestId!, "approve")).rejects.toThrow(/owner|admin/i);
    await expect(sampleBackend.getTripJoinCode(trip.id)).rejects.toThrow(/owner|admin/i);

    // Admin (maya) sees request and approves it.
    await asUser(SAMPLE_USERS.maya);
    const pending = await sampleBackend.listJoinRequests(trip.id);
    expect(pending.map((r) => r.userId)).toContain(SAMPLE_USERS.tomas);
    await sampleBackend.reviewJoinRequest(reqRes.requestId!, "approve");
    expect(await sampleBackend.listJoinRequests(trip.id)).toHaveLength(0);

    // Duplicate join returns already_member without duplicating member row.
    await asUser(SAMPLE_USERS.tomas);
    const dupRes = await sampleBackend.requestJoinByCode(initialCode);
    expect(dupRes.status).toBe("already_member");
    const bundleAfterJoin = await sampleBackend.getTripBundle(trip.id);
    expect(bundleAfterJoin.members.filter((m) => m.userId === SAMPLE_USERS.tomas)).toHaveLength(1);

    // Removal immediately revokes access.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.removeMember(trip.id, SAMPLE_USERS.tomas);
    await asUser(SAMPLE_USERS.tomas);
    await expect(sampleBackend.getTripBundle(trip.id)).rejects.toThrow(/not a member/i);

    // Disabled code rejects new join requests.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.setJoinCodeEnabled(trip.id, false);
    await asUser(SAMPLE_USERS.tomas);
    await expect(sampleBackend.requestJoinByCode(initialCode)).rejects.toThrow(/Invalid or disabled/i);

    // Regenerating replaces old code with a fresh working code.
    await asUser(SAMPLE_USERS.maya);
    const rotated = await sampleBackend.regenerateJoinCode(trip.id);
    expect(rotated.code).not.toBe(initialCode);
    expect(rotated.enabled).toBe(true);
    await asUser(SAMPLE_USERS.tomas);
    await expect(sampleBackend.requestJoinByCode(initialCode)).rejects.toThrow(/Invalid or disabled/i);
    const rejoinReq = await sampleBackend.requestJoinByCode(rotated.code);
    expect(rejoinReq.status).toBe("requested");
  });

  it("enforces shared-trip friend requests, mutual acceptance, phone privacy, invite-from-friends, re-invite & profile edit/delete", async () => {
    // Maya removes Tomas from the seeded demo trip so they no longer share any trip.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.removeMember(DEMO_TRIP_ID, SAMPLE_USERS.tomas);

    // Cannot send friend request when users do not share a trip.
    await expect(sampleBackend.sendFriendRequest(SAMPLE_USERS.tomas)).rejects.toThrow(/same trip/i);

    // Maya creates a new trip and invites saved friend Sam (Sam is NOT auto-added).
    const trip = await sampleBackend.createTrip({
      name: "Munnar Hills",
      destinationName: "Munnar, Kerala",
      destinationLat: 10.0889,
      destinationLng: 77.0595,
      timezone: "Asia/Kolkata",
      startDate: "2027-05-01",
      endDate: "2027-05-04",
      currency: "INR",
      approvalThreshold: 0.5,
      cover: "lime",
    });
    await sampleBackend.inviteFriendToTrip(trip.id, SAMPLE_USERS.sam);
    expect((await sampleBackend.getTripBundle(trip.id)).members.map((m) => m.userId)).toEqual([SAMPLE_USERS.maya]);

    // Sam accepts the invitation.
    await asUser(SAMPLE_USERS.sam);
    const samDir = await sampleBackend.getFriendsDirectory();
    const invite = samDir.incomingInvitations.find((i) => i.tripId === trip.id);
    expect(invite).toBeDefined();
    await sampleBackend.respondTripInvitation(invite!.id, "accept");
    expect((await sampleBackend.getTripBundle(trip.id)).members.map((m) => m.userId)).toContain(SAMPLE_USERS.sam);

    // Maya removes Sam, then re-invites Sam cleanly; Sam declines.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.removeMember(trip.id, SAMPLE_USERS.sam);
    await sampleBackend.inviteFriendToTrip(trip.id, SAMPLE_USERS.sam);
    await asUser(SAMPLE_USERS.sam);
    const samDir2 = await sampleBackend.getFriendsDirectory();
    const reInvite = samDir2.incomingInvitations.find((i) => i.tripId === trip.id);
    expect(reInvite).toBeDefined();
    await sampleBackend.respondTripInvitation(reInvite!.id, "decline");
    await expect(sampleBackend.getTripBundle(trip.id)).rejects.toThrow(/not a member/i);

    // Maya & Priya share the demo trip: send friend request, verify not saved until accepted.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.sendFriendRequest(SAMPLE_USERS.priya);
    let mayaDir = await sampleBackend.getFriendsDirectory();
    expect(mayaDir.friends.some((f) => f.userId === SAMPLE_USERS.priya)).toBe(false);
    expect(mayaDir.outgoingRequests.some((r) => r.addresseeId === SAMPLE_USERS.priya)).toBe(true);

    // Sender cannot accept own request.
    const pendingReq = mayaDir.outgoingRequests.find((r) => r.addresseeId === SAMPLE_USERS.priya)!;
    await expect(sampleBackend.respondFriendRequest(pendingReq.id, "accept")).rejects.toThrow(/recipient/i);

    // Priya accepts; phone privacy stays hidden while showPhone = false.
    await asUser(SAMPLE_USERS.priya);
    await sampleBackend.respondFriendRequest(pendingReq.id, "accept");
    let priyaDir = await sampleBackend.getFriendsDirectory();
    const mayaCardHidden = priyaDir.friends.find((f) => f.userId === SAMPLE_USERS.maya)!;
    expect(mayaCardHidden.sharedTrips.some((t) => t.id === DEMO_TRIP_ID)).toBe(true);
    expect(mayaCardHidden.phoneNumber).toBeNull();

    // Maya updates profile and opts in to showing phone number; Priya now sees it.
    await asUser(SAMPLE_USERS.maya);
    const updated = await sampleBackend.saveMyProfile({
      homeCity: "Pune",
      foodPreference: "veg",
      travelInterests: ["Mountains", "Photography"],
      phoneNumber: "+91 98765 00001",
      showPhone: true,
    });
    expect(updated.homeCity).toBe("Pune");
    expect(updated.foodPreference).toBe("veg");
    expect(updated.showPhone).toBe(true);

    await asUser(SAMPLE_USERS.priya);
    priyaDir = await sampleBackend.getFriendsDirectory();
    expect(priyaDir.friends.find((f) => f.userId === SAMPLE_USERS.maya)?.phoneNumber).toBe("+91 98765 00001");

    // Maya hides phone number again -> hidden immediately.
    await asUser(SAMPLE_USERS.maya);
    await sampleBackend.saveMyProfile({ showPhone: false });
    await asUser(SAMPLE_USERS.priya);
    priyaDir = await sampleBackend.getFriendsDirectory();
    expect(priyaDir.friends.find((f) => f.userId === SAMPLE_USERS.maya)?.phoneNumber).toBeNull();

    // Removing friend clears both sides.
    await asUser(SAMPLE_USERS.maya);
    mayaDir = await sampleBackend.getFriendsDirectory();
    const priyaFriend = mayaDir.friends.find((f) => f.userId === SAMPLE_USERS.priya)!;
    await sampleBackend.respondFriendRequest(priyaFriend.friendshipId, "remove");
    expect((await sampleBackend.getFriendsDirectory()).friends.some((f) => f.userId === SAMPLE_USERS.priya)).toBe(false);

    // Profile deletion blocked for sole trip admin; allowed for non-admin.
    await expect(sampleBackend.deleteMyProfile()).rejects.toThrow(/only admin/i);
    await asUser(SAMPLE_USERS.jules);
    await sampleBackend.deleteMyProfile();
    expect(await sampleBackend.getCurrentUser()).toBeNull();
  });
});
