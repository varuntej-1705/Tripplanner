"use client";

import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Link2, MessageCircle, Power, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { InlineAlert, Spinner } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAction, useBackend, useOnline, useTripJoinCode } from "@/lib/hooks/provider";
import { buildJoinLink, buildWhatsAppShareUrl, formatJoinCode } from "@/lib/join-code";
import { cn } from "@/lib/utils";

export function TripShareCard({
  tripId,
  tripName,
  className,
}: {
  tripId: string;
  tripName: string;
  className?: string;
}) {
  const backend = useBackend();
  const online = useOnline();
  const codeQuery = useTripJoinCode(tripId, true);
  const [origin, setOrigin] = React.useState("");
  const [copiedCode, setCopiedCode] = React.useState(false);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [confirmRegen, setConfirmRegen] = React.useState(false);

  React.useEffect(() => {
    const t = window.setTimeout(() => setOrigin(window.location.origin), 0);
    return () => window.clearTimeout(t);
  }, []);

  const regenerate = useAction(() => backend.regenerateJoinCode(tripId), {
    success: "New join code generated — the old code no longer works",
    queryKeys: [["joinCode", tripId]],
    onSuccess: () => setConfirmRegen(false),
  });

  const toggleEnabled = useAction(
    (enabled: boolean) => backend.setJoinCodeEnabled(tripId, enabled),
    {
      success: (_r, enabled) => (enabled ? "Join code enabled" : "Join code disabled"),
      queryKeys: [["joinCode", tripId]],
    },
  );

  if (codeQuery.isPending) {
    return (
      <Card className={cn("space-y-4", className)}>
        <Skeleton className="h-6 w-40" />
        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <div className="space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
          <Skeleton className="h-40 w-40" />
        </div>
      </Card>
    );
  }

  if (codeQuery.isError || !codeQuery.data) {
    const rawMsg = codeQuery.error instanceof Error ? codeQuery.error.message : "Try refreshing the page.";
    const missingRpc = /get_trip_join_code|schema cache/i.test(rawMsg);
    return (
      <InlineAlert
        tone="error"
        title="Couldn’t load the join code"
        className={className}
        action={
          <Button type="button" size="sm" variant="outline" onClick={() => void codeQuery.refetch()}>
            <RefreshCw aria-hidden /> Retry
          </Button>
        }
      >
        {missingRpc
          ? "The join-code database update (0007-trip-rooms-join-codes-and-friends.sql) hasn’t been run in Supabase yet. Run it once in Supabase Dashboard → SQL Editor, then click Retry."
          : rawMsg}
      </InlineAlert>
    );
  }

  const info = codeQuery.data;
  const link = origin ? buildJoinLink(origin, info.code) : `/join/${info.code}`;
  const whatsappUrl = buildWhatsAppShareUrl({ tripName, code: info.code, link });

  const copyText = async (value: string, which: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(value);
      if (which === "code") {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1800);
        toast.success("Join code copied");
      } else {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 1800);
        toast.success("Invite link copied");
      }
    } catch {
      toast.error("Couldn’t copy automatically — select it and copy manually.");
    }
  };

  return (
    <Card className={cn("space-y-5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="eyebrow text-muted-foreground">Room join code</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Share this code so friends can request to join. You approve everyone before they enter.
          </p>
        </div>
        <Badge variant={info.enabled ? "lime" : "muted"}>
          {info.enabled ? "Active" : "Disabled"}
        </Badge>
      </div>

      <div className="grid gap-5 sm:grid-cols-[1fr_auto] sm:items-start">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-line bg-muted/40 px-4 py-3">
            <span
              className={cn(
                "font-mono text-2xl font-bold tracking-[0.18em] sm:text-3xl",
                !info.enabled && "text-muted-foreground line-through",
              )}
              aria-label={`Join code ${info.code}`}
            >
              {formatJoinCode(info.code)}
            </span>
            <Button
              type="button"
              size="sm"
              variant={copiedCode ? "lime" : "default"}
              className="ml-auto"
              onClick={() => void copyText(info.code, "code")}
            >
              {copiedCode ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copiedCode ? "Copied" : "Copy code"}
            </Button>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`join-link-${tripId}`} className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Invite link
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id={`join-link-${tripId}`}
                readOnly
                value={link}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11 shrink-0"
                onClick={() => void copyText(link, "link")}
              >
                {copiedLink ? <Check aria-hidden /> : <Link2 aria-hidden />}
                {copiedLink ? "Copied" : "Copy link"}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="lime" size="sm" disabled={!info.enabled}>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={!info.enabled}
                onClick={(e) => {
                  if (!info.enabled) e.preventDefault();
                }}
              >
                <MessageCircle aria-hidden /> Share on WhatsApp
              </a>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={toggleEnabled.pending || !online}
              onClick={() => void toggleEnabled.run(!info.enabled)}
            >
              {toggleEnabled.pending ? <Spinner className="size-3.5" /> : <Power aria-hidden />}
              {info.enabled ? "Disable code" : "Enable code"}
            </Button>

            {confirmRegen ? (
              <span className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={regenerate.pending || !online}
                  onClick={() => void regenerate.run()}
                >
                  {regenerate.pending ? <Spinner className="size-3.5" /> : <RefreshCw aria-hidden />}
                  Confirm new code
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRegen(false)}>
                  Cancel
                </Button>
              </span>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!online}
                onClick={() => setConfirmRegen(true)}
              >
                <RefreshCw aria-hidden /> Regenerate
              </Button>
            )}
          </div>

          {!info.enabled ? (
            <p className="text-xs font-medium text-muted-foreground">
              The join code is paused. Nobody new can request to join until you enable it again.
            </p>
          ) : null}
        </div>

        <div className="flex flex-col items-center gap-2 self-center sm:self-start">
          <div
            className={cn(
              "rounded-2xl border-2 border-line bg-white p-3 shadow-hard-xs",
              !info.enabled && "opacity-40 grayscale",
            )}
          >
            <QRCodeSVG
              value={link}
              size={132}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#111111"
              title={`QR code to join ${tripName}`}
            />
          </div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Scan to join
          </span>
        </div>
      </div>
    </Card>
  );
}
