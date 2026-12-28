"use client";

import * as React from "react";
import { Camera, MapPin, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { permissionRecoveryHint, type DevicePermissionState } from "@/lib/permissions-helper";
import { cn } from "@/lib/utils";

/** Clear, plain-language prompt card shown when a feature needs camera or location access. */
export function PermissionPromptCard({
  kind,
  state,
  title,
  description,
  onAllow,
  busy = false,
  className,
}: {
  kind: "camera" | "geolocation";
  state: DevicePermissionState;
  title?: string;
  description?: string;
  onAllow: () => void;
  busy?: boolean;
  className?: string;
}) {
  const isCamera = kind === "camera";
  const Icon = isCamera ? Camera : MapPin;
  const denied = state === "denied";
  const unsupported = state === "unsupported";

  const heading =
    title ??
    (denied
      ? `${isCamera ? "Camera" : "Location"} access is blocked`
      : unsupported
        ? `${isCamera ? "Camera" : "Location"} isn’t available here`
        : `Allow ${isCamera ? "camera" : "location"} access`);

  const body =
    description ??
    (denied
      ? permissionRecoveryHint(kind)
      : unsupported
        ? isCamera
          ? "Upload a QR screenshot below or enter the 8-character code manually."
          : "Your browser or device doesn’t support location sharing here."
        : isCamera
          ? "Used only while scanning a trip invite QR code. Nothing is recorded or uploaded."
          : "Used only when you tap this action to check distance or find nearby spots.");

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border border-line/70 bg-card/95 px-5 py-6 text-center",
        className,
      )}
    >
      <span
        className={cn(
          "flex size-12 items-center justify-center rounded-2xl",
          denied ? "bg-destructive/12 text-destructive" : "bg-primary/12 text-primary",
        )}
      >
        <Icon className="size-6" aria-hidden />
      </span>

      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">{heading}</p>
        <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">{body}</p>
      </div>

      {!unsupported ? (
        <Button type="button" size="sm" disabled={busy} onClick={onAllow}>
          {denied ? <RotateCcw className="size-3.5" aria-hidden /> : <ShieldCheck className="size-3.5" aria-hidden />}
          {busy ? "Asking…" : denied ? "Try again" : isCamera ? "Enable camera" : "Enable location"}
        </Button>
      ) : null}
    </div>
  );
}
