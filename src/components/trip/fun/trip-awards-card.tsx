"use client";

import * as React from "react";
import { Award } from "lucide-react";
import { useTrip } from "@/components/trip/trip-context";
import { Avatar } from "@/components/ui/controls";
import { Card } from "@/components/ui/card";

/** End-of-trip fun awards computed strictly from real trip activity. */
export function TripAwardsCard() {
  const { bundle, roster } = useTrip();

  const awards = React.useMemo(() => {
    const out: Array<{ title: string; emoji: string; userId: string; detail: string }> = [];
    const byCount = (ids: string[]) => {
      const m = new Map<string, number>();
      for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    };

    const topPitcher = byCount(bundle.suggestions.map((s) => s.proposedBy));
    if (topPitcher) {
      out.push({ title: "Scout of the trip", emoji: "🧭", userId: topPitcher[0], detail: `${topPitcher[1]} ideas pitched` });
    }
    const topLogger = byCount(bundle.expenses.map((e) => e.createdBy));
    if (topLogger) {
      out.push({ title: "Fair split hero", emoji: "🧾", userId: topLogger[0], detail: `${topLogger[1]} bills logged` });
    }
    const topPhoto = byCount(bundle.recapPhotos.map((p) => p.uploadedBy));
    if (topPhoto) {
      out.push({ title: "Memory keeper", emoji: "📸", userId: topPhoto[0], detail: `${topPhoto[1]} photos shared` });
    }
    return out;
  }, [bundle]);

  if (awards.length === 0) return null;

  return (
    <Card className="space-y-3 p-5">
      <div className="flex items-center gap-2">
        <Award className="size-4 text-primary" aria-hidden />
        <h2 className="font-sans text-base font-semibold text-foreground">Trip awards</h2>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-3">
        {awards.map((a) => {
          const profile = roster.find((r) => r.profile.id === a.userId)?.profile;
          if (!profile) return null;
          return (
            <div key={a.title} className="flex items-center gap-2.5 rounded-2xl border border-line/60 bg-muted/25 p-3">
              <Avatar name={profile.displayName} tone={profile.accent} src={profile.avatarUrl} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground">{a.emoji} {a.title}</p>
                <p className="truncate text-[11px] text-muted-foreground">{profile.displayName.split(" ")[0]} · {a.detail}</p>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
