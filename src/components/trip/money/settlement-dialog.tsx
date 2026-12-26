"use client";

import * as React from "react";
import { HandCoins } from "lucide-react";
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
import { SETTLEMENT_METHODS } from "@/lib/data/types";

export interface SettlementPreset {
  fromUserId: string;
  toUserId: string;
  amountMinor: number;
}

export function SettlementDialog({
  open,
  onOpenChange,
  preset,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  preset?: SettlementPreset | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Mount the form fresh per opening so presets and balances apply cleanly. */}
      {open ? <SettlementDialogBody onOpenChange={onOpenChange} preset={preset} /> : null}
    </Dialog>
  );
}

function SettlementDialogBody({
  onOpenChange,
  preset,
}: {
  onOpenChange: (v: boolean) => void;
  preset?: SettlementPreset | null;
}) {
  const backend = useBackend();
  const { bundle, tripId, me, canManage, roster } = useTrip();
  const { trip } = bundle;

  const [fromUser, setFromUser] = React.useState(() => (preset ? preset.fromUserId : me.id));
  const [toUser, setToUser] = React.useState(() =>
    preset ? preset.toUserId : (roster.find((r) => r.profile.id !== me.id)?.profile.id ?? ""),
  );
  const [amount, setAmount] = React.useState(() => (preset ? minorToInput(preset.amountMinor, trip.currency) : ""));
  const [method, setMethod] = React.useState<string>("bank transfer");
  const [note, setNote] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const save = useAction(
    (input: Parameters<typeof backend.recordSettlement>[0]) => backend.recordSettlement(input),
    { success: "Payment recorded — balances updated", onSuccess: () => onOpenChange(false) },
  );

  const fromOptions = canManage ? roster : roster.filter((r) => r.profile.id === me.id);
  const toOptions = roster.filter((r) => r.profile.id !== fromUser);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!fromUser) next.from = "Pick who paid.";
    if (!toUser) next.to = "Pick who received the money.";
    else if (toUser === fromUser) next.to = "Pick two different people.";
    const minor = parseAmountToMinor(amount, trip.currency);
    if (amount.trim() === "") next.amount = "Enter the amount that changed hands.";
    else if (minor === null || minor <= 0) next.amount = "Enter a valid amount greater than zero.";
    if (note.trim().length > 120) next.note = "Keep the note to 120 characters or fewer.";
    setErrors(next);
    if (Object.keys(next).length > 0 || minor === null) return;
    await save.run({
      tripId,
      fromUser,
      toUser,
      amountMinor: minor,
      method,
      note: note.trim() || null,
    });
  };

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Record a payment</DialogTitle>
          <DialogDescription>
            Log money that has already changed hands. It settles part of the balance between two travellers — the group ledger stays the same.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="settle-from">Who paid</Label>
              <Select
                value={fromUser}
                onValueChange={(v) => {
                  setFromUser(v);
                  if (v === toUser) {
                    setToUser(roster.find((r) => r.profile.id !== v)?.profile.id ?? "");
                  }
                }}
              >
                <SelectTrigger id="settle-from" aria-invalid={!!errors.from || undefined}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {fromOptions.map(({ profile }) => (
                    <SelectItem key={profile.id} value={profile.id}>
                      {profile.displayName}
                      {profile.id === me.id ? " (you)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!canManage ? <FieldHint>You can only record payments you made yourself.</FieldHint> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settle-to">Who received it</Label>
              <Select value={toUser} onValueChange={setToUser}>
                <SelectTrigger id="settle-to" aria-invalid={!!errors.to || undefined}>
                  <SelectValue placeholder="Pick someone" />
                </SelectTrigger>
                <SelectContent>
                  {toOptions.map(({ profile }) => (
                    <SelectItem key={profile.id} value={profile.id}>
                      {profile.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.to ? <FieldError>{errors.to}</FieldError> : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="settle-amount">Amount ({trip.currency})</Label>
              <Input
                id="settle-amount"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                aria-invalid={!!errors.amount || undefined}
                aria-describedby={errors.amount ? "settle-amount-error" : undefined}
              />
              {errors.amount ? <FieldError id="settle-amount-error">{errors.amount}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settle-method">How</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger id="settle-method">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SETTLEMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m.slice(0, 1).toUpperCase() + m.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="settle-note">Note (optional)</Label>
            <Input id="settle-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="e.g. Paid at brunch, ref 8821" aria-invalid={!!errors.note || undefined} />
            {errors.note ? <FieldError>{errors.note}</FieldError> : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.pending}>
              {save.pending ? <Spinner className="size-4" /> : <HandCoins aria-hidden />}
              {save.pending ? "Recording…" : "Record payment"}
            </Button>
          </DialogFooter>
        </form>
    </DialogContent>
  );
}
