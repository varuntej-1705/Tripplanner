"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, ChevronRight, EyeOff, Save, Users } from "lucide-react";
import { CartoonTraveller, MiniAutoRickshaw, type AutoRider } from "@/components/trip/widgets/cartoon-avatar";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import {
  CARTOON_LOOKS,
  CARTOON_LOOK_LABELS,
  type CartoonLook,
  type ItemCompletion,
} from "@/lib/data/types";
import { computeTripProgress, type TripProgress } from "@/lib/domain/completion";
import { COLOR_KEYS, paletteFor, resolveRider } from "@/lib/domain/widgets";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

interface RoadStop {
  id: string;
  done: boolean;
  title: string;
}

function orderedStops(bundle: ReturnType<typeof useTrip>["bundle"], completions: ItemCompletion[]): RoadStop[] {
  const done = new Set(completions.map((c) => c.itemId));
  const sortedDays = [...bundle.days].sort((a, b) => a.date.localeCompare(b.date));
  return sortedDays.flatMap((day) =>
    bundle.items
      .filter((item) => item.dayId === day.id && item.status === "confirmed")
      .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
      .map((item) => ({ id: item.id, done: done.has(item.id), title: item.title })),
  );
}

function headlineFor(progress: TripProgress): string {
  if (progress.totalStops === 0) return "No stops planned yet — ready to roll";
  if (progress.allDone) return `All ${progress.totalStops} stops done — what a ride!`;
  const dayNo = progress.currentDay ? ` · Day ${progress.currentDay.dayNumber}` : "";
  return `${progress.doneStops} of ${progress.totalStops} stops done${dayNo}`;
}

function RoadScene({
  progress,
  stops,
  riders,
  extra,
  large = false,
}: {
  progress: TripProgress;
  stops: RoadStop[];
  riders: AutoRider[];
  extra: number;
  large?: boolean;
}) {
  const reduce = useReducedMotion();
  const start = large ? 28 : 25;
  const end = large ? 72 : 75;
  const pct = start + Math.max(0, Math.min(1, progress.ratio)) * (end - start);
  const markers = stops.length <= 12 && stops.length > 0 ? stops : [];

  const vehicle = (
    <MiniAutoRickshaw riders={riders} extra={extra} />
  );

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-2xl border-2 border-line/60 bg-[linear-gradient(180deg,var(--sky)_0%,var(--background)_72%)] dark:bg-[linear-gradient(180deg,#262633_0%,var(--card)_72%)]",
        large ? "h-[124px]" : "h-[96px]",
      )}
      aria-hidden
    >
      {/* soft dotted sun */}
      <span className="absolute right-4 top-3 size-8 rounded-full bg-sun opacity-70" />
      <span className="absolute right-12 top-6 size-2 rounded-full bg-sun/80" />

      {/* Road dashes */}
      <div
        className={cn(
          "absolute inset-x-4 h-[2px] bg-[repeating-linear-gradient(90deg,var(--line)_0_10px,transparent_10px_20px)] opacity-80",
          large ? "bottom-[15px]" : "bottom-[9px]",
        )}
      />

      {/* Stop markers */}
      {markers.map((stop, i) => {
        const left = start + ((i + 1) / markers.length) * (end - start);
        return (
          <span
            key={stop.id}
            style={{ left: `${left}%` }}
            className={cn(
              "absolute -translate-x-1/2 translate-y-1/2 rounded-full border-2 transition-colors",
              large ? "bottom-[15px]" : "bottom-[9px]",
              stop.done
                ? "size-3 border-primary bg-primary ring-2 ring-background"
                : "size-2.5 border-line bg-card",
            )}
          />
        );
      })}

      {/* Moving auto-rickshaw */}
      {reduce ? (
        <div
          className={cn(
            "absolute -translate-x-1/2",
            large ? "bottom-[4px] w-[150px]" : "bottom-[2px] w-[132px] sm:w-[150px]",
          )}
          style={{ left: `${pct}%` }}
        >
          {vehicle}
        </div>
      ) : (
        <motion.div
          className={cn(
            "absolute -translate-x-1/2",
            large ? "bottom-[4px] w-[150px]" : "bottom-[2px] w-[132px] sm:w-[150px]",
          )}
          initial={false}
          animate={{ left: `${pct}%` }}
          transition={{ type: "spring", stiffness: 110, damping: 18 }}
        >
          <motion.div
            animate={progress.doneStops > 0 ? { y: [0, -1.6, 0] } : undefined}
            transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
          >
            {vehicle}
          </motion.div>
        </motion.div>
      )}
    </div>
  );
}

