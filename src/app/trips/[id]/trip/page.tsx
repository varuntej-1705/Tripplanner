"use client";

import * as React from "react";
import { InvitesSection, JoinCodeAndRequestsSection, MembersSection } from "@/components/trip/settings-view";
import { TravelPassportCard } from "@/components/trip/fun/travel-passport";
import { TripChallengesCard } from "@/components/trip/fun/trip-challenges";
import { TripExtrasHub } from "@/components/trip/fun/trip-extras-hub";
import { TripPlayHub } from "@/components/trip/fun/trip-play-hub";
import { RecapView } from "@/components/trip/trip-recap-view";
import { VaultView } from "@/components/trip/trip-vault-view";
import { useTrip } from "@/components/trip/trip-context";
import { Card } from "@/components/ui/card";
import { todayInTimezone } from "@/lib/domain/time";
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
