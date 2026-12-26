"use client";

import * as React from "react";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { formatDayDate, isValidISODate, todayInTimezone } from "@/lib/domain/time";
import type { RecapPhoto } from "@/lib/data/types";

const MAX_DATA_URL_CHARS = 6_000_000;
const NONE = "__none";

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Couldn’t read that file."));
    reader.readAsDataURL(file);
  });
}

async function decodeImage(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, release: () => bmp.close() };
    } catch {
      // Some browsers can't decode every format with createImageBitmap — fall back to an <img>.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode"));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("This browser couldn’t read that image. Try a JPEG or PNG.");
  }
}

/**
 * Turn a picked image into a compressed JPEG data URL small enough to store
 * (well under the sample store's 6.5M-character cap). Large photos are
 * progressively downscaled; an alpha-less white background keeps PNGs readable.
 */
export async function fileToRecapDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose an image file — JPEG, PNG, WebP, GIF or SVG.");
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error("That image is over 25 MB. Pick a smaller one.");
  }
  // Vector and animated formats can't go through a canvas without losing what makes them special.
  if (file.type === "image/svg+xml" || file.type === "image/gif") {
    const raw = await readAsDataUrl(file);
    if (raw.length <= MAX_DATA_URL_CHARS) return raw;
    throw new Error("That file is too large to store. Try a smaller image.");
  }

  const decoded = await decodeImage(file);
  try {
    let maxDim = 1600;
    let quality = 0.84;
    for (let attempt = 0; attempt < 5; attempt++) {
      const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height));
      const w = Math.max(1, Math.round(decoded.width * scale));
      const h = Math.max(1, Math.round(decoded.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("This browser couldn’t prepare the photo for upload.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(decoded.source, 0, 0, w, h);
      const out = canvas.toDataURL("image/jpeg", quality);
      if (out.startsWith("data:image/") && out.length <= MAX_DATA_URL_CHARS) return out;
      maxDim = Math.round(maxDim * 0.75);
      quality = Math.max(0.55, quality - 0.08);
    }
    throw new Error("That photo is still too large after shrinking. Try cropping it or picking a smaller image.");
  } finally {
    decoded.release();
  }
}

