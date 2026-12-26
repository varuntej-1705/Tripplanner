"use client";

import * as React from "react";
import { X } from "lucide-react";
import { TRIP_MOODS, moodByKey, useTripMood } from "@/lib/trip-mood";
import { cn } from "@/lib/utils";

/**
 * Compact group mood check chip bar.
 * Choosing a mood re-orders Swipe-to-vote / Ideas and guides "Surprise me" suggestions live.
 */
export function MoodCheckBar({ tripId }: { tripId: string }) {
  const [mood, setMood] = useTripMood(tripId);
  const active = moodByKey(mood);

  return (
    <div className="space-y-2 rounded-2xl border border-line/60 bg-card/60 px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-medium text-muted-foreground">
          Group mood check
        </span>
        {active ? (
          <button
            type="button"
            onClick={() => setMood(null)}
            className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-foreground"
          >
            <X className="size-3" aria-hidden /> Reset
          </button>
        ) : (
          <span className="font-mono text-[11px] text-muted-foreground/80">
            Optional
          </span>
        )}
      </div>

      <div
        role="radiogroup"
        aria-label="Pick the group mood"
        className="scrollbar-none -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5"
      >
        {TRIP_MOODS.map((m) => {
          const selected = mood === m.key;
          return (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setMood(selected ? null : m.key)}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                selected
                  ? "border-transparent text-background"
                  : "border-line/60 bg-muted/40 text-foreground hover:bg-muted",
              )}
              style={selected ? { backgroundColor: m.accentHex } : undefined}
            >
              <span aria-hidden>{m.emoji}</span>
              <span>{m.label}</span>
            </button>
          );
        })}
      </div>

      {active ? (
        <p className="text-xs leading-snug text-muted-foreground">
          <strong className="font-medium text-foreground">{active.label} mode:</strong> {active.effect}
        </p>
      ) : null}
    </div>
  );
}
