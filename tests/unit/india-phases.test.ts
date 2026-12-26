import { describe, expect, it, beforeEach } from "vitest";
import { formatMoney } from "@/lib/domain/money";
import { formatDateDMY, DEFAULT_TIMEZONE } from "@/lib/domain/time";
import { extractJoinCodeFromQr } from "@/lib/join-code";
import {
  loadChatSnapshot,
  sendChatMessage,
  togglePinChatMessage,
  deleteChatMessage,
  updateChatSettings,
} from "@/lib/chat-store";

describe("India defaults & QR parsing", () => {
  it("formats INR using en-IN lakh grouping and DD/MM/YYYY dates in Asia/Kolkata", () => {
    expect(formatMoney(12500000)).toBe("₹1,25,000.00");
    expect(formatMoney(50000, "INR", { withDecimals: false })).toBe("₹500");
    expect(formatDateDMY("2027-01-09")).toBe("09/01/2027");
    expect(DEFAULT_TIMEZONE).toBe("Asia/Kolkata");
  });

  it("extracts valid 8-char join codes from URLs and raw QR text", () => {
    expect(extractJoinCodeFromQr("https://tripplanner-one-wheat.vercel.app/join/ABCD2345")).toBe("ABCD2345");
    expect(extractJoinCodeFromQr("https://tripplanner-one-wheat.vercel.app/join?code=WXYZ6789")).toBe("WXYZ6789");
    expect(extractJoinCodeFromQr("abcd-2345")).toBe("ABCD2345");
    expect(extractJoinCodeFromQr("https://example.com/random")).toBeNull();
  });
});

describe("Trip chat local/offline store", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("supports sending, enforcing max 3 pinned messages, admin settings, and deletion", async () => {
    const tripId = "trip-chat-test-1";
    const m1 = await sendChatMessage({ tripId, mode: "local", senderId: "u1", body: "Meet at gate 2" });
    const m2 = await sendChatMessage({ tripId, mode: "local", senderId: "u1", body: "Bring sunscreen" });
    const m3 = await sendChatMessage({ tripId, mode: "local", senderId: "u2", body: "Tickets in vault" });
    const m4 = await sendChatMessage({ tripId, mode: "local", senderId: "u2", body: "Cab at 7 AM" });

    await togglePinChatMessage({ tripId, mode: "local", messageId: m1.id, pinned: true });
    await togglePinChatMessage({ tripId, mode: "local", messageId: m2.id, pinned: true });
    await togglePinChatMessage({ tripId, mode: "local", messageId: m3.id, pinned: true });
    await expect(
      togglePinChatMessage({ tripId, mode: "local", messageId: m4.id, pinned: true }),
    ).rejects.toThrow(/up to 3 messages/i);

    await updateChatSettings({ tripId, mode: "local", userId: "u1", patch: { adminOnly: true } });
    await deleteChatMessage({ tripId, mode: "local", messageId: m1.id, userId: "u1" });

    const snap = await loadChatSnapshot({ tripId, isSample: true, userId: "u2" });
    expect(snap.settings.adminOnly).toBe(true);
    expect(snap.pinned).toHaveLength(2);
    expect(snap.messages.find((m) => m.id === m1.id)?.deletedAt).toBeTruthy();
  });
});