/** Compact animated Mini Travellers card for the Today page. */
export function MiniTravellers() {
  const { bundle, roster, me } = useTrip();
  const [open, setOpen] = React.useState(false);

  const completions = React.useMemo(() => bundle.completions ?? [], [bundle.completions]);
  const progress = React.useMemo(
    () => computeTripProgress(bundle.days, bundle.items, completions),
    [bundle.days, bundle.items, completions],
  );
  const stops = React.useMemo(() => orderedStops(bundle, completions), [bundle, completions]);

  const riders = React.useMemo<AutoRider[]>(
    () =>
      roster.map(({ profile }) => {
        const saved = bundle.avatars?.find((a) => a.userId === profile.id);
        const rider = resolveRider(profile.id, profile, saved);
        return { userId: profile.id, look: rider.look, color: rider.color };
      }),
    [roster, bundle.avatars],
  );
  const myProfile = roster.find((r) => r.profile.id === me.id)?.profile ?? me;
  const extra = Math.max(0, riders.length - 3);
  const headline = headlineFor(progress);
  const pctDone = Math.round(progress.ratio * 100);

  return (
    <>
      <Card padding="none" className="overflow-hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Open Mini Travellers — ${headline}`}
          className="group block w-full rounded-3xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3.5">
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">
                Mini Travellers
              </p>
              <p className="mt-0.5 truncate font-sans text-sm font-semibold tracking-tight text-foreground">
                {headline}
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-line/70 bg-muted/50 py-1 pl-2.5 pr-1.5 font-mono text-[11px] font-semibold text-foreground">
              {pctDone}%
              <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
            </span>
          </div>

          <div className="px-3 pb-3">
            <RoadScene progress={progress} stops={stops} riders={riders} extra={extra} />
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-line/60 bg-muted/25 px-4 py-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
              <Users className="size-3" aria-hidden />
              {roster.length} {roster.length === 1 ? "rider" : "riders"}
              {myProfile ? ` · ${myProfile.displayName.split(" ")[0]} is on board` : ""}
            </span>
            <span className="font-mono text-[10px] font-medium text-primary">
              {progress.allDone ? "Trip complete" : progress.totalStops === 0 ? "View" : `${progress.doneStops}/${progress.totalStops}`}
            </span>
          </div>
        </button>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        {open ? <MiniTravellersDialog onClose={() => setOpen(false)} /> : null}
      </Dialog>
    </>
  );
}

