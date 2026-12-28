/**
 * Optional, local-first Travel Passport stamps.
 * Stored per (tripId, userId) in localStorage — no DB migration required.
 * Location verification is strictly opt-in on user tap.
 */

export interface PassportStamp {
  itemId: string;
  stopTitle: string;
  city: string;
  checkedInAt: string; // ISO
  verifiedByLocation: boolean;
  distanceKm: number | null;
  rotationDeg: number; // playful tilt -9..+9 deg
}

function storageKey(tripId: string, userId: string): string {
  return `quorum-passport-v1:${tripId}:${userId}`;
}

export function readPassportStamps(tripId: string, userId: string): PassportStamp[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey(tripId, userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PassportStamp[]) : [];
  } catch {
    return [];
  }
}

function writePassportStamps(tripId: string, userId: string, stamps: PassportStamp[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(tripId, userId), JSON.stringify(stamps));
    window.dispatchEvent(new CustomEvent("quorum-passport-updated", { detail: { tripId, userId } }));
  } catch {
    /* ignore storage quota or private-mode errors */
  }
}

function deterministicTilt(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) >>> 0;
  return (h % 17) - 8; // -8 to +8 deg
}

export function stampPassportStop(
  tripId: string,
  userId: string,
  input: {
    itemId: string;
    stopTitle: string;
    city: string;
    verifiedByLocation: boolean;
    distanceKm?: number | null;
  },
): PassportStamp[] {
  const current = readPassportStamps(tripId, userId);
  const existingIdx = current.findIndex((s) => s.itemId === input.itemId);
  const stamp: PassportStamp = {
    itemId: input.itemId,
    stopTitle: input.stopTitle,
    city: input.city,
    checkedInAt: new Date().toISOString(),
    verifiedByLocation: input.verifiedByLocation,
    distanceKm: input.distanceKm ?? null,
    rotationDeg: deterministicTilt(input.itemId),
  };
  const next =
    existingIdx >= 0
      ? current.map((s, i) => (i === existingIdx ? stamp : s))
      : [stamp, ...current];
  writePassportStamps(tripId, userId, next);
  return next;
}

export function removePassportStamp(tripId: string, userId: string, itemId: string): PassportStamp[] {
  const next = readPassportStamps(tripId, userId).filter((s) => s.itemId !== itemId);
  writePassportStamps(tripId, userId, next);
  return next;
}

/** Haversine great-circle distance in km between two lat/lng points. */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function requestCurrentLocation(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Location isn’t available on this device."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              "Location is blocked. Enable Location in your browser site settings (or Android App settings → Permissions) and try again.",
            ),
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          reject(new Error("Location signal isn’t available right now. Check GPS and try again."));
        } else {
          reject(new Error("Couldn’t read your location right now. Please try again."));
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60_000 },
    );
  });
}
