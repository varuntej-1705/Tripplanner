"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { CalendarPlus, Dices, Plus, RotateCcw, ThumbsUp, X } from "lucide-react";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cityThemeFor } from "@/lib/city-theme";
import { useAction, useBackend } from "@/lib/hooks/provider";
import type { Suggestion } from "@/lib/data/types";
import { cn } from "@/lib/utils";

const SEGMENT_COLORS = [
  "#8bcf8b",
  "#fdd775",
  "#9280e3",
  "#f7a6c0",
  "#38bdf8",
  "#fb923c",
  "#2dd4bf",
  "#c084fc",
];

interface WheelOption {
  id: string;
  label: string;
  suggestion?: Suggestion;
}

export function SpinWheelDialog({
  open,
  onOpenChange,
  openSuggestions,
  onSchedule,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  openSuggestions: Suggestion[];
  onSchedule?: (suggestion: Suggestion) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <SpinWheelBody
          openSuggestions={openSuggestions}
          onClose={() => onOpenChange(false)}
          onSchedule={onSchedule}
        />
      ) : null}
    </Dialog>
  );
}

function SpinWheelBody({
  openSuggestions,
  onClose,
  onSchedule,
}: {
  openSuggestions: Suggestion[];
  onClose: () => void;
  onSchedule?: (suggestion: Suggestion) => void;
}) {
  const backend = useBackend();
  const reduce = useReducedMotion();
  const { bundle, placeById, canManage, profileOf } = useTrip();
  const theme = React.useMemo(() => cityThemeFor(bundle.trip.destinationName), [bundle.trip.destinationName]);

  const ideaOptions: WheelOption[] = React.useMemo(
    () =>
      openSuggestions.slice(0, 8).map((s) => ({
        id: s.id,
        label: placeById.get(s.placeId)?.name ?? "Idea",
        suggestion: s,
      })),
    [openSuggestions, placeById],
  );

  const [source, setSource] = React.useState<"ideas" | "custom">(ideaOptions.length >= 2 ? "ideas" : "custom");
  const [customItems, setCustomItems] = React.useState<string[]>(["Biryani", "Local café", "Street food", "Dosa"]);
  const [newChoice, setNewChoice] = React.useState("");
  const [rotation, setRotation] = React.useState(0);
  const [spinning, setSpinning] = React.useState(false);
  const [winner, setWinner] = React.useState<WheelOption | null>(null);

  const upvote = useAction(
    (suggestionId: string) => backend.voteSuggestion(suggestionId, 1),
    { invalidate: true, success: "Upvoted the winner!" },
  );

  const options: WheelOption[] =
    source === "ideas"
      ? ideaOptions
      : customItems.map((label, i) => ({ id: `custom-${i}-${label}`, label }));

  const canSpin = options.length >= 2 && !spinning;

  const spin = () => {
    if (!canSpin) return;
    setWinner(null);
    const chosenIdx = Math.floor(Math.random() * options.length);
    const sliceAngle = 360 / options.length;
    // Pointer is at the top (0°). Align center of chosenIdx under the top pointer.
    const targetSliceCenter = chosenIdx * sliceAngle + sliceAngle / 2;
    const normalizedStop = (360 - targetSliceCenter) % 360;

    if (reduce) {
      setRotation(normalizedStop);
      setWinner(options[chosenIdx]!);
      return;
    }

    setSpinning(true);
    const extraTurns = 360 * (5 + Math.floor(Math.random() * 2));
    const currentMod = ((rotation % 360) + 360) % 360;
    const delta = (normalizedStop - currentMod + 360) % 360;
    setRotation((prev) => prev + extraTurns + delta);

    window.setTimeout(() => {
      setSpinning(false);
      setWinner(options[chosenIdx]!);
    }, 3200);
  };

  const addCustom = () => {
    const clean = newChoice.trim().slice(0, 28);
    if (!clean || customItems.length >= 8) return;
    setCustomItems((prev) => [...prev, clean]);
    setNewChoice("");
    setWinner(null);
  };

  const removeCustom = (idx: number) => {
    setCustomItems((prev) => prev.filter((_, i) => i !== idx));
    setWinner(null);
  };

  const size = 252;
  const r = size / 2;
  const sliceAngle = options.length > 0 ? 360 / options.length : 360;

  return (
    <DialogContent className="gap-4 sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Dices className="size-5 text-primary" aria-hidden /> Spin the wheel
        </DialogTitle>
        <DialogDescription className="text-[13px]">
          Can’t decide? Let the wheel pick fairly for the group.
        </DialogDescription>
      </DialogHeader>

      {/* Mode toggle: Open ideas vs Quick custom choices */}
      <div className="grid grid-cols-2 rounded-2xl border border-line/60 bg-muted/50 p-1" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={source === "ideas"}
          disabled={ideaOptions.length < 2}
          onClick={() => {
            setSource("ideas");
            setWinner(null);
          }}
          className={cn(
            "h-9 rounded-xl text-xs font-medium transition-colors disabled:opacity-40",
            source === "ideas" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Open ideas ({ideaOptions.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={source === "custom"}
          onClick={() => {
            setSource("custom");
            setWinner(null);
          }}
          className={cn(
            "h-9 rounded-xl text-xs font-medium transition-colors",
            source === "custom" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Custom choices
        </button>
      </div>

      {/* Wheel */}
      <div className="relative mx-auto flex items-center justify-center py-2">
        {/* Top pointer */}
        <div
          aria-hidden
          className="absolute top-0 z-20 h-0 w-0 border-x-[10px] border-t-[16px] border-x-transparent drop-shadow"
          style={{ borderTopColor: theme.accentHex }}
        />

        <motion.div
          animate={{ rotate: rotation }}
          transition={reduce ? { duration: 0 } : { duration: 3.1, ease: [0.16, 0.88, 0.22, 1] }}
          className="relative rounded-full border-2 border-line/80 shadow-xl"
          style={{ width: size, height: size }}
        >
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
            {options.map((opt, i) => {
              const startRad = ((i * sliceAngle - 90) * Math.PI) / 180;
              const endRad = (((i + 1) * sliceAngle - 90) * Math.PI) / 180;
              const x1 = r + r * Math.cos(startRad);
              const y1 = r + r * Math.sin(startRad);
              const x2 = r + r * Math.cos(endRad);
              const y2 = r + r * Math.sin(endRad);
              const largeArc = sliceAngle > 180 ? 1 : 0;
              const d = `M ${r} ${r} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
              const midDeg = i * sliceAngle + sliceAngle / 2 - 90;
              const labelShort = opt.label.length > 13 ? `${opt.label.slice(0, 12)}…` : opt.label;
              const fill = SEGMENT_COLORS[i % SEGMENT_COLORS.length]!;
              return (
                <g key={opt.id}>
                  <path d={d} fill={fill} stroke="#17171d" strokeWidth="2" />
                  <g transform={`translate(${r}, ${r}) rotate(${midDeg})`}>
                    <text
                      x={r * 0.6}
                      y="4"
                      fill="#17171d"
                      fontSize="11"
                      fontWeight="700"
                      textAnchor="middle"
                      fontFamily="var(--font-sans)"
                    >
                      {labelShort}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>
        </motion.div>

        {/* Center spin hub button */}
        <button
          type="button"
          onClick={spin}
          disabled={!canSpin}
          className="absolute z-10 flex size-16 items-center justify-center rounded-full border-2 border-background bg-foreground font-mono text-xs font-bold uppercase tracking-wider text-background shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:opacity-60"
        >
          {spinning ? "…" : "Spin"}
        </button>
      </div>

      {/* Custom choice editor */}
      {source === "custom" ? (
        <div className="space-y-2.5">
          <div className="flex gap-2">
            <Input
              value={newChoice}
              onChange={(e) => setNewChoice(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustom();
                }
              }}
              placeholder="Add option (e.g. Chaat)"
              maxLength={28}
              className="h-10 text-sm"
            />
            <Button type="button" size="sm" variant="outline" className="h-10 px-3" disabled={customItems.length >= 8} onClick={addCustom}>
              <Plus className="size-4" aria-hidden />
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {customItems.map((item, i) => (
              <span
                key={`${item}-${i}`}
                className="inline-flex items-center gap-1 rounded-full border border-line/60 bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground"
              >
                {item}
                <button
                  type="button"
                  aria-label={`Remove ${item}`}
                  onClick={() => removeCustom(i)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* Winner result card */}
      {winner ? (
        <div className="space-y-3 rounded-2xl border border-primary/40 bg-primary/10 p-4 text-center">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
            Winner
          </p>
          <p className="font-sans text-xl font-bold tracking-tight text-foreground">
            {winner.label}
          </p>
          {winner.suggestion ? (
            <p className="text-xs text-muted-foreground">
              Pitched by {profileOf(winner.suggestion.proposedBy).displayName.split(" ")[0]}
              {winner.suggestion.pitch ? ` · ${winner.suggestion.pitch}` : ""}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {winner.suggestion && canManage && onSchedule ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const s = winner.suggestion!;
                  onClose();
                  onSchedule(s);
                }}
              >
                <CalendarPlus className="size-3.5" aria-hidden /> Schedule it
              </Button>
            ) : winner.suggestion ? (
              <Button type="button" size="sm" disabled={upvote.pending} onClick={() => void upvote.run(winner.suggestion!.id)}>
                <ThumbsUp className="size-3.5" aria-hidden /> Vote yes
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" onClick={spin}>
              <RotateCcw className="size-3.5" aria-hidden /> Spin again
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" className="w-full" disabled={!canSpin} onClick={spin}>
          <Dices className="size-4" aria-hidden />
          {spinning ? "Spinning…" : "Spin for a pick"}
        </Button>
      )}
    </DialogContent>
  );
}