function MiniTravellersDialog({ onClose }: { onClose: () => void }) {
  const backend = useBackend();
  const { bundle, tripId, roster, me } = useTrip();
  const completions = React.useMemo(() => bundle.completions ?? [], [bundle.completions]);
  const progress = React.useMemo(
    () => computeTripProgress(bundle.days, bundle.items, completions),
    [bundle.days, bundle.items, completions],
  );
  const stops = React.useMemo(() => orderedStops(bundle, completions), [bundle, completions]);

  const riders = React.useMemo<AutoRider[]>(
    () =>
      roster.map(({ profile }) => {
        const saved = bundle.avatars?.find((a) => a.userId === profile.id);
        const rider = resolveRider(profile.id, profile, saved);
        return { userId: profile.id, look: rider.look, color: rider.color };
      }),
    [roster, bundle.avatars],
  );
  const extra = Math.max(0, riders.length - 3);

  const myProfile = roster.find((r) => r.profile.id === me.id)?.profile ?? me;
  const mySaved = bundle.avatars?.find((a) => a.userId === me.id);
  const initial = resolveRider(me.id, myProfile, mySaved);
  const [draftLook, setDraftLook] = React.useState<CartoonLook>(initial.look);
  const [draftColor, setDraftColor] = React.useState(initial.color);
  const dirty = draftLook !== initial.look || draftColor !== initial.color;

  const save = useAction(
    (look: CartoonLook, color: string) => backend.saveMemberAvatar(tripId, { look, color }),
    { success: "Your rider is ready!", invalidate: true },
  );

  const hide = useAction(() => backend.setWidgetHidden(tripId, "mini_travellers", true), {
    success: "Mini Travellers hidden — bring it back from Today",
    invalidate: true,
    onSuccess: onClose,
  });

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">
          Today · under the trip header
        </p>
        <DialogTitle className="font-sans text-2xl font-bold tracking-tight">Mini Travellers</DialogTitle>
        <DialogDescription>
          Your crew rides along as stops get marked done. Pick your own rider below — everyone in the trip sees it.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">{headlineFor(progress)}</p>
            <span className="font-mono text-[11px] text-muted-foreground">
              {progress.doneStops}/{progress.totalStops} · {Math.round(progress.ratio * 100)}%
            </span>
          </div>
          <RoadScene progress={progress} stops={stops} riders={riders} extra={extra} large />
          {progress.currentDay ? (
            <p className="text-xs text-muted-foreground">
              Next up: Day {progress.currentDay.dayNumber} · {progress.currentDay.done}/{progress.currentDay.total} done
            </p>
          ) : progress.allDone ? (
            <p className="text-xs font-medium text-primary">Every stop is done. Legendary ride.</p>
          ) : (
            <p className="text-xs text-muted-foreground">Add stops to the plan and the auto will start rolling.</p>
          )}
        </div>

        {/* All riders on board — one compact chip per member */}
        <ul
          className="scrollbar-none -mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5"
          aria-label={`${roster.length} riders on board`}
        >
          {roster.map(({ profile }) => {
            const saved = bundle.avatars?.find((a) => a.userId === profile.id);
            const rider = resolveRider(profile.id, profile, saved);
            return (
              <li
                key={profile.id}
                title={`${profile.displayName} · ${CARTOON_LOOK_LABELS[rider.look]}`}
                className="flex shrink-0 items-center gap-1.5 rounded-full border border-line/60 bg-muted/25 py-1 pl-1 pr-2.5"
              >
                <CartoonTraveller look={rider.look} color={rider.color} size={28} />
                <span className="max-w-24 truncate text-xs font-semibold text-foreground">
                  {profile.displayName.split(" ")[0]}
                  {profile.id === me.id ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
                </span>
              </li>
            );
          })}
        </ul>

        {/* Rider editor */}
        <section
          aria-labelledby="rider-editor-title"
          className="space-y-3 rounded-2xl border-2 border-dashed border-line/50 bg-muted/20 p-3.5"
        >
          <div className="flex items-center gap-3">
            <CartoonTraveller look={draftLook} color={draftColor} size={56} />
            <div className="min-w-0 flex-1">
              <h3 id="rider-editor-title" className="font-sans text-sm font-bold text-foreground">
                Your rider
              </h3>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                Pick a look and colour. Only you can change your rider.
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Character</p>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Choose your rider character">
              {CARTOON_LOOKS.map((look) => {
                const active = draftLook === look;
                return (
                  <button
                    key={look}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraftLook(look)}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                      active
                        ? "border-primary bg-primary/10 shadow-hard-xs"
                        : "border-line/50 bg-card hover:border-line",
                    )}
                  >
                    <CartoonTraveller look={look} color={draftColor} size={38} />
                    <span className="text-[11px] font-semibold leading-none text-foreground">
                      {CARTOON_LOOK_LABELS[look]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Colour</p>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Choose your rider colour">
              {COLOR_KEYS.map((key) => {
                const palette = paletteFor(key);
                const active = draftColor === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-label={`Use ${key} colour`}
                    aria-pressed={active}
                    onClick={() => setDraftColor(key)}
                    style={{ backgroundColor: palette.bg, color: palette.fg }}
                    className={cn(
                      "flex size-9 items-center justify-center rounded-full border-2 border-line transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      active && "ring-2 ring-ring ring-offset-2 ring-offset-card",
                    )}
                  >
                    {active ? <Check className="size-4" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
          </div>

        </section>
      </div>

      {/* Always-reachable actions so Save never hides below the fold on small phones */}
      <div className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-1 flex items-center justify-between gap-2 border-t border-line/60 bg-card/95 px-5 py-3 backdrop-blur-sm sm:-mx-6 sm:-mb-6 sm:px-6">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="text-muted-foreground"
          disabled={hide.pending}
          onClick={() => void hide.run()}
        >
          {hide.pending ? <Spinner className="size-3.5" /> : <EyeOff aria-hidden />}
          Hide
        </Button>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!dirty || save.pending}
            onClick={() => void save.run(draftLook, draftColor)}
          >
            {save.pending ? <Spinner className="size-3.5" /> : <Save aria-hidden />}
            {save.pending ? "Saving…" : dirty ? "Save rider" : "Saved"}
          </Button>
        </div>
      </div>
    </DialogContent>
  );
}
