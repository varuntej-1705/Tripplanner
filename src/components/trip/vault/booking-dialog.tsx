"use client";

import * as React from "react";
import { EyeOff, Lock, Trash2, Users } from "lucide-react";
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
import { FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { localInputToISO, toLocalInputValue } from "@/lib/domain/time";
import { BOOKING_KIND_LABELS, type Booking, type BookingKind } from "@/lib/data/types";
import { cn } from "@/lib/utils";

const KINDS: BookingKind[] = ["flight", "train", "bus", "ferry", "stay", "car", "restaurant", "ticket", "other"];

export function BookingDialog({
  open,
  onOpenChange,
  booking,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  booking?: Booking | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Fresh form per opening: a blank booking, or the one being edited. */}
      {open ? (
        <BookingDialogForm key={booking ? `edit:${booking.id}` : "new"} booking={booking} onOpenChange={onOpenChange} />
      ) : null}
    </Dialog>
  );
}

function BookingDialogForm({
  booking,
  onOpenChange,
}: {
  booking?: Booking | null;
  onOpenChange: (v: boolean) => void;
}) {
  const backend = useBackend();
  const { bundle, tripId } = useTrip();
  const { trip } = bundle;
  const editing = !!booking;

  const [kind, setKind] = React.useState<BookingKind>(() => booking?.kind ?? "flight");
  const [title, setTitle] = React.useState(() => booking?.title ?? "");
  const [provider, setProvider] = React.useState(() => booking?.provider ?? "");
  const [code, setCode] = React.useState(() => booking?.confirmationCode ?? "");
  const [visibility, setVisibility] = React.useState<"group" | "private">(() => booking?.visibility ?? "group");
  const [startsAt, setStartsAt] = React.useState(() =>
    booking ? toLocalInputValue(booking.startsAt, trip.timezone) : "",
  );
  const [endsAt, setEndsAt] = React.useState(() => (booking ? toLocalInputValue(booking.endsAt, trip.timezone) : ""));
  const [address, setAddress] = React.useState(() => booking?.address ?? "");
  const [lat, setLat] = React.useState(() => (booking && booking.lat !== null ? String(booking.lat) : ""));
  const [lng, setLng] = React.useState(() => (booking && booking.lng !== null ? String(booking.lng) : ""));
  const [notes, setNotes] = React.useState(() => booking?.notes ?? "");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const save = useAction(
    (input: Parameters<typeof backend.saveBooking>[0]) => backend.saveBooking(input),
    {
      success: editing ? "Booking updated" : "Booking saved to the vault",
      onSuccess: () => onOpenChange(false),
    },
  );
  const remove = useAction(() => backend.deleteBooking(booking!.id), {
    success: "Booking deleted",
    onSuccess: () => onOpenChange(false),
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const trimmed = title.trim();
    if (trimmed.length < 2) next.title = "Give this booking a clear title (at least 2 characters).";
    else if (trimmed.length > 120) next.title = "Keep the title to 120 characters or fewer.";
    if (provider.trim().length > 120) next.provider = "Keep the provider to 120 characters or fewer.";
    if (code.trim().length > 60) next.code = "Keep the confirmation code to 60 characters or fewer.";
    if (address.trim().length > 200) next.address = "Keep the address to 200 characters or fewer.";
    if (notes.trim().length > 600) next.notes = "Keep notes to 600 characters or fewer.";
    const startIso = startsAt ? localInputToISO(startsAt, trip.timezone) : null;
    const endIso = endsAt ? localInputToISO(endsAt, trip.timezone) : null;
    if (startsAt && !startIso) next.startsAt = "Enter a valid start date and time.";
    if (endsAt && !endIso) next.endsAt = "Enter a valid end date and time.";
    if (startIso && endIso && new Date(endIso).getTime() < new Date(startIso).getTime()) {
      next.endsAt = "The end must be after the start.";
    }
    const hasLat = lat.trim() !== "";
    const hasLng = lng.trim() !== "";
    let latNum: number | null = null;
    let lngNum: number | null = null;
    if (hasLat !== hasLng) {
      next.lat = "Enter both latitude and longitude, or neither.";
      next.lng = "Enter both latitude and longitude, or neither.";
    } else if (hasLat && hasLng) {
      latNum = Number(lat);
      lngNum = Number(lng);
      if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) next.lat = "Latitude must be between −90 and 90.";
      if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) next.lng = "Longitude must be between −180 and 180.";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await save.run({
      id: booking?.id,
      tripId,
      kind,
      title: trimmed,
      provider: provider.trim() || null,
      confirmationCode: code.trim() || null,
      visibility,
      startsAt: startIso,
      endsAt: endIso,
      address: address.trim() || null,
      lat: latNum,
      lng: lngNum,
      notes: notes.trim() || null,
    });
  };

  return (
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{editing ? "Edit booking" : "Add a booking"}</DialogTitle>
          <DialogDescription>
            Flights, stays, restaurants, tickets — anything with a confirmation. Keep it in the group vault, or make it private so only you can see it.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-[0.8fr_1.6fr]">
            <div className="space-y-1.5">
              <Label htmlFor="bk-kind">Type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as BookingKind)}>
                <SelectTrigger id="bk-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {BOOKING_KIND_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bk-title">Title</Label>
              <Input
                id="bk-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="e.g. Flight TP1351 · London → Lisbon"
                aria-invalid={!!errors.title || undefined}
                aria-describedby={errors.title ? "bk-title-error" : undefined}
              />
              {errors.title ? <FieldError id="bk-title-error">{errors.title}</FieldError> : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bk-provider">Provider (optional)</Label>
              <Input id="bk-provider" value={provider} onChange={(e) => setProvider(e.target.value)} maxLength={120} placeholder="TAP Air Portugal" aria-invalid={!!errors.provider || undefined} />
              {errors.provider ? <FieldError>{errors.provider}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bk-code">Confirmation code (optional)</Label>
              <Input
                id="bk-code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                maxLength={60}
                placeholder="K7XQ2M"
                className="font-mono uppercase tracking-wider"
                aria-invalid={!!errors.code || undefined}
              />
              {errors.code ? <FieldError>{errors.code}</FieldError> : null}
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold leading-none">Who can see this?</legend>
            <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Booking visibility">
              <button
                type="button"
                role="radio"
                aria-checked={visibility === "group"}
                onClick={() => setVisibility("group")}
                className={cn(
                  "flex items-start gap-2.5 rounded-xl border-2 px-3.5 py-3 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  visibility === "group" ? "border-line bg-sky/40 shadow-hard-xs" : "border-line/15 hover:bg-muted/40",
                )}
              >
                <Users className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  <span className="block text-sm font-bold leading-tight">Shared with the group</span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">Everyone in the trip can see the details and attached files.</span>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={visibility === "private"}
                onClick={() => setVisibility("private")}
                className={cn(
                  "flex items-start gap-2.5 rounded-xl border-2 px-3.5 py-3 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  visibility === "private" ? "border-line bg-sun/50 shadow-hard-xs" : "border-line/15 hover:bg-muted/40",
                )}
              >
                <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  <span className="block text-sm font-bold leading-tight">Private — only me</span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">Hidden from everyone else, even the trip owner. You can still change this later.</span>
                </span>
              </button>
            </div>
            {editing && booking?.visibility === "private" && visibility === "group" ? (
              <FieldHint>Making a private booking shared will reveal it (and its files) to the rest of the trip.</FieldHint>
            ) : null}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bk-start">Starts (optional)</Label>
              <Input id="bk-start" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} aria-invalid={!!errors.startsAt || undefined} />
              {errors.startsAt ? <FieldError>{errors.startsAt}</FieldError> : <FieldHint>Local time in {trip.destinationName.split(",")[0]} ({trip.timezone}).</FieldHint>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bk-end">Ends (optional)</Label>
              <Input id="bk-end" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} aria-invalid={!!errors.endsAt || undefined} />
              {errors.endsAt ? <FieldError>{errors.endsAt}</FieldError> : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bk-address">Address (optional)</Label>
            <Input id="bk-address" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} placeholder="Humberto Delgado Airport, Terminal 1" aria-invalid={!!errors.address || undefined} />
            {errors.address ? <FieldError>{errors.address}</FieldError> : null}
          </div>

          <details className="rounded-xl border-2 border-line/15 bg-muted/25 px-3.5 py-3">
            <summary className="cursor-pointer text-sm font-bold">Coordinates (optional)</summary>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Used for directions links. You can skip them and just use the address.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="bk-lat">Latitude</Label>
                <Input id="bk-lat" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="38.7742" aria-invalid={!!errors.lat || undefined} />
                {errors.lat ? <FieldError>{errors.lat}</FieldError> : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bk-lng">Longitude</Label>
                <Input id="bk-lng" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="-9.1342" aria-invalid={!!errors.lng || undefined} />
                {errors.lng ? <FieldError>{errors.lng}</FieldError> : null}
              </div>
            </div>
          </details>

          <div className="space-y-1.5">
            <Label htmlFor="bk-notes">Notes (optional)</Label>
            <Textarea id="bk-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={600} placeholder="Check-in times, door codes, what’s included…" aria-invalid={!!errors.notes || undefined} />
            {errors.notes ? <FieldError>{errors.notes}</FieldError> : null}
          </div>

          {editing && booking ? (
            <div className="border-t-2 border-dashed border-line/20 pt-3">
              {confirmDelete ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">Delete this booking{booking.visibility === "private" ? "" : " for everyone"}? Attached files go too.</span>
                  <Button type="button" size="sm" variant="destructive" disabled={remove.pending} onClick={() => void remove.run()}>
                    {remove.pending ? <Spinner className="size-3.5" /> : <Trash2 aria-hidden />} Yes, delete
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </Button>
                </div>
              ) : (
                <Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                  <Trash2 aria-hidden /> Delete booking
                </Button>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.pending}>
              {save.pending ? <Spinner className="size-4" /> : visibility === "private" ? <EyeOff aria-hidden /> : null}
              {save.pending ? "Saving…" : editing ? "Save changes" : visibility === "private" ? "Save private booking" : "Save to vault"}
            </Button>
          </DialogFooter>
        </form>
    </DialogContent>
  );
}
