"use client";

import * as React from "react";
import { Camera, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/feedback";
import { prepareProfileAvatar } from "@/lib/avatar-upload";
import { TRAVEL_BADGES, travelBadgeMeta, type TravelBadge } from "@/lib/data/types";
import { cn } from "@/lib/utils";

/** Compact pastel pill showing a traveller's fun badge tag. */
export function TravelBadgePill({
  badge,
  className,
}: {
  badge?: string | null;
  className?: string;
}) {
  const meta = travelBadgeMeta(badge);
  if (!meta) return null;
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-5",
        meta.tone,
        className,
      )}
    >
      <span aria-hidden>{meta.emoji}</span>
      <span>{meta.label}</span>
    </span>
  );
}

/** Upload/crop/remove profile photo directly on the avatar circle. */
export function AvatarPhotoPicker({
  name,
  accent,
  avatarUrl,
  badge,
  backendKind,
  onChange,
}: {
  name: string;
  accent: string;
  avatarUrl: string | null;
  badge?: TravelBadge | "" | null;
  backendKind: "sample" | "supabase";
  onChange: (nextUrl: string) => void;
}) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = React.useState(false);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const nextUrl = await prepareProfileAvatar(file, backendKind);
      onChange(nextUrl);
      toast.success("Photo ready — tap Save to update your profile");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn’t upload that photo.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex items-center gap-4">
      <div className="relative shrink-0">
        <Avatar name={name || "?"} tone={accent} src={avatarUrl || null} size="xl" />
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          aria-label="Upload profile photo"
          className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-hard-xs transition-transform hover:scale-105 disabled:opacity-60"
        >
          {uploading ? <Spinner className="size-3.5" /> : <Camera className="size-3.5" aria-hidden />}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => void handleFile(e)}
        />
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            <Camera aria-hidden />
            {uploading ? "Processing…" : avatarUrl ? "Change photo" : "Upload photo"}
          </Button>
          {avatarUrl ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={uploading}
              onClick={() => onChange("")}
            >
              <Trash2 aria-hidden /> Remove
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {badge ? (
            <TravelBadgePill badge={badge} />
          ) : (
            <p className="text-xs text-muted-foreground">JPG, PNG or WebP · auto-cropped square</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Entertaining single-choice travel badge selector. Tap again to clear. */
export function TravelBadgePicker({
  value,
  onChange,
}: {
  value: TravelBadge | "";
  onChange: (next: TravelBadge | "") => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold leading-none">
        Traveller badge <span className="font-normal text-muted-foreground">(just for fun)</span>
      </legend>
      <div className="flex flex-wrap gap-2 pt-0.5">
        {TRAVEL_BADGES.map((b) => {
          const active = value === b.id;
          return (
            <button
              key={b.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(active ? "" : b.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-transform hover:-translate-y-0.5",
                active
                  ? cn("border-transparent shadow-hard-xs", b.tone)
                  : "border-line/80 bg-muted/40 text-foreground hover:bg-muted",
              )}
            >
              <span aria-hidden>{b.emoji}</span>
              <span>{b.label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
