"use client";

import * as React from "react";
import { Check, Pencil, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/feedback";
import { FieldError, Input, Label } from "@/components/ui/input";
import { useAction, useBackend, useMyUpiId } from "@/lib/hooks/provider";
import { isValidUpiId, normalizeUpiId } from "@/lib/upi";

export function UpiSettingsCard() {
  const backend = useBackend();
  const upiQuery = useMyUpiId(true);
  const saved = upiQuery.data;

  const [editing, setEditing] = React.useState(false);
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = React.useState(false);

  const save = useAction((upiId: string) => backend.saveMyUpiId(upiId), {
    success: "UPI ID saved",
    queryKeys: [["myUpi"], ["payeeUpi"]],
    onSuccess: () => {
      setEditing(false);
      setError(null);
    },
  });

  const remove = useAction(() => backend.deleteMyUpiId(), {
    success: "UPI ID removed",
    queryKeys: [["myUpi"], ["payeeUpi"]],
    onSuccess: () => {
      setConfirmRemove(false);
      setEditing(false);
      setValue("");
    },
  });

  const openEdit = () => {
    setValue(saved?.upiId ?? "");
    setError(null);
    setConfirmRemove(false);
    setEditing(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeUpiId(value);
    if (!isValidUpiId(cleaned)) {
      setError("Enter a valid UPI ID like name@okaxis or name@ybl.");
      return;
    }
    setError(null);
    await save.run(cleaned);
  };

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="flex items-start justify-between gap-3 border-b border-line/60 px-5 py-4">
        <div>
          <p className="eyebrow text-muted-foreground">UPI settle-up</p>
          <h2 className="mt-1 font-sans text-lg font-bold tracking-tight">Your UPI ID</h2>
        </div>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sun text-sun-foreground">
          <Smartphone className="size-4" aria-hidden />
        </span>
      </div>

      <div className="space-y-3.5 px-5 py-4">
        {editing ? (
          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="my-upi-id" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">
                UPI ID (VPA)
              </Label>
              <Input
                id="my-upi-id"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setError(null);
                }}
                placeholder="name@okaxis"
                autoComplete="off"
                spellCheck={false}
                maxLength={98}
                aria-invalid={!!error || undefined}
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" disabled={save.pending}>
                {save.pending ? <Spinner className="size-3.5" /> : <Check aria-hidden />}
                Save UPI ID
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : saved ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-muted/60 px-3.5 py-2.5">
              <span className="truncate font-mono text-sm font-semibold">{saved.upiId}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={openEdit}>
                <Pencil aria-hidden /> Change
              </Button>
              {confirmRemove ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={remove.pending}
                    onClick={() => void remove.run()}
                  >
                    {remove.pending ? <Spinner className="size-3.5" /> : <Trash2 aria-hidden />}
                    Remove
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
                    Keep
                  </Button>
                </>
              ) : (
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(true)}>
                  <Trash2 aria-hidden /> Remove
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Add your UPI ID so trip members who owe you money can scan a QR or copy it in one tap.
            </p>
            <Button type="button" size="sm" variant="outline" className="w-full" onClick={openEdit}>
              <Smartphone aria-hidden /> Add UPI ID
            </Button>
          </div>
        )}

        <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
          <span>
            Shown only to trip members who owe you money. We never ask for UPI PINs, bank details, or card details.
          </span>
        </p>
      </div>
    </Card>
  );
}
