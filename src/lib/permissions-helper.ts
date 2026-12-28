"use client";

export type DevicePermissionState = "granted" | "prompt" | "denied" | "unsupported";

/** Queries browser permission status cleanly without triggering a native popup. */
export async function queryPermissionState(
  name: "camera" | "geolocation",
): Promise<DevicePermissionState> {
  if (typeof navigator === "undefined") return "unsupported";
  if (name === "camera" && !navigator.mediaDevices?.getUserMedia) return "unsupported";
  if (name === "geolocation" && !navigator.geolocation) return "unsupported";

  if (!navigator.permissions?.query) return "prompt";
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    if (status.state === "granted" || status.state === "denied" || status.state === "prompt") {
      return status.state;
    }
    return "prompt";
  } catch {
    return "prompt";
  }
}

export function permissionRecoveryHint(kind: "camera" | "geolocation"): string {
  const label = kind === "camera" ? "Camera" : "Location";
  return `Tap the lock/site-settings icon in your browser bar (or Android App settings → Permissions → ${label}), switch it to Allow, then try again.`;
}