export function PhotoDialog({
  open,
  onOpenChange,
  photo,
  pendingFile,
  onDiscardFile,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Present when editing an existing photo's details. */
  photo?: RecapPhoto | null;
  /** Present when adding: the processed image data URL awaiting details. */
  pendingFile?: { dataUrl: string; fileName: string } | null;
  onDiscardFile?: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onDiscardFile?.();
        onOpenChange(v);
      }}
    >
      {/* Fresh form per opening: edit details for a photo, or describe a freshly picked image. */}
      {open ? (
        <PhotoDialogForm
          key={photo ? `edit:${photo.id}` : "add"}
          photo={photo}
          pendingFile={pendingFile}
          onDiscardFile={onDiscardFile}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function PhotoDialogForm({
  photo,
  pendingFile,
  onDiscardFile,
  onOpenChange,
}: {
  photo?: RecapPhoto | null;
  pendingFile?: { dataUrl: string; fileName: string } | null;
  onDiscardFile?: () => void;
  onOpenChange: (v: boolean) => void;
}) {
  const backend = useBackend();
  const { bundle, tripId } = useTrip();
  const { trip, days, items } = bundle;
  const editing = !!photo;

  const [caption, setCaption] = React.useState(() => photo?.caption ?? "");
  // Adding: default the date to today when we're inside the trip, otherwise the trip start.
  const [takenOn, setTakenOn] = React.useState(() => {
    if (photo) return photo.takenOn ?? "";
    const today = todayInTimezone(trip.timezone);
    return today >= trip.startDate && today <= trip.endDate ? today : trip.startDate;
  });
  const [stopId, setStopId] = React.useState(() => photo?.itineraryItemId ?? NONE);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [preview, setPreview] = React.useState<string | null>(() => (photo ? null : (pendingFile?.dataUrl ?? null)));

  const sortedDays = React.useMemo(() => [...days].sort((a, b) => a.date.localeCompare(b.date)), [days]);
  const stopOptions = React.useMemo(
    () =>
      sortedDays.flatMap((d, di) =>
        items
          .filter((i) => i.dayId === d.id)
          .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
          .map((i) => ({
            id: i.id,
            label: `Day ${di + 1} · ${formatDayDate(d.date)} — ${i.title}${i.status === "cancelled" ? " (cancelled)" : ""}`,
            date: d.date,
          })),
      ),
    [sortedDays, items],
  );

  React.useEffect(() => {
    if (!photo) return;
    let cancelled = false;
    void backend
      .getRecapPhotoUrl(photo.id)
      .then((u) => {
        if (!cancelled) setPreview(u);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [backend, photo]);

  const add = useAction(
    (input: Parameters<typeof backend.addRecapPhoto>[0]) => backend.addRecapPhoto(input),
    {
      success: "Photo added to the recap",
      onSuccess: () => {
        onDiscardFile?.();
        onOpenChange(false);
      },
    },
  );
  const patchPhoto = useAction(
    (id: string, patch: Parameters<typeof backend.updateRecapPhoto>[1]) => backend.updateRecapPhoto(id, patch),
    { success: "Photo details saved", onSuccess: () => onOpenChange(false) },
  );

  const pending = editing ? patchPhoto.pending : add.pending;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const c = caption.trim();
    if (c.length > 140) next.caption = "Keep the caption to 140 characters or fewer.";
    if (takenOn && !isValidISODate(takenOn)) next.takenOn = "Enter a valid date, or leave it empty.";
    if (stopId !== NONE && !items.some((i) => i.id === stopId)) next.stop = "Pick a stop from this trip.";
    if (!editing && !pendingFile?.dataUrl) next.form = "No image was attached. Close this dialog and pick the photo again.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const linked = stopId === NONE ? null : stopId;
    if (editing && photo) {
      await patchPhoto.run(photo.id, {
        caption: c || null,
        takenOn: takenOn || null,
        itineraryItemId: linked,
      });
    } else if (pendingFile) {
      await add.run({
        tripId,
        dataUrl: pendingFile.dataUrl,
        caption: c || null,
        takenOn: takenOn || null,
        itineraryItemId: linked,
      });
    }
  };

  return (
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{editing ? "Photo details" : "Add a photo to the recap"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Update the caption, the day it was taken or which stop it belongs to."
              : "Give it a caption so the memory makes sense in six months. Stored with the trip and shown to every member."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="overflow-hidden rounded-2xl border-2 border-line bg-muted shadow-hard-sm">
            {preview ? (
              <img src={preview} alt={caption ? `Preview: ${caption}` : "Photo preview"} className="max-h-64 w-full object-cover" />
            ) : (
              <div className="flex h-40 items-center justify-center">
                <Spinner className="size-5" />
              </div>
            )}
          </div>
          {!editing && pendingFile ? (
            <p className="truncate font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {pendingFile.fileName}
            </p>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="photo-caption">Caption (optional)</Label>
            <Input
              id="photo-caption"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={140}
              placeholder="e.g. Pastéis de Belém, still warm"
              aria-invalid={!!errors.caption || undefined}
              aria-describedby={errors.caption ? "photo-caption-error" : "photo-caption-hint"}
            />
            {errors.caption ? (
              <FieldError id="photo-caption-error">{errors.caption}</FieldError>
            ) : (
              <FieldHint id="photo-caption-hint">Up to 140 characters. {caption.length}/140</FieldHint>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="photo-date">Taken on (optional)</Label>
              <Input
                id="photo-date"
                type="date"
                value={takenOn}
                onChange={(e) => setTakenOn(e.target.value)}
                aria-invalid={!!errors.takenOn || undefined}
              />
              {errors.takenOn ? <FieldError>{errors.takenOn}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="photo-stop">Linked stop (optional)</Label>
              <Select value={stopId} onValueChange={setStopId}>
                <SelectTrigger id="photo-stop">
                  <SelectValue placeholder="No specific stop" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No specific stop</SelectItem>
                  {stopOptions.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.stop ? <FieldError>{errors.stop}</FieldError> : null}
            </div>
          </div>
          {errors.form ? <FieldError>{errors.form}</FieldError> : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!editing) onDiscardFile?.();
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner className="size-4" /> : null}
              {pending ? "Saving…" : editing ? "Save details" : "Add photo"}
            </Button>
          </DialogFooter>
        </form>
    </DialogContent>
  );
}
