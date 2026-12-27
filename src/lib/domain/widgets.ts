import {
  ACCENT_KEYS,
  CARTOON_LOOKS,
  type CartoonLook,
  type MemberAvatar,
  type Profile,
  type WidgetKey,
} from "@/lib/data/types";

export interface CartoonPalette {
  /** Main outfit / accent colour. */
  bg: string;
  /** Text/icon colour that reads on top of `bg`. */
  fg: string;
  /** Soft pastel backdrop for the avatar bubble. */
  soft: string;
}

/** Fixed SVG-safe palette (independent of light/dark theme variables). */
export const CARTOON_PALETTE: Record<string, CartoonPalette> = {
  persimmon: { bg: "#15803d", fg: "#ffffff", soft: "#dcfce7" },
  cobalt: { bg: "#9280e3", fg: "#1c1433", soft: "#ede9fe" },
  lime: { bg: "#a3e635", fg: "#1a2e05", soft: "#ecfccb" },
  sky: { bg: "#f7a6c0", fg: "#3b0a1f", soft: "#fce7f3" },
  sun: { bg: "#fdd775", fg: "#3b2a00", soft: "#fef3c7" },
  ink: { bg: "#34343f", fg: "#ffffff", soft: "#e5e7eb" },
};

export const COLOR_KEYS = ACCENT_KEYS;

export function paletteFor(color: string | null | undefined): CartoonPalette {
  return CARTOON_PALETTE[color ?? ""] ?? CARTOON_PALETTE.persimmon;
}

export function isCartoonLook(value: unknown): value is CartoonLook {
  return typeof value === "string" && (CARTOON_LOOKS as readonly string[]).includes(value);
}

/** Deterministically picks a friendly default character for a member. */
export function defaultLookForUser(userId: string): CartoonLook {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return CARTOON_LOOKS[hash % CARTOON_LOOKS.length];
}

export interface ResolvedRider {
  look: CartoonLook;
  color: string;
}

/** Resolves the rider shown for a member: saved choice first, then profile accent & deterministic look. */
export function resolveRider(
  userId: string,
  profile: Pick<Profile, "accent"> | undefined,
  saved: MemberAvatar | undefined,
): ResolvedRider {
  const look = saved && isCartoonLook(saved.look) ? saved.look : defaultLookForUser(userId);
  const profileAccent =
    profile?.accent && (COLOR_KEYS as readonly string[]).includes(profile.accent) ? profile.accent : null;
  const savedColor = saved?.color && saved.color in CARTOON_PALETTE ? saved.color : null;
  return { look, color: savedColor ?? profileAccent ?? "persimmon" };
}

/** Reads a widget's hidden preference for the current user from a bundle's widgetPrefs. */
export function isWidgetHidden(
  prefs: Array<{ widget: WidgetKey | string; hidden: boolean }> | undefined,
  widget: WidgetKey,
): boolean {
  return Boolean(prefs?.find((p) => p.widget === widget)?.hidden);
}
