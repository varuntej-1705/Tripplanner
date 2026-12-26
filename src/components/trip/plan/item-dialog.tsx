"use client";

import * as React from "react";
import { Loader2, MapPin, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/controls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { formatMoney, minorToInput, parseAmountToMinor } from "@/lib/domain/money";
import { formatDayDate, isValidTime } from "@/lib/domain/time";
import { ITEM_KIND_LABELS, type ItemKind, type ItineraryItem } from "@/lib/data/types";
import { useTrip } from "../trip-context";

const KINDS: ItemKind[] = ["activity", "food", "transport", "stay", "note"];

export function ItemDialog({
  open,
  onOpenChange,
  item,
  defaultDayId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  item?: ItineraryItem | null;
  defaultDayId: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Fresh form each time the dialog opens, seeded from the stop being edited (or defaults). */}
      {open ? (
        <ItemDialogForm
          key={`${item?.id ?? "new"}:${defaultDayId}`}
          item={item}
          defaultDayId={defaultDayId}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function ItemDialogForm({
  item,
  defaultDayId,
  onOpenChange,
}: {
  item?: ItineraryItem | null;
  defaultDayId: string;
  onOpenChange: (v: boolean) => void;
}) {
  const backend = useBackend();
  const { bundle, tripId, dayById, placeById } = useTrip();
  const { trip, days, places } = bundle;
  const editing = !!item;
  const placesWithCoords = places.filter((p) => p.lat !== null && p.lng !== null);

  const [title, setTitle] = React.useState(() => item?.title ?? "");
  const [kind, setKind] = React.useState<ItemKind>(() => item?.kind ?? "activity");
  const [dayId, setDayId] = React.useState(() => item?.dayId ?? defaultDayId);
  const [duration, setDuration] = React.useState(() => String(item?.durationMinutes ?? 60));
  const [hasFixedTime, setHasFixedTime] = React.useState(() => !!item?.fixedStartTime);
  const [fixedStartTime, setFixedStartTime] = React.useState(() => item?.fixedStartTime || "10:00");
  const [isFixed, setIsFixed] = React.useState(() => item?.isFixed ?? false);
  const [indoor, setIndoor] = React.useState(() => item?.indoor ?? false);
  const [cost, setCost] = React.useState(() =>
    item && item.costEstimateMinor !== null ? minorToInput(item.costEstimateMinor, trip.currency) : "",
  );
  const [notes, setNotes] = React.useState(() => item?.notes ?? "");
  const [placeId, setPlaceId] = React.useState(() =>
    item?.placeId && placeById.has(item.placeId) ? item.placeId : "none",
  );
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const save = useAction(
    async (payload: {
      title: string;
      kind: ItemKind;
      dayId: string;
      durationMinutes: number;
      fixedStartTime: string | null;
      isFixed: boolean;
      indoor: boolean;
      notes: string | null;
      costEstimateMinor: number | null;
      placeId: string | null;
    }) => {
      if (item) {
        await backend.updateItem(item.id, payload);
      } else {
        await backend.createItem({
          tripId,
          title: payload.title,
          kind: payload.kind,
          dayId: payload.dayId,
          durationMinutes: payload.durationMinutes,
          fixedStartTime: payload.fixedStartTime,
          isFixed: payload.isFixed,
          indoor: payload.indoor,
          notes: payload.notes,
          costEstimateMinor: payload.costEstimateMinor,
          placeId: payload.placeId,
        });
      }
    },
    { success: editing ? "Stop updated" : "Stop added to the plan", onSuccess: () => onOpenChange(false) },
  );

  const remove = useAction((itemId: string) => backend.deleteItem(itemId), {
    success: "Stop deleted",
    onSuccess: () => onOpenChange(false),
  });

  const choosePlace = (value: string) => {
    setPlaceId(value);
    if (value === "none") return;
    const place = placeById.get(value);
    if (!place) return;
    if (!editing) {
      if (!title.trim()) setTitle(place.name);
      setKind(place.category === "food" ? "food" : place.category === "transport" ? "transport" : place.category === "stay" ? "stay" : "activity");
      setIndoor(place.indoor);
      if (place.estimatedDurationMinutes) setDuration(String(place.estimatedDurationMinutes));
      if (place.estimatedCostMinor !== null) setCost(minorToInput(place.estimatedCostMinor, trip.currency));
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const trimmed = title.trim();
    if (!trimmed) next.title = "Give this stop a title.";
    else if (trimmed.length > 120) next.title = "Keep the title to 120 characters or fewer.";
    const dur = Number(duration);
    if (duration.trim() === "" || !Number.isFinite(dur) || !Number.isInteger(dur) || dur < 0 || dur > 1440) {
      next.duration = "Enter whole minutes between 0 and 1440.";
    }
    if (hasFixedTime && !isValidTime(fixedStartTime)) next.fixedStartTime = "Enter a time as HH:MM.";
    let costMinor: number | null = null;
    if (cost.trim()) {
      const parsed = parseAmountToMinor(cost, trip.currency);
      if (parsed === null) next.cost = "Enter an amount like 12.50, or leave it blank.";
      else costMinor = parsed;
    }
    if (notes.trim().length > 400) next.notes = "Keep notes to 400 characters or fewer.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    await save.run({
      title: trimmed,
      kind,
      dayId,
      durationMinutes: dur,
      fixedStartTime: hasFixedTime ? fixedStartTime : null,
      isFixed,
      indoor,
      notes: notes.trim() ? notes.trim() : null,
      costEstimateMinor: costMinor,
      placeId: placeId === "none" ? null : placeId,
    });
  };

  const linkedExpenses = item ? bundle.expenses.filter((e) => e.itineraryItemId === item.id).length : 0;
  const canDelete = editing && item?.source === "manual" && linkedExpenses === 0;

  return (
    <DialogContent className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{editing ? "Edit stop" : "Add a stop"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Changes are shared with everyone in the trip room right away."
              : "Pick a place you’ve already collected, or type any stop in by hand."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4" noValidate>
          {!editing ? (
            <div className="space-y-1.5">
              <Label htmlFor="item-place">Place (optional)</Label>
              <Select value={placeId} onValueChange={choosePlace}>
                <SelectTrigger id="item-place">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No pinned place — just a title</SelectItem>
                  {placesWithCoords.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldHint>Picking a place fills in its duration, cost and indoor hint, and puts it on the map.</FieldHint>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="item-title">Title</Label>
            <Input
              id="item-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              placeholder="e.g. Sunset at the viewpoint"
              aria-invalid={!!errors.title || undefined}
              aria-describedby={errors.title ? "item-title-error" : undefined}
            />
            {errors.title ? <FieldError id="item-title-error">{errors.title}</FieldError> : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="item-kind">Type of stop</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as ItemKind)}>
                <SelectTrigger id="item-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {ITEM_KIND_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="item-day">Day</Label>
              <Select value={dayId} onValueChange={setDayId}>
                <SelectTrigger id="item-day">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {days.map((d, i) => (
                    <SelectItem key={d.id} value={d.id}>
                      Day {i + 1} · {formatDayDate(d.date)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="item-duration">Duration (minutes)</Label>
              <Input
                id="item-duration"
                type="number"
                inputMode="numeric"
                min={0}
                max={1440}
                step={5}
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                aria-invalid={!!errors.duration || undefined}
                aria-describedby={errors.duration ? "item-duration-error" : undefined}
              />
              {errors.duration ? <FieldError id="item-duration-error">{errors.duration}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="item-cost">Estimated cost per person ({bundle.trip.currency})</Label>
              <Input
                id="item-cost"
                inputMode="decimal"
                placeholder="Optional — e.g. 12.50"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                aria-invalid={!!errors.cost || undefined}
                aria-describedby={errors.cost ? "item-cost-error" : "item-cost-hint"}
              />
              {errors.cost ? <FieldError id="item-cost-error">{errors.cost}</FieldError> : <FieldHint id="item-cost-hint">Just a planning estimate. Real costs go in Money.</FieldHint>}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border-2 border-line/15 bg-muted/35 p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold leading-tight">Fixed start time</p>
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">For timed tickets, reservations or trains. The schedule waits for it.</p>
              </div>
              <Switch checked={hasFixedTime} onCheckedChange={setHasFixedTime} aria-label="Has a fixed start time" />
            </div>
            {hasFixedTime ? (
              <div className="space-y-1.5">
                <Label htmlFor="item-fixed-time">Starts at (local time)</Label>
                <Input
                  id="item-fixed-time"
                  type="time"
                  value={fixedStartTime}
                  onChange={(e) => setFixedStartTime(e.target.value)}
                  className="max-w-40"
                  aria-invalid={!!errors.fixedStartTime || undefined}
                />
                {errors.fixedStartTime ? <FieldError>{errors.fixedStartTime}</FieldError> : null}
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-3 border-t-2 border-dashed border-line/20 pt-3">
              <div>
                <p className="text-sm font-bold leading-tight">Anchor stop</p>
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">Plan B will never move, shorten or cancel an anchor. Use it for things you’ve paid for and can’t change.</p>
              </div>
              <Switch checked={isFixed} onCheckedChange={setIsFixed} aria-label="Anchor stop — Plan B never moves it" />
            </div>
            <div className="flex items-start justify-between gap-3 border-t-2 border-dashed border-line/20 pt-3">
              <div>
                <p className="text-sm font-bold leading-tight">Indoors</p>
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">Sheltered from rain and heat. Plan B prefers swapping outdoor stops for indoor ones.</p>
              </div>
              <Switch checked={indoor} onCheckedChange={setIndoor} aria-label="Indoor stop" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="item-notes">Notes (optional)</Label>
            <Textarea
              id="item-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={400}
              rows={3}
              placeholder="Booking reference, meeting point, what to order…"
              aria-invalid={!!errors.notes || undefined}
            />
            {errors.notes ? <FieldError>{errors.notes}</FieldError> : null}
          </div>

          {editing && item ? (
            <div className="rounded-xl border-2 border-line/15 bg-muted/35 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  On <strong className="font-semibold text-foreground">Day {days.findIndex((d) => d.id === item.dayId) + 1} · {formatDayDate(dayById.get(item.dayId)?.date ?? "")}</strong>. Moving it to another day is done by changing the Day above.
                  {item.costEstimateMinor !== null ? ` Planning estimate: ${formatMoney(item.costEstimateMinor, trip.currency)} per person.` : ""}
                </span>
              </p>
            </div>
          ) : null}

          {editing && item ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-dashed border-line/20 pt-3">
              {canDelete ? (
                confirmDelete ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">Delete this stop for good?</span>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={remove.pending}
                      onClick={() => void remove.run(item.id)}
                    >
                      {remove.pending ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />} Yes, delete
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                      Keep it
                    </Button>
                  </div>
                ) : (
                  <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                    <Trash2 aria-hidden /> Delete stop
                  </Button>
                )
              ) : (
                <p className="max-w-xs text-xs leading-snug text-muted-foreground">
                  {item.source === "manual"
                    ? "This stop has expenses linked to it, so it can only be cancelled — that keeps the money honest."
                    : "Stops from ideas or Plan B can be cancelled, not deleted, so the history stays honest."}
                </p>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.pending}>
              {save.pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {save.pending ? "Saving…" : editing ? "Save changes" : "Add stop"}
            </Button>
          </DialogFooter>
        </form>
    </DialogContent>
  );
}
