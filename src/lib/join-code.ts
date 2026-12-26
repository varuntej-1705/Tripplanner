/**
 * Shared helpers for 8-character trip room join codes.
 * Uses a 32-character unambiguous uppercase alphabet (no 0/O/1/I)
 * so modulo 32 indexing is unbiased and codes are easy to read aloud.
 */

export const JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const JOIN_CODE_LENGTH = 8;
export const JOIN_CODE_REGEX = /^[A-HJ-NP-Z2-9]{8}$/;

export function normalizeJoinCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, JOIN_CODE_LENGTH);
}

export function isValidJoinCode(raw: string): boolean {
  return JOIN_CODE_REGEX.test(raw.trim().toUpperCase());
}

export function generateJoinCode(): string {
  const bytes = new Uint8Array(JOIN_CODE_LENGTH);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = "";
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
    code += JOIN_CODE_ALPHABET[bytes[i]! % 32];
  }
  return code;
}

export function formatJoinCode(code: string): string {
  const clean = normalizeJoinCode(code);
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

export function buildJoinLink(origin: string, code: string): string {
  const base = origin.replace(/\/+$/, "");
  return `${base}/join/${encodeURIComponent(normalizeJoinCode(code))}`;
}

export function buildWhatsAppShareUrl(opts: { tripName: string; code: string; link: string }): string {
  const text = `Join my trip "${opts.tripName}" on Quorum!\nCode: ${opts.code}\nLink: ${opts.link}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Extracts a valid 8-char Quorum join code from a scanned QR URL or raw code string. */
export function extractJoinCodeFromQr(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Try parsing as a URL (e.g. https://.../join/ABCD2345 or .../join?code=ABCD2345)
  try {
    const parsed = new URL(trimmed);
    const paramCode = parsed.searchParams.get("code");
    if (paramCode) {
      const normalized = normalizeJoinCode(paramCode);
      if (isValidJoinCode(normalized)) return normalized;
    }
    const parts = parsed.pathname.split("/").filter(Boolean);
    const joinIdx = parts.findIndex((p) => p.toLowerCase() === "join");
    if (joinIdx >= 0 && parts[joinIdx + 1]) {
      const normalized = normalizeJoinCode(decodeURIComponent(parts[joinIdx + 1]!));
      if (isValidJoinCode(normalized)) return normalized;
    }
    return null;
  } catch {
    /* not a full URL — try raw code below */
  }

  // Raw code like "ABCD2345" or "ABCD-2345"
  const normalized = normalizeJoinCode(trimmed);
  if (isValidJoinCode(normalized)) return normalized;

  // Last resort: find an 8-char token inside text
  const match = trimmed.toUpperCase().match(/\b[A-HJ-NP-Z2-9]{8}\b/);
  return match ? match[0] : null;
}
