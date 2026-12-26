"use client";

import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import { Banknote, Check, Copy, Download, ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InlineAlert, Spinner } from "@/components/ui/feedback";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTrip } from "@/components/trip/trip-context";
import { useAction, useBackend, usePayeeUpi } from "@/lib/hooks/provider";
import { formatMoney, minorToInput, parseAmountToMinor } from "@/lib/domain/money";
import { buildUpiPayUri, downloadQrSvgAsPng, isValidUpiRef } from "@/lib/upi";
import { cn } from "@/lib/utils";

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
  const { bundle, tripId, me, roster, profileOf } = useTrip();
  const { trip } = bundle;

  const [toUser, setToUser] = React.useState(() =>
    preset && preset.toUserId !== me.id
      ? preset.toUserId
      : (roster.find((r) => r.profile.id !== me.id)?.profile.id ?? ""),
  );
  const [amount, setAmount] = React.useState(() => (preset ? minorToInput(preset.amountMinor, trip.currency) : ""));
  const [method, setMethod] = React.useState<"upi" | "cash">("upi");
  const [upiRef, setUpiRef] = React.useState("");
  const [note, setNote] = React.useState("");
  const [copiedUpi, setCopiedUpi] = React.useState(false);
  const [savingQr, setSavingQr] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const qrWrapRef = React.useRef<HTMLDivElement | null>(null);

  const payee = profileOf(toUser);
  const parsedMinor = parseAmountToMinor(amount, trip.currency);
  const canShowQrAmount = parsedMinor !== null && parsedMinor > 0;
  const payeeUpiQuery = usePayeeUpi(tripId, toUser, method === "upi" && !!toUser && toUser !== me.id);
  const payeeUpi = payeeUpiQuery.data;

  const upiUri =
    payeeUpi && canShowQrAmount
      ? buildUpiPayUri({
          pa: payeeUpi.upiId,
          pn: payee.displayName,
          amMinor: parsedMinor,
          tn: `Trip settle-up: ${trip.name}`,
        })
      : null;

  const save = useAction(
    (input: Parameters<typeof backend.recordSettlement>[0]) => backend.recordSettlement(input),
    {
      success: `Marked as paid — waiting for ${payee.displayName.split(" ")[0]} to confirm`,
      onSuccess: () => onOpenChange(false),
    },
  );

  const toOptions = roster.filter((r) => r.profile.id !== me.id);

  const handleCopyUpi = async () => {
    if (!payeeUpi?.upiId) return;
    try {
      await navigator.clipboard.writeText(payeeUpi.upiId);
      setCopiedUpi(true);
      toast.success("UPI ID copied");
      window.setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      toast.error("Couldn’t copy automatically — select the UPI ID and copy manually.");
    }
  };

  const handleSaveQr = async () => {
    const svg = qrWrapRef.current?.querySelector("svg");
    if (!svg) return;
    setSavingQr(true);
    try {
      const safeName = payee.displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) || "payee";
      await downloadQrSvgAsPng(svg, `upi-qr-${safeName}.png`);
      toast.success("QR image saved");
    } catch {
      toast.error("Couldn’t save the QR image.");
    } finally {
      setSavingQr(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!toUser || toUser === me.id) next.to = "Pick who you paid.";
    if (amount.trim() === "") next.amount = "Enter the amount you paid.";
    else if (parsedMinor === null || parsedMinor <= 0) next.amount = "Enter a valid amount greater than zero.";
    if (method === "upi" && upiRef.trim() && !isValidUpiRef(upiRef)) {
      next.upiRef = "Enter 4–36 letters or digits (no spaces or sensitive info).";
    }
    if (note.trim().length > 120) next.note = "Keep the note to 120 characters or fewer.";
    setErrors(next);
    if (Object.keys(next).length > 0 || parsedMinor === null) return;

    await save.run({
      tripId,
      fromUser: me.id,
      toUser,
      amountMinor: parsedMinor,
      method,
      upiRef: method === "upi" ? upiRef.trim() || null : null,
      note: note.trim() || null,
    });
  };

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Settle up</DialogTitle>
        <DialogDescription>
          Pay {payee.displayName} {canShowQrAmount ? formatMoney(parsedMinor, "INR") : ""}, then mark it paid. Only confirmed payments reduce the balance.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="settle-to">Paying</Label>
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

          <div className="space-y-1.5">
            <Label htmlFor="settle-amount">Amount (₹)</Label>
            <Input
              id="settle-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              aria-invalid={!!errors.amount || undefined}
            />
            {errors.amount ? <FieldError>{errors.amount}</FieldError> : null}
          </div>
        </div>

        {/* Method switcher: UPI vs Paid in cash */}
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-muted/60 p-1" role="tablist" aria-label="Payment method">
          <button
            type="button"
            role="tab"
            aria-selected={method === "upi"}
            onClick={() => setMethod("upi")}
            className={cn(
              "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition-colors",
              method === "upi" ? "bg-card text-foreground shadow-hard-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Smartphone className="size-4" aria-hidden /> UPI
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={method === "cash"}
            onClick={() => setMethod("cash")}
            className={cn(
              "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition-colors",
              method === "cash" ? "bg-card text-foreground shadow-hard-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Banknote className="size-4" aria-hidden /> Paid in cash
          </button>
        </div>

        {method === "upi" ? (
          <div className="space-y-3 rounded-2xl border border-line/70 bg-muted/30 p-4">
            {payeeUpiQuery.isPending ? (
              <div className="flex items-center justify-center py-6">
                <Spinner className="size-5" label="Loading UPI details" />
              </div>
            ) : payeeUpi && upiUri ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <div>
                  <p className="text-sm font-bold">{payee.displayName}</p>
                  <p className="font-mono text-2xl font-bold text-primary">
                    {formatMoney(parsedMinor!, "INR")}
                  </p>
                </div>

                <div
                  ref={qrWrapRef}
                  className="rounded-2xl bg-white p-3 shadow-hard-xs"
                >
                  <QRCodeSVG
                    value={upiUri}
                    size={168}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#111111"
                    title={`UPI QR code to pay ${payee.displayName}`}
                  />
                </div>

                <p className="font-mono text-xs font-semibold text-foreground">
                  {payeeUpi.upiId}
                </p>

                <div className="flex flex-wrap justify-center gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={savingQr} onClick={() => void handleSaveQr()}>
                    <Download aria-hidden /> Save QR
                  </Button>
                  <Button type="button" size="sm" variant={copiedUpi ? "lime" : "outline"} onClick={() => void handleCopyUpi()}>
                    {copiedUpi ? <Check aria-hidden /> : <Copy aria-hidden />}
                    {copiedUpi ? "Copied" : "Copy UPI ID"}
                  </Button>
                </div>

                <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                  Scan the QR or paste the UPI ID in GPay, PhonePe, or Paytm.
                </p>
              </div>
            ) : (
              <InlineAlert tone="info" title="No UPI QR available">
                {!canShowQrAmount
                  ? "Enter an amount above zero to generate the UPI QR code."
                  : `${payee.displayName.split(" ")[0]} hasn’t added a UPI ID yet (or you don’t currently owe them money). You can still pay externally and mark it paid below.`}
              </InlineAlert>
            )}

            <div className="space-y-1.5 border-t border-line/50 pt-3">
              <Label htmlFor="settle-upi-ref" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">
                UPI reference number (optional)
              </Label>
              <Input
                id="settle-upi-ref"
                value={upiRef}
                onChange={(e) => setUpiRef(e.target.value)}
                maxLength={36}
                autoComplete="off"
                placeholder="e.g. 432198765432"
              />
              {errors.upiRef ? (
                <FieldError>{errors.upiRef}</FieldError>
              ) : (
                <FieldHint>Optional UTR so the receiver can verify faster. Never enter a UPI PIN.</FieldHint>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-line/70 bg-muted/30 p-4 text-sm text-muted-foreground">
            Hand the cash to <strong className="font-semibold text-foreground">{payee.displayName}</strong> and tap <strong className="font-semibold text-foreground">Paid in cash</strong> below. Your balance updates as soon as they confirm receiving it.
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="settle-note" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">
            Note (optional)
          </Label>
          <Input
            id="settle-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={120}
            placeholder="e.g. Settled dinner & cab"
          />
          {errors.note ? <FieldError>{errors.note}</FieldError> : null}
        </div>

        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
          <span>Status becomes <strong>Waiting for confirmation</strong> until {payee.displayName.split(" ")[0]} confirms.</span>
        </p>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.pending}>
            {save.pending ? (
              <Spinner className="size-4" />
            ) : method === "cash" ? (
              <Banknote aria-hidden />
            ) : (
              <Check aria-hidden />
            )}
            {save.pending
              ? "Sending…"
              : method === "cash"
                ? "Paid in cash"
                : "I’ve paid"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
