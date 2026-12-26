"use client";

import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import { Banknote, Check, Copy, Download, ExternalLink, Share2, ShieldCheck, Smartphone } from "lucide-react";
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
import { buildUpiPayUri, downloadQrSvgAsPng, isValidUpiRef, qrSvgToPngBlob } from "@/lib/upi";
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
  const [sharingQr, setSharingQr] = React.useState(false);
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

  const handleShareQr = async () => {
    if (!payeeUpi || !upiUri || parsedMinor === null) return;
    const svg = qrWrapRef.current?.querySelector("svg");
    const shareText = `Pay ${payee.displayName} ${formatMoney(parsedMinor, "INR")} via UPI: ${payeeUpi.upiId}`;
    setSharingQr(true);
    try {
      if (svg && typeof navigator.share === "function") {
        const blob = await qrSvgToPngBlob(svg);
        const safeName = payee.displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) || "payee";
        const file = new File([blob], `upi-qr-${safeName}.png`, { type: "image/png" });
        const canShareFiles =
          typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });

        if (canShareFiles) {
          await navigator.share({
            title: `Pay ${payee.displayName}`,
            text: shareText,
            files: [file],
          });
          return;
        }

        await navigator.share({
          title: `Pay ${payee.displayName}`,
          text: shareText,
          url: upiUri,
        });
        return;
      }

      await navigator.clipboard.writeText(payeeUpi.upiId);
      toast.success("Sharing isn’t supported here — UPI ID copied instead");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      toast.error("Couldn’t open share menu. Try Copy ID or Open UPI app.");
    } finally {
      setSharingQr(false);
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
    <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md sm:p-0">
      <form onSubmit={submit} className="flex max-h-[88dvh] flex-col" noValidate>
        <DialogHeader className="shrink-0 border-b border-line/60 px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
          <DialogTitle>Settle up</DialogTitle>
          <DialogDescription className="text-[13px]">
            Pay {payee.displayName.split(" ")[0]}{canShowQrAmount ? ` ${formatMoney(parsedMinor, "INR")}` : ""}, then mark it paid.
          </DialogDescription>
        </DialogHeader>

        <div className="scrollbar-none flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="settle-to">Paying</Label>
              <Select value={toUser} onValueChange={setToUser}>
                <SelectTrigger id="settle-to" className="h-11 rounded-xl border border-line/80 bg-muted/55" aria-invalid={!!errors.to || undefined}>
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
                className="font-mono"
                aria-invalid={!!errors.amount || undefined}
              />
              {errors.amount ? <FieldError>{errors.amount}</FieldError> : null}
            </div>
          </div>

          {/* Method switcher: UPI vs Paid in cash */}
          <div className="grid grid-cols-2 rounded-2xl border border-line/60 bg-muted/50 p-1" role="tablist" aria-label="Payment method">
            <button
              type="button"
              role="tab"
              aria-selected={method === "upi"}
              onClick={() => setMethod("upi")}
              className={cn(
                "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl text-[13px] font-medium transition-colors",
                method === "upi" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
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
                "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl text-[13px] font-medium transition-colors",
                method === "cash" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Banknote className="size-4" aria-hidden /> Cash
            </button>
          </div>

          {method === "upi" ? (
            <div className="space-y-4 rounded-2xl border border-line/60 bg-muted/25 p-4">
              {payeeUpiQuery.isPending ? (
                <div className="flex items-center justify-center py-8">
                  <Spinner className="size-5" label="Loading UPI details" />
                </div>
              ) : payeeUpi && upiUri ? (
                <div className="flex flex-col items-center gap-3 text-center">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-foreground">{payee.displayName}</p>
                    <p className="font-mono text-2xl font-semibold tracking-tight text-primary">
                      {formatMoney(parsedMinor!, "INR")}
                    </p>
                  </div>

                  <div
                    ref={qrWrapRef}
                    className="mx-auto flex items-center justify-center rounded-2xl bg-white p-3.5 shadow-sm"
                  >
                    <QRCodeSVG
                      value={upiUri}
                      size={172}
                      level="M"
                      bgColor="#FFFFFF"
                      fgColor="#111111"
                      title={`UPI QR code to pay ${payee.displayName}`}
                    />
                  </div>

                  <p className="max-w-full truncate rounded-lg bg-card px-3 py-1 font-mono text-xs font-medium text-foreground">
                    {payeeUpi.upiId}
                  </p>

                  {/* Primary direct jump into GPay / PhonePe / Paytm */}
                  <Button asChild size="sm" variant="outline" className="w-full">
                    <a href={upiUri}>
                      <ExternalLink className="size-3.5" aria-hidden />
                      Open in UPI app
                    </a>
                  </Button>

                  {/* Evenly aligned 3-button row: Share directly to UPI app, Copy ID, Save */}
                  <div className="grid w-full grid-cols-3 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="px-2 text-xs"
                      disabled={sharingQr}
                      onClick={() => void handleShareQr()}
                    >
                      <Share2 className="size-3.5" aria-hidden />
                      {sharingQr ? "…" : "Share"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={copiedUpi ? "default" : "outline"}
                      className="px-2 text-xs"
                      onClick={() => void handleCopyUpi()}
                    >
                      {copiedUpi ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                      {copiedUpi ? "Copied" : "Copy ID"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="px-2 text-xs"
                      disabled={savingQr}
                      onClick={() => void handleSaveQr()}
                    >
                      <Download className="size-3.5" aria-hidden />
                      Save
                    </Button>
                  </div>

                  <p className="text-xs leading-snug text-muted-foreground">
                    Open or share straight to GPay, PhonePe, or Paytm.
                  </p>
                </div>
              ) : (
                <InlineAlert tone="info" title="No UPI QR available">
                  {!canShowQrAmount
                    ? "Enter an amount above zero to generate the UPI QR code."
                    : `${payee.displayName.split(" ")[0]} hasn’t added a UPI ID yet (or you don’t currently owe them money). You can still pay externally and mark it paid below.`}
                </InlineAlert>
              )}

              <div className="space-y-1.5 border-t border-line/40 pt-3">
                <Label htmlFor="settle-upi-ref">UPI reference number (optional)</Label>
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
                  <FieldHint>Optional UTR so they can verify faster. Never enter a UPI PIN.</FieldHint>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-line/60 bg-muted/25 p-4 text-sm text-muted-foreground">
              Hand the cash to <strong className="font-semibold text-foreground">{payee.displayName}</strong> and tap <strong className="font-semibold text-foreground">Paid in cash</strong> below. Your balance updates once they confirm.
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="settle-note">Note (optional)</Label>
            <Input
              id="settle-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={120}
              placeholder="e.g. Settled dinner & cab"
            />
            {errors.note ? <FieldError>{errors.note}</FieldError> : null}
          </div>

          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-hidden />
            <span>Stays <strong>Pending</strong> until {payee.displayName.split(" ")[0]} confirms receipt.</span>
          </p>
        </div>

        <DialogFooter className="mt-0 shrink-0 flex-row items-center justify-between gap-2 border-t border-line/60 bg-card px-5 py-4 sm:px-6">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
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
