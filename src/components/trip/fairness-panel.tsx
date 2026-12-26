"use client";

import * as React from "react";
import { Scale, Sparkles } from "lucide-react";
import { Avatar } from "@/components/ui/controls";
import { Card } from "@/components/ui/card";
import { FAIRNESS_LABELS } from "@/lib/domain/fairness";
import { useTrip } from "./trip-context";
import { cn } from "@/lib/utils";

/**
 * Fairness meter — shows whose ideas made it onto the plan and which members
 * are currently boosted (their open ideas sort first; Plan B gives them +2).
 */
export function FairnessPanel({ className, compact = false }: { className?: string; compact?: boolean }) {
  const { fairness, roster, bundle, me } = useTrip();
  const rows = roster.map(({ profile }) => {
    const f = fairness.members.find((m) => m.userId === profile.id);
    return {
      profile,
      credited: f?.credited ?? 0,
      openIdeas: f?.openIdeas ?? 0,
      boosted: f?.boosted ?? false,
      share: f?.share ?? 0,
    };
  });
  const maxCredited = Math.max(1, ...rows.map((r) => r.credited));
  const indexPct = fairness.index === null ? 0 : Math.round(fairness.index * 100);
  const boosted = rows.filter((r) => r.boosted);
  const myProposals = bundle.suggestions.filter((s) => s.status === "open" && s.proposedBy === me.id).length;

  return (
    <Card className={cn("p-0", className)} padding="none">
      <div className="flex items-start justify-between gap-3 border-b-2 border-dashed border-line/30 px-5 pb-4 pt-5">
        <div>
          <p className="eyebrow text-muted-foreground">Whose ideas made the plan</p>
          <h2 className="mt-1 font-display text-2xl uppercase leading-none tracking-wide">Fairness meter</h2>
        </div>
        <span className="flex size-10 shrink-0 -rotate-3 items-center justify-center rounded-xl border-2 border-line bg-lime text-lime-foreground shadow-hard-xs">
          <Scale className="size-5" aria-hidden />
        </span>
      </div>

      <div className="space-y-4 px-5 py-4">
        {fairness.index === null ? (
          <p className="rounded-xl border-2 border-dashed border-line/40 bg-muted/30 px-3.5 py-3 text-sm leading-relaxed text-muted-foreground">
            Nothing scheduled yet. As soon as stops are on the plan, each one is credited to whoever suggested it and this meter wakes up.
          </p>
        ) : (
          <div>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="font-display text-4xl uppercase leading-none tracking-wide">{indexPct}%</p>
                <p className="mt-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {FAIRNESS_LABELS[fairness.label]} · {fairness.totalCredited} credited {fairness.totalCredited === 1 ? "stop" : "stops"}
                </p>
              </div>
              <p className="max-w-[13rem] text-right text-xs leading-snug text-muted-foreground">
                {fairness.label === "balanced"
                  ? "Ideas from across the group are making it onto the plan."
                  : fairness.label === "uneven"
                    ? "Some voices are carrying more of the plan than others."
                    : "A few people are shaping almost all of the plan."}
              </p>
            </div>
            <div
              role="meter"
              aria-label="Fairness index"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={indexPct}
              aria-valuetext={`${indexPct}% — ${FAIRNESS_LABELS[fairness.label]}`}
              className="relative mt-3 h-4 w-full overflow-hidden rounded-full border-2 border-line bg-card"
            >
              <div
                className={cn(
                  "h-full rounded-r-full transition-[width] duration-500",
                  fairness.label === "balanced" ? "bg-lime" : fairness.label === "uneven" ? "bg-sun" : "bg-primary",
                )}
                style={{ width: `${Math.max(3, indexPct)}%` }}
              />
            </div>
          </div>
        )}

        <ul className="space-y-2.5">
          {rows.map((r) => (
            <li key={r.profile.id} className={cn("rounded-xl border-2 px-3 py-2.5", r.boosted ? "border-line bg-sun/35" : "border-line/12 bg-muted/25")}>
              <div className="flex items-center gap-2.5">
                <Avatar name={r.profile.displayName} tone={r.profile.accent} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-bold leading-tight">
                      {r.profile.displayName}
                      {r.profile.id === me.id ? <span className="ml-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">(you)</span> : null}
                    </p>
                    <p className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground">
                      {r.credited} {r.credited === 1 ? "pick" : "picks"}
                    </p>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full border border-line/20 bg-card">
                    <div className="h-full rounded-full bg-secondary" style={{ width: `${(r.credited / maxCredited) * 100}%` }} />
                  </div>
                </div>
              </div>
              {r.boosted ? (
                <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold leading-snug">
                  <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                  <span>
                    Boosted{r.profile.id === me.id ? ` (you have ${myProposals} open ${myProposals === 1 ? "idea" : "ideas"})` : ` — ${r.openIdeas} open ${r.openIdeas === 1 ? "idea" : "ideas"}`}: sorted first on the board and +2 in Plan B. Votes aren’t changed.
                  </span>
                </p>
              ) : null}
            </li>
          ))}
        </ul>

        {!compact ? (
          <div className="space-y-2 border-t-2 border-dashed border-line/25 pt-3 text-xs leading-relaxed text-muted-foreground">
            <p>
              A stop is credited to whoever suggested it. The index measures how evenly those credits are spread: 100% means everyone’s ideas made the plan in equal share.
            </p>
            {boosted.length > 0 ? (
              <p>
                <strong className="font-semibold text-foreground">Boost active:</strong> {boosted.map((b) => b.profile.displayName.split(" ")[0]).join(", ")} {boosted.length === 1 ? "has" : "have"} open ideas but no stop on the plan yet. Sample one of their ideas to even things out.
              </p>
            ) : (
              <p>Nobody is being left out right now — every traveller has at least one idea on the plan, or no open ideas waiting.</p>
            )}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
