import type { TripBundle } from "@/lib/data/types";
import { idbDelete, idbGet, idbPut } from "./idb";

/**
 * The offline "Today" snapshot: the trip bundle as this user last saw it, saved in
 * IndexedDB on this device. Scoped to the user who saved it so switching identities
 * on a shared device can never surface someone else's private bookings.
 */

export interface OfflineSnapshot {
  userId: string;
  savedAt: string;
  bundle: TripBundle;
}

const keyFor = (tripId: string) => `today:${tripId}`;

export function saveTodaySnapshot(tripId: string, userId: string, bundle: TripBundle): Promise<boolean> {
  return idbPut("snapshots", keyFor(tripId), { userId, savedAt: new Date().toISOString(), bundle } satisfies OfflineSnapshot);
}

export async function loadTodaySnapshot(tripId: string): Promise<OfflineSnapshot | undefined> {
  return idbGet<OfflineSnapshot>("snapshots", keyFor(tripId));
}

export async function clearTodaySnapshot(tripId: string): Promise<void> {
  await idbDelete("snapshots", keyFor(tripId));
}
