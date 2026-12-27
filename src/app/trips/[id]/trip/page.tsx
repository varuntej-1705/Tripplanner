"use client";

import * as React from "react";
import { CheckCircle2, PartyPopper, RotateCcw } from "lucide-react";
import { InvitesSection, JoinCodeAndRequestsSection, MembersSection } from "@/components/trip/settings-view";
import { TravelPassportCard } from "@/components/trip/fun/travel-passport";
import { TripChallengesCard } from "@/components/trip/fun/trip-challenges";
import { TripExtrasHub } from "@/components/trip/fun/trip-extras-hub";
import { TripPlayHub } from "@/components/trip/fun/trip-play-hub";
import { RecapView } from "@/components/trip/trip-recap-view";
import { VaultView } from "@/components/trip/trip-vault-view";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/feedback";
import { todayInTimezone } from "@/lib/domain/time";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

type TripHubTab = "members" | "invite" | "vault" | "recap";

export default function TripHubPage() {
  const { bundle, roster, isOwner, canManage } = useTrip();
  const { trip } = bundle;
  const ownerCount = roster.filter((r) => r.member.role === "owner").length;
  const today = todayInTimezone(trip.timezone);
  const tripEnded = today > trip.endDate || trip.status === "recap";

  const [tab, setTab] = React.useState<TripHubTab>("members");

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      const requested = new URLSearchParams(window.location.search).get("tab");
      if (requested === "members" || requested === "invite" || requested === "vault") {
        setTab(requested);
      } else if (requested === "recap" && tripEnded) {
        setTab("recap");
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [tripEnded]);

  const tabs: Array<{ key: TripHubTab; label: string }> = [
    { key: "members", label: "Members" },
    { key: "invite", label: "Invite" },
    { key: "vault", label: "Vault" },
    ...(tripEnded ? [{ key: "recap" as const, label: "Recap" }] : []),
  ];

  const changeTab = (next: TripHubTab) => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "members") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState({}, "", url.pathname + url.search);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-sans text-2xl font-semibold tracking-tight text-foreground">Trip</h1>
        <span className="font-mono text-xs text-muted-foreground">
          {roster.length} {roster.length === 1 ? "member" : "members"}
        </span>
      </div>

      {/* Trip hub switch: Members | Invite | Vault (+ Recap only after trip ends) */}
      <div
        role="tablist"
        aria-label="Trip sections"
        className={cn(
          "grid rounded-2xl border border-line/70 bg-muted/50 p-1",
          tabs.length === 4 ? "grid-cols-4" : "grid-cols-3",
        )}
      >
        {tabs.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => changeTab(item.key)}
              className={cn(
                "inline-flex h-9 items-center justify-center rounded-xl px-2 text-xs font-medium transition-colors sm:text-[13px]",
                active
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <TripCompletionCard />

      {tab === "members" ? (
        <div className="space-y-6">
          <TravelPassportCard />
          <TripChallengesCard />
          <TripPlayHub />
          <MembersSection ownerCount={ownerCount} />
        </div>
      ) : null}

      {tab === "invite" ? (
        <div className="space-y-6">
          {isOwner ? (
            <JoinCodeAndRequestsSection />
          ) : (
            <Card className="p-5">
              <p className="text-sm leading-relaxed text-muted-foreground">
                Ask the trip admin to share the 8-character invite code or link to bring more friends in.
              </p>
            </Card>
          )}
          {canManage ? (
            <details className="rounded-2xl border border-line/60 bg-muted/20 p-4">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                More invite options (expiry links)
              </summary>
              <div className="pt-4">
                <InvitesSection />
              </div>
            </details>
          ) : null}
        </div>
      ) : null}

      {tab === "vault" ? (
        <div className="space-y-6">
          <TripExtrasHub />
          <VaultView embedded />
        </div>
      ) : null}

      {tab === "recap" && tripEnded ? <RecapView /> : null}
    </div>
  );
}

function TripCompletionCard() {
  const backend = useBackend();
  const { bundle, tripId, canManage } = useTrip();
  const { trip } = bundle;
  const [confirm, setConfirm] = React.useState(false);
  const completed = trip.status === "recap";

  const complete = useAction(() => backend.completeTrip(tripId), {
    success: "Trip complete — time to celebrate!",
    onSuccess: () => setConfirm(false),
  });
  const reopen = useAction(() => backend.updateTrip(tripId, { status: "active" }), {
    success: "Trip reopened — you can edit the plan again",
  });

  if (completed) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-3 border-primary/40 bg-primary/5 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <PartyPopper className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Trip complete</p>
            <p className="text-xs text-muted-foreground">The recap and celebration are unlocked.</p>
          </div>
        </div>
        {canManage ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={reopen.pending}
            onClick={() => void reopen.run()}
          >
            {reopen.pending ? <Spinner className="size-3.5" /> : <RotateCcw className="size-3.5" aria-hidden />}
            Reopen trip
          </Button>
        ) : null}
      </Card>
    );
  }

  if (!canManage) return null;

  return (
    <Card className="space-y-3 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-lime text-lime-foreground">
            <CheckCircle2 className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Finished the trip?</p>
            <p className="text-xs text-muted-foreground">
              Complete it to unlock the recap and celebrate together.
            </p>
          </div>
        </div>
        {!confirm ? (
          <Button type="button" size="sm" variant="outline" onClick={() => setConfirm(true)}>
            Complete trip
          </Button>
        ) : null}
      </div>
      {confirm ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/60 bg-muted/30 px-3 py-2.5">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-foreground">
            Mark “{trip.name}” as complete? Everyone in the trip will see the celebration and recap.
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" disabled={complete.pending} onClick={() => void complete.run()}>
              {complete.pending ? <Spinner className="size-3.5" /> : <CheckCircle2 className="size-3.5" aria-hidden />}
              Yes, complete
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(false)}>
              Not yet
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
