"use client";

import * as React from "react";
import { EyeOff, Lock, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/feedback";
import { useTrip } from "@/components/trip/trip-context";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { minorToInput, parseAmountToMinor } from "@/lib/domain/money";

const ALERT_PRESETS = [60, 70, 80, 90, 100];

export function BudgetDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* The body mounts fresh each time the dialog opens, so its form starts from the saved budget. */}
      {open ? <BudgetDialogBody onOpenChange={onOpenChange} /> : null}
    </Dialog>
  );
}

function BudgetDialogBody({ onOpenChange }: { onOpenChange: (v: boolean) => void }) {
  const backend = useBackend();
  const { bundle, tripId } = useTrip();
  const { trip, myBudget } = bundle;
  const [limit, setLimit] = React.useState(() => (myBudget ? minorToInput(myBudget.limitMinor, trip.currency) : ""));
  const [alertPct, setAlertPct] = React.useState(String(myBudget?.alertThresholdPct ?? 80));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [confirmRemove, setConfirmRemove] = React.useState(false);

  const save = useAction(
    (budget: { limitMinor: number; alertThresholdPct: number }) => backend.setMyBudget(tripId, budget),
    { success: "Private budget saved — only you can see it", onSuccess: () => onOpenChange(false) },
  );
  const remove = useAction(() => backend.setMyBudget(tripId, null), {
    success: "Private budget removed",
    onSuccess: () => onOpenChange(false),
  });

  const limitMinor = parseAmountToMinor(limit, trip.currency);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (limit.trim() === "") next.limit = "Enter your total budget for this trip.";
    else if (limitMinor === null) next.limit = "Enter a valid amount like 420 or 420.50.";
    else if (limitMinor <= 0) next.limit = "Your budget must be greater than zero.";
    const pct = Number(alertPct);
    if (!Number.isFinite(pct) || pct < 50 || pct > 100) next.alert = "Pick an alert threshold between 50% and 100%.";
    setErrors(next);
    if (Object.keys(next).length > 0 || limitMinor === null) return;
    await save.run({ limitMinor, alertThresholdPct: Math.round(pct) });
  };

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <span className="flex size-9 -rotate-2 items-center justify-center rounded-xl border-2 border-line bg-sun text-sun-foreground shadow-hard-xs">
            <Lock className="size-4" aria-hidden />
          </span>
            {myBudget ? "Edit your private budget" : "Set a private budget"}
          </DialogTitle>
          <DialogDescription>
            A personal spending ceiling for this trip. Quorum compares it with your share of the expenses and nudges you when you get close.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 rounded-xl border-2 border-line bg-foreground px-4 py-3.5 text-background">
          <p className="eyebrow flex items-center gap-1.5 text-lime">
            <EyeOff className="size-3.5" aria-hidden /> Only you can see this
          </p>
          <ul className="space-y-1.5 text-xs leading-relaxed text-background/85">
            <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-lime" aria-hidden /> Stored separately from the shared trip ledger and readable only by your account.</li>
            <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-lime" aria-hidden /> Never loaded by other members — not even the trip owner or planners.</li>
            <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-lime" aria-hidden /> Never used in votes, fairness, Plan B, the activity feed or exports.</li>
          </ul>
        </div>

        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="budget-limit">My total budget for this trip ({trip.currency})</Label>
            <Input
              id="budget-limit"
              inputMode="decimal"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              placeholder="e.g. 420"
              aria-invalid={!!errors.limit || undefined}
              aria-describedby={errors.limit ? "budget-limit-error" : "budget-limit-hint"}
              autoFocus
            />
            {errors.limit ? <FieldError id="budget-limit-error">{errors.limit}</FieldError> : <FieldHint id="budget-limit-hint">This covers your own share of the trip — not the group’s total.</FieldHint>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="budget-alert">Warn me when I’ve used</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={alertPct} onValueChange={setAlertPct}>
                <SelectTrigger id="budget-alert" className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALERT_PRESETS.map((p) => (
                    <SelectItem key={p} value={String(p)}>
                      {p}%
                    </SelectItem>
                  ))}
                  {!ALERT_PRESETS.map(String).includes(alertPct) ? <SelectItem value={alertPct}>{alertPct}%</SelectItem> : null}
                </SelectContent>
              </Select>
              <div className="flex flex-wrap gap-1.5">
                {ALERT_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setAlertPct(String(p))}
                    aria-pressed={Number(alertPct) === p}
                    className={`rounded-lg border-2 px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                      Number(alertPct) === p ? "border-line bg-sun text-sun-foreground" : "border-line/20 bg-card hover:bg-muted"
                    }`}
                  >
                    {p}%
                  </button>
                ))}
              </div>
            </div>
            {errors.alert ? <FieldError>{errors.alert}</FieldError> : <FieldHint>At 100% the alert fires once your share reaches your whole budget.</FieldHint>}
          </div>

          {myBudget ? (
            <div className="border-t-2 border-dashed border-line/20 pt-3">
              {confirmRemove ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">Remove your private budget?</span>
                  <Button type="button" size="sm" variant="destructive" disabled={remove.pending} onClick={() => void remove.run()}>
                    {remove.pending ? <Spinner className="size-3.5" /> : <Trash2 aria-hidden />} Yes, remove
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
                    Keep it
                  </Button>
                </div>
              ) : (
                <Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmRemove(true)}>
                  <Trash2 aria-hidden /> Remove budget
                </Button>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.pending}>
              {save.pending ? <Spinner className="size-4" /> : <Lock aria-hidden />}
              {save.pending ? "Saving…" : myBudget ? "Save budget" : "Set private budget"}
            </Button>
          </DialogFooter>
        </form>
    </DialogContent>
  );
}
