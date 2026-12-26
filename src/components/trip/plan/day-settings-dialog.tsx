"use client";

import * as React from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/input";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { formatDayDate, isValidTime } from "@/lib/domain/time";
import type { Day } from "@/lib/data/types";

const DELAY_PRESETS = [15, 30, 45, 60];

export function DaySettingsDialog(props: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  day: Day;
  dayNumber: number;
}) {
  const { open, onOpenChange, day, dayNumber } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Mount the form per opening (keyed by day + saved values) so it starts from the latest day. */}
      {open ? (
        <DaySettingsForm
          key={`${day.id}:${day.startTime}:${day.delayMinutes}:${day.title ?? ""}:${day.notes ?? ""}`}
          day={day}
          dayNumber={dayNumber}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function DaySettingsForm({
  day,
  dayNumber,
  onOpenChange,
}: {
  day: Day;
  dayNumber: number;
  onOpenChange: (v: boolean) => void;
}) {
  const backend = useBackend();
  const [startTime, setStartTime] = React.useState(day.startTime);
  const [delay, setDelay] = React.useState(String(day.delayMinutes));
  const [title, setTitle] = React.useState(day.title ?? "");
  const [notes, setNotes] = React.useState(day.notes ?? "");
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const save = useAction(
    (patch: { startTime: string; delayMinutes: number; title: string | null; notes: string | null }) =>
      backend.updateDay(day.id, patch),
    { success: "Day updated", onSuccess: () => onOpenChange(false) },
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!isValidTime(startTime)) next.startTime = "Enter a start time as HH:MM.";
    const delayNum = Number(delay);
    if (delay.trim() === "" || !Number.isFinite(delayNum) || !Number.isInteger(delayNum) || delayNum < 0 || delayNum > 480) {
      next.delay = "Delay must be a whole number of minutes between 0 and 480.";
    }
    if (title.trim().length > 80) next.title = "Keep the day title to 80 characters or fewer.";
    if (notes.trim().length > 300) next.notes = "Keep notes to 300 characters or fewer.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    await save.run({
      startTime,
      delayMinutes: delayNum,
      title: title.trim() ? title.trim() : null,
      notes: notes.trim() ? notes.trim() : null,
    });
  };

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Day {dayNumber} settings</DialogTitle>
          <DialogDescription>{formatDayDate(day.date)} · how the day starts, runs late, or is framed.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="day-title">Day title (optional)</Label>
            <Input id="day-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Belém & the river" aria-invalid={!!errors.title || undefined} />
            {errors.title ? <FieldError>{errors.title}</FieldError> : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="day-start">Day starts at</Label>
              <Input id="day-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} aria-invalid={!!errors.startTime || undefined} />
              {errors.startTime ? <FieldError>{errors.startTime}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="day-delay">Running late by (minutes)</Label>
              <Input id="day-delay" type="number" inputMode="numeric" min={0} max={480} step={5} value={delay} onChange={(e) => setDelay(e.target.value)} aria-invalid={!!errors.delay || undefined} />
              {errors.delay ? <FieldError>{errors.delay}</FieldError> : null}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border-2 border-line/15 bg-muted/35 p-3.5">
            <p className="text-sm font-bold leading-tight">Running late?</p>
            <p className="text-xs leading-snug text-muted-foreground">
              Shifts flexible stops later. Timed bookings stay where they are — and if the delay makes you miss one, the timeline flags the conflict and Plan B can reschedule the day.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {DELAY_PRESETS.map((mins) => (
                <Button key={mins} type="button" size="sm" variant={Number(delay) === mins ? "default" : "outline"} onClick={() => setDelay(String(mins))}>
                  +{mins} min
                </Button>
              ))}
              <Button type="button" size="sm" variant="ghost" onClick={() => setDelay("0")}>
                <RotateCcw aria-hidden /> On time
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="day-notes">Notes (optional)</Label>
            <Textarea id="day-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} rows={3} placeholder="Anything the group should know about this day…" aria-invalid={!!errors.notes || undefined} />
            {errors.notes ? <FieldError>{errors.notes}</FieldError> : <FieldHint>Visible to everyone in the trip.</FieldHint>}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={save.pending}>
              {save.pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {save.pending ? "Saving…" : "Save day"}
            </Button>
          </DialogFooter>
        </form>
    </DialogContent>
  );
}
