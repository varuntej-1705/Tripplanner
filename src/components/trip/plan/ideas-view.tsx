"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarPlus,
  Check,
  Clock,
  Dices,
  ExternalLink,
  Lightbulb,
  MapPin,
  Plus,
  Sparkles,
  Layers,
  ThumbsDown,
  ThumbsUp,
  Undo2,
  X,
} from "lucide-react";
import { FairnessPanel } from "@/components/trip/fairness-panel";
import { MoodCheckBar } from "@/components/trip/fun/mood-check";
import { ScratchToRevealCard } from "@/components/trip/fun/scratch-to-reveal";
import { SpinWheelDialog } from "@/components/trip/fun/spin-wheel-dialog";
import { SurpriseMeCard } from "@/components/trip/fun/surprise-me-card";
import { SwipeVoteDeck } from "@/components/trip/fun/swipe-vote-deck";
import { moodByKey, useTripMood } from "@/lib/trip-mood";
import { useTrip } from "@/components/trip/trip-context";
import { CategoryIcon, SegmentedControl } from "@/components/trip/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar, Switch } from "@/components/ui/controls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, Spinner } from "@/components/ui/feedback";
import { FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { minorToInput, parseAmountToMinor } from "@/lib/domain/money";
import { scoreVotes, sortSuggestions } from "@/lib/domain/fairness";
import { formatDayDate, formatDuration, isValidTime } from "@/lib/domain/time";
import {
  CATEGORY_LABELS,
  type Category,
  type Place,
  type Suggestion,
} from "@/lib/data/types";
import { cn } from "@/lib/utils";

const CATEGORIES: Category[] = ["sight", "food", "activity", "nature", "nightlife", "stay", "transport", "other"];

type Filter = "open" | "scheduled" | "closed";

export function IdeasView({ embedded = false }: { embedded?: boolean }) {
  const {
    bundle,
    tripId,
    me,
    canManage,
    fairness,
    placeById,
    dayById,
    profileOf,
    roster,
  } = useTrip();
  const { trip, suggestions, suggestionVotes, days, places } = bundle;
  const sortedDays = React.useMemo(() => [...days].sort((a, b) => a.date.localeCompare(b.date)), [days]);

  const [filter, setFilter] = React.useState<Filter>("open");
  const [swipeMode, setSwipeMode] = React.useState(true);
  const [wheelOpen, setWheelOpen] = React.useState(false);
  const [addOpen, setAddOpen] = React.useState(false);
  const [scheduling, setScheduling] = React.useState<Suggestion | null>(null);
  const [closing, setClosing] = React.useState<{ suggestion: Suggestion; mode: "decline" | "withdraw" } | null>(null);
  const [moodKey] = useTripMood(tripId);
  const activeMood = moodByKey(moodKey);

  const voteStats = React.useMemo(() => scoreVotes(suggestionVotes), [suggestionVotes]);

  const openRanked = React.useMemo(() => {
    const open = suggestions.filter((s) => s.status === "open");
    const ranked = sortSuggestions(
      open.map((suggestion) => ({ suggestion, score: voteStats.get(suggestion.id)?.score ?? 0 })),
      fairness,
    ).map((r) => r.suggestion);
    if (!activeMood) return ranked;
    const boosted = new Set(activeMood.boostedCategories);
    return [...ranked].sort((a, b) => {
      const aMatch = boosted.has(placeById.get(a.placeId)?.category ?? "other") ? 1 : 0;
      const bMatch = boosted.has(placeById.get(b.placeId)?.category ?? "other") ? 1 : 0;
      return bMatch - aMatch;
    });
  }, [suggestions, voteStats, fairness, activeMood, placeById]);

  const scheduled = React.useMemo(
    () => suggestions.filter((s) => s.status === "scheduled").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [suggestions],
  );
  const closed = React.useMemo(
    () =>
      suggestions
        .filter((s) => s.status === "declined" || s.status === "withdrawn")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [suggestions],
  );

  const boostedUsers = roster.filter((r) => fairness.boostedIds.includes(r.profile.id));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {embedded ? (
          <p className="font-mono text-xs text-muted-foreground">
            {openRanked.length} open {openRanked.length === 1 ? "idea" : "ideas"} · {roster.length} voters
          </p>
        ) : (
          <div className="min-w-0">
            <p className="font-mono text-xs text-primary">Ideas & voting</p>
            <h1 className="mt-1 font-sans text-2xl font-semibold tracking-tight">Ideas board</h1>
          </div>
        )}
        <Button size={embedded ? "sm" : "default"} onClick={() => setAddOpen(true)}>
          <Plus aria-hidden /> Add idea
        </Button>
      </div>

      {boostedUsers.length > 0 && openRanked.length > 0 ? (
        <details className="rounded-2xl border border-line/60 bg-muted/25 px-4 py-2.5">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            Fairness boost active for {boostedUsers.map((b) => b.profile.displayName.split(" ")[0]).join(", ")}
          </summary>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            They have open ideas but nothing on the plan yet, so their ideas sort first. Vote counts are never changed.
          </p>
        </details>
      ) : null}

      <MoodCheckBar tripId={tripId} />

      <div className="space-y-4">
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl<Filter>
              ariaLabel="Filter ideas"
              value={filter}
              onChange={(next) => {
                setFilter(next);
                if (next !== "open") setSwipeMode(false);
              }}
              options={[
                { value: "open", label: `Open · ${openRanked.length}` },
                { value: "scheduled", label: `Scheduled · ${scheduled.length}` },
                { value: "closed", label: `Closed · ${closed.length}` },
              ]}
            />
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setWheelOpen(true)}
              >
                <Dices className="size-3.5" aria-hidden /> Spin
              </Button>
              {filter === "open" && openRanked.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant={swipeMode ? "outline" : "default"}
                  onClick={() => setSwipeMode((v) => !v)}
                >
                  <Layers className="size-3.5" aria-hidden />
                  {swipeMode ? "List" : "Swipe"}
                </Button>
              ) : null}
            </div>
          </div>

          {filter === "open" ? (
            openRanked.length === 0 ? (
              <div className="space-y-4">
                <EmptyState
                  tone="dashed"
                  icon={<Lightbulb aria-hidden />}
                  title="No open ideas right now"
                  description="Pitch a spot, or tap Surprise me below to discover one nearby."
                  action={
                    <Button onClick={() => setAddOpen(true)}>
                      <Plus aria-hidden /> Pitch an idea
                    </Button>
                  }
                />
                <SurpriseMeCard />
                <ScratchToRevealCard />
              </div>
            ) : swipeMode ? (
              <div className="space-y-5">
                <SwipeVoteDeck
                  suggestions={openRanked}
                  onExit={() => setSwipeMode(false)}
                  onSchedule={canManage ? (s) => setScheduling(s) : undefined}
                />
                <SurpriseMeCard />
                <ScratchToRevealCard />
              </div>
            ) : (
              <ul className="space-y-4">
                {openRanked.map((s, i) => (
                  <IdeaCard
                    key={s.id}
                    suggestion={s}
                    place={placeById.get(s.placeId)}
                    rank={i + 1}
                    votes={suggestionVotes.filter((v) => v.suggestionId === s.id)}
                    score={voteStats.get(s.id) ?? { score: 0, up: 0, down: 0 }}
                    myUserId={me.id}
                    boosted={fairness.boostedIds.includes(s.proposedBy)}
                    canManage={canManage}
                    proposerName={profileOf(s.proposedBy).displayName}
                    proposerAccent={profileOf(s.proposedBy).accent}
                    preferredDayLabel={s.preferredDayId && dayById.has(s.preferredDayId) ? `Prefers Day ${sortedDays.findIndex((d) => d.id === s.preferredDayId) + 1} · ${formatDayDate(dayById.get(s.preferredDayId)!.date)}` : null}
                    currency={trip.currency}
                    onSchedule={() => setScheduling(s)}
                    onClose={(mode) => setClosing({ suggestion: s, mode })}
                  />
                ))}
              </ul>
            )
          ) : filter === "scheduled" ? (
            scheduled.length === 0 ? (
              <EmptyState tone="dashed" icon={<CalendarPlus aria-hidden />} title="Nothing from the board on the plan yet" description="When a planner schedules an idea, it moves here and appears on that day’s itinerary." />
            ) : (
              <ul className="space-y-3">
                {scheduled.map((s) => {
                  const place = placeById.get(s.placeId);
                  return (
                    <li key={s.id}>
                      <Card padding="sm" className="flex flex-wrap items-start gap-3">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border-2 border-line bg-lime text-lime-foreground shadow-hard-xs">
                          <Check className="size-5" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-extrabold leading-tight">{place?.name ?? "Idea"}</h3>
                            <Badge variant="lime">On the plan</Badge>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">{s.outcome ?? "Scheduled"}</p>
                          <p className="mt-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Pitched by {profileOf(s.proposedBy).displayName.split(" ")[0]}
                          </p>
                        </div>
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/trips/${tripId}`}>
                            View plan <ArrowUpRight aria-hidden />
                          </Link>
                        </Button>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            )
          ) : closed.length === 0 ? (
            <EmptyState tone="dashed" icon={<X aria-hidden />} title="No closed ideas" description="Declined and withdrawn ideas will be listed here with their outcome, so the history stays clear." />
          ) : (
            <ul className="space-y-3">
              {closed.map((s) => {
                const place = placeById.get(s.placeId);
                return (
                  <li key={s.id}>
                    <Card padding="sm" className="flex flex-wrap items-start gap-3 bg-muted/30">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border-2 border-line/30 bg-card text-muted-foreground">
                        {s.status === "declined" ? <X className="size-5" aria-hidden /> : <Undo2 className="size-5" aria-hidden />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold leading-tight">{place?.name ?? "Idea"}</h3>
                          <Badge variant={s.status === "declined" ? "outline" : "muted"}>{s.status === "declined" ? "Declined" : "Withdrawn"}</Badge>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">{s.outcome ?? (s.status === "declined" ? "Not this time" : "Withdrawn")}</p>
                        <p className="mt-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Pitched by {profileOf(s.proposedBy).displayName.split(" ")[0]}
                        </p>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <details className="rounded-2xl border border-line/60 bg-muted/20 px-4 py-3">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            How fair voting works
          </summary>
          <div className="pt-3">
            <FairnessPanel compact />
          </div>
        </details>
      </div>

      <SpinWheelDialog
        open={wheelOpen}
        onOpenChange={setWheelOpen}
        openSuggestions={openRanked}
        onSchedule={canManage ? (s) => setScheduling(s) : undefined}
      />
      <AddIdeaDialog open={addOpen} onOpenChange={setAddOpen} places={places} />

      {scheduling ? (
        <ScheduleDialog
          suggestion={scheduling}
          place={placeById.get(scheduling.placeId)}
          sortedDays={sortedDays}
          defaultDayId={scheduling.preferredDayId ?? sortedDays.find((d) => d.date >= new Date().toISOString().slice(0, 10))?.id ?? sortedDays[0]?.id ?? ""}
          onClose={() => setScheduling(null)}
        />
      ) : null}

      {closing ? (
        <CloseIdeaDialog
          suggestion={closing.suggestion}
          place={placeById.get(closing.suggestion.placeId)}
          mode={closing.mode}
          onClose={() => setClosing(null)}
        />
      ) : null}
    </div>
  );
}

function IdeaCard({
  suggestion,
  place,
  rank,
  votes,
  score,
  myUserId,
  boosted,
  canManage,
  proposerName,
  proposerAccent,
  preferredDayLabel,
  currency,
  onSchedule,
  onClose,
}: {
  suggestion: Suggestion;
  place: Place | undefined;
  rank: number;
  votes: Array<{ userId: string; value: 1 | -1 }>;
  score: { score: number; up: number; down: number };
  myUserId: string;
  boosted: boolean;
  canManage: boolean;
  proposerName: string;
  proposerAccent?: string | null;
  preferredDayLabel: string | null;
  currency: string;
  onSchedule: () => void;
  onClose: (mode: "decline" | "withdraw") => void;
}) {
  const backend = useBackend();
  const { roster, nameOf } = useTrip();
  const vote = useAction((value: 1 | -1 | 0) => backend.voteSuggestion(suggestion.id, value));
  const myVote = votes.find((v) => v.userId === myUserId)?.value ?? 0;
  const upVoters = votes.filter((v) => v.value === 1).map((v) => nameOf(v.userId));
  const downVoters = votes.filter((v) => v.value === -1).map((v) => nameOf(v.userId));
  const isMine = suggestion.proposedBy === myUserId;
  const canWithdraw = isMine || canManage;

  // Clicking the vote you already cast withdraws it.
  const cast = (value: 1 | -1) => void vote.run(myVote === value ? 0 : value);

  return (
    <li>
      <article className="relative rounded-2xl border-2 border-line bg-card p-4 shadow-hard-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-hard sm:p-5">
        {boosted ? (
          <span className="absolute -top-3 right-4 inline-flex items-center gap-1 rounded-full border-2 border-line bg-sun px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-sun-foreground shadow-hard-xs">
            <Sparkles className="size-3" aria-hidden /> Boosted
          </span>
        ) : null}
        <div className="flex items-start gap-3.5">
          <div className="flex shrink-0 flex-col items-center gap-1.5">
            <span className="flex size-9 items-center justify-center rounded-xl border-2 border-line bg-foreground font-mono text-sm font-bold text-background shadow-hard-xs">
              {rank}
            </span>
            {place ? (
              <span className="flex size-9 items-center justify-center rounded-xl border-2 border-line bg-sky text-sky-foreground">
                <CategoryIcon category={place.category} className="size-4" />
              </span>
            ) : null}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="eyebrow text-muted-foreground">
                  {place ? CATEGORY_LABELS[place.category] : "Idea"}
                  {place?.indoor ? " · Indoors" : ""}
                </p>
                <h3 className="mt-0.5 text-xl font-extrabold leading-tight tracking-tight">{place?.name ?? "Idea"}</h3>
                {place?.address ? (
                  <p className="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {place.address}
                  </p>
                ) : null}
              </div>

              {/* Vote widget */}
              <div className="flex shrink-0 items-center gap-1 rounded-xl border-2 border-line bg-muted/40 p-1" role="group" aria-label={`Vote on ${place?.name ?? "this idea"}`}>
                <button
                  type="button"
                  aria-label={myVote === 1 ? "Remove your upvote" : "Upvote this idea"}
                  aria-pressed={myVote === 1}
                  disabled={vote.pending}
                  onClick={() => cast(1)}
                  className={cn(
                    "flex h-10 w-11 flex-col items-center justify-center rounded-lg border-2 transition-colors focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:opacity-50",
                    myVote === 1 ? "border-line bg-lime text-lime-foreground shadow-hard-xs" : "border-transparent hover:bg-card",
                  )}
                >
                  <ThumbsUp className="size-4" aria-hidden />
                </button>
                <span className="min-w-8 text-center font-display text-2xl leading-none" aria-live="polite">
                  {score.score > 0 ? `+${score.score}` : score.score}
                </span>
                <button
                  type="button"
                  aria-label={myVote === -1 ? "Remove your downvote" : "Downvote this idea"}
                  aria-pressed={myVote === -1}
                  disabled={vote.pending}
                  onClick={() => cast(-1)}
                  className={cn(
                    "flex h-10 w-11 flex-col items-center justify-center rounded-lg border-2 transition-colors focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:opacity-50",
                    myVote === -1 ? "border-line bg-primary text-primary-foreground shadow-hard-xs" : "border-transparent hover:bg-card",
                  )}
                >
                  <ThumbsDown className="size-4" aria-hidden />
                </button>
              </div>
            </div>

            {suggestion.pitch ? <p className="mt-2.5 text-sm leading-relaxed text-foreground/90">“{suggestion.pitch}”</p> : null}

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Avatar name={proposerName} tone={proposerAccent} size="xs" />
                <span>
                  <strong className="font-bold text-foreground">{proposerName.split(" ")[0]}</strong> pitched this
                </span>
              </span>
              {place?.estimatedDurationMinutes ? (
                <span className="inline-flex items-center gap-1"><Clock className="size-3.5" aria-hidden /> ~{formatDuration(place.estimatedDurationMinutes)}</span>
              ) : null}
              {place?.estimatedCostMinor !== null && place?.estimatedCostMinor !== undefined ? (
                <span className="font-mono font-semibold">
                  ~{new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 }).format(place.estimatedCostMinor / 100)} pp
                </span>
              ) : null}
              {preferredDayLabel ? <span className="inline-flex items-center gap-1"><CalendarPlus className="size-3.5" aria-hidden /> {preferredDayLabel}</span> : null}
              {place?.externalUrl ? (
                <a href={place.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-2 hover:opacity-80">
                  Website <ExternalLink className="size-3" aria-hidden />
                </a>
              ) : null}
            </div>

            <p className="mt-2.5 font-mono text-[11px] font-medium leading-relaxed text-muted-foreground">
              {upVoters.length > 0 ? <span className="text-foreground">For: {upVoters.join(", ")}</span> : <span>No upvotes yet</span>}
              {downVoters.length > 0 ? <span> · Against: {downVoters.join(", ")}</span> : null}
              {upVoters.length === 0 && downVoters.length === 0 ? " — be the first to vote." : ""}
              {" · "}
              {roster.length - upVoters.length - downVoters.length} yet to vote
            </p>

            {canManage || canWithdraw ? (
              <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t-2 border-dashed border-line/15 pt-3">
                {canManage ? (
                  <Button type="button" size="sm" onClick={onSchedule}>
                    <CalendarPlus aria-hidden /> Schedule…
                  </Button>
                ) : null}
                {canManage ? (
                  <Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => onClose("decline")}>
                    <X aria-hidden /> Decline
                  </Button>
                ) : null}
                {canWithdraw ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => onClose("withdraw")}>
                    <Undo2 aria-hidden /> Withdraw
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </article>
    </li>
  );
}

function AddIdeaDialog({
  open,
  onOpenChange,
  places,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  places: Place[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Mount a clean form each time the dialog opens. */}
      {open ? <AddIdeaForm onOpenChange={onOpenChange} places={places} /> : null}
    </Dialog>
  );
}

function AddIdeaForm({ onOpenChange, places }: { onOpenChange: (v: boolean) => void; places: Place[] }) {
  const { tripId, bundle } = useTrip();
  const { days, trip } = bundle;
  const orderedDays = React.useMemo(() => [...days].sort((a, b) => a.date.localeCompare(b.date)), [days]);

  const [name, setName] = React.useState("");
  const [category, setCategory] = React.useState<Category>("sight");
  const [pitch, setPitch] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [dayId, setDayId] = React.useState("none");
  const [indoor, setIndoor] = React.useState(false);
  const [duration, setDuration] = React.useState("");
  const [cost, setCost] = React.useState("");
  const [lat, setLat] = React.useState("");
  const [lng, setLng] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const backend = useBackend();
  const save = useAction(
    (payload: Parameters<typeof backend.addSuggestion>[0]) => backend.addSuggestion(payload),
    { success: "Idea pitched — the group can vote on it now", onSuccess: () => onOpenChange(false) },
  );

  const pickExisting = (value: string) => {
    if (value === "new") return;
    const place = places.find((p) => p.id === value);
    if (!place) return;
    setName(place.name);
    setCategory(place.category);
    setAddress(place.address ?? "");
    setIndoor(place.indoor);
    setDuration(place.estimatedDurationMinutes ? String(place.estimatedDurationMinutes) : "");
    setCost(place.estimatedCostMinor !== null ? minorToInput(place.estimatedCostMinor, trip.currency) : "");
    setLat(place.lat !== null ? String(place.lat) : "");
    setLng(place.lng !== null ? String(place.lng) : "");
    setUrl(place.externalUrl ?? "");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 2) next.name = "Give the place a name (at least 2 characters).";
    else if (trimmedName.length > 80) next.name = "Keep the name to 80 characters or fewer.";
    if (pitch.trim().length > 280) next.pitch = "Keep your pitch to 280 characters or fewer.";
    if (address.trim().length > 160) next.address = "Keep the address to 160 characters or fewer.";
    if (url.trim()) {
      try {
        const parsed = new URL(url.trim());
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") next.url = "Use a link that starts with http:// or https://.";
      } catch {
        next.url = "That doesn’t look like a full web address.";
      }
    }
    let durationNum: number | null = null;
    if (duration.trim()) {
      durationNum = Number(duration);
      if (!Number.isFinite(durationNum) || !Number.isInteger(durationNum) || durationNum < 15 || durationNum > 1440) {
        next.duration = "Enter 15–1440 whole minutes, or leave blank.";
      }
    }
    let costMinor: number | null = null;
    if (cost.trim()) {
      costMinor = parseAmountToMinor(cost, trip.currency);
      if (costMinor === null) next.cost = "Enter an amount like 12.50, or leave it blank.";
    }
    const hasLat = lat.trim() !== "";
    const hasLng = lng.trim() !== "";
    let latNum: number | null = null;
    let lngNum: number | null = null;
    if (hasLat !== hasLng) {
      next.lat = "Enter both latitude and longitude, or neither.";
      next.lng = "Enter both latitude and longitude, or neither.";
    } else if (hasLat && hasLng) {
      latNum = Number(lat);
      lngNum = Number(lng);
      if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) next.lat = "Latitude must be between −90 and 90.";
      if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) next.lng = "Longitude must be between −180 and 180.";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await save.run({
      tripId,
      name: trimmedName,
      category,
      address: address.trim() || null,
      lat: latNum,
      lng: lngNum,
      externalUrl: url.trim() || null,
      pitch: pitch.trim() || null,
      preferredDayId: dayId === "none" ? null : dayId,
      indoor,
      estimatedCostMinor: costMinor,
      estimatedDurationMinutes: durationNum,
    });
  };

  return (
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Pitch an idea</DialogTitle>
          <DialogDescription>
            Share somewhere you’d love the group to go. Everyone can vote, and a planner can add it to a day.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {places.length > 0 ? (
            <div className="space-y-1.5">
              <Label htmlFor="idea-copy">Start from a place you’ve already collected (optional)</Label>
              <Select defaultValue="new" onValueChange={pickExisting}>
                <SelectTrigger id="idea-copy">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="new">Type a new place</SelectItem>
                  {places.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldHint>Use this to put an existing place up for a vote again.</FieldHint>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-[1.4fr_0.6fr]">
            <div className="space-y-1.5">
              <Label htmlFor="idea-name">Place name</Label>
              <Input id="idea-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Time Out Market" aria-invalid={!!errors.name || undefined} aria-describedby={errors.name ? "idea-name-error" : undefined} />
              {errors.name ? <FieldError id="idea-name-error">{errors.name}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="idea-category">Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as Category)}>
                <SelectTrigger id="idea-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="idea-pitch">Why you love it (optional)</Label>
            <Textarea id="idea-pitch" value={pitch} onChange={(e) => setPitch(e.target.value)} rows={3} maxLength={280} placeholder="One or two lines to win the group over…" aria-invalid={!!errors.pitch || undefined} aria-describedby={errors.pitch ? "idea-pitch-error" : "idea-pitch-hint"} />
            {errors.pitch ? <FieldError id="idea-pitch-error">{errors.pitch}</FieldError> : <FieldHint id="idea-pitch-hint">{pitch.length}/280</FieldHint>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="idea-address">Address (optional)</Label>
              <Input id="idea-address" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={160} placeholder="Rua da Ribeira Nova 44" aria-invalid={!!errors.address || undefined} />
              {errors.address ? <FieldError>{errors.address}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="idea-url">Website (optional)</Label>
              <Input id="idea-url" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" placeholder="https://…" aria-invalid={!!errors.url || undefined} />
              {errors.url ? <FieldError>{errors.url}</FieldError> : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="idea-day">Preferred day</Label>
              <Select value={dayId} onValueChange={setDayId}>
                <SelectTrigger id="idea-day">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Any day</SelectItem>
                  {orderedDays.map((d, i) => (
                    <SelectItem key={d.id} value={d.id}>
                      Day {i + 1} · {formatDayDate(d.date)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="idea-duration">Typical visit (min)</Label>
              <Input id="idea-duration" type="number" inputMode="numeric" min={15} max={1440} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="60" aria-invalid={!!errors.duration || undefined} />
              {errors.duration ? <FieldError>{errors.duration}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="idea-cost">Cost pp ({trip.currency})</Label>
              <Input id="idea-cost" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" aria-invalid={!!errors.cost || undefined} />
              {errors.cost ? <FieldError>{errors.cost}</FieldError> : null}
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-xl border-2 border-line/15 bg-muted/35 px-3.5 py-3">
            <div>
              <p className="text-sm font-bold leading-tight">Indoors</p>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">Sheltered from rain and heat. Plan B swaps outdoor stops for indoor ideas first.</p>
            </div>
            <Switch checked={indoor} onCheckedChange={setIndoor} aria-label="Indoor place" />
          </div>

          <details className="rounded-xl border-2 border-line/15 bg-muted/25 px-3.5 py-3">
            <summary className="cursor-pointer text-sm font-bold">Pin it on the map (optional)</summary>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Without coordinates the idea still works, but it won’t appear on the map or in walking-time estimates.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="idea-lat">Latitude</Label>
                <Input id="idea-lat" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="38.7069" aria-invalid={!!errors.lat || undefined} />
                {errors.lat ? <FieldError>{errors.lat}</FieldError> : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="idea-lng">Longitude</Label>
                <Input id="idea-lng" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="-9.1466" aria-invalid={!!errors.lng || undefined} />
                {errors.lng ? <FieldError>{errors.lng}</FieldError> : null}
              </div>
            </div>
          </details>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.pending}>
              {save.pending ? <Spinner className="size-4" /> : <Plus aria-hidden />} {save.pending ? "Pitching…" : "Pitch it"}
            </Button>
          </DialogFooter>
        </form>
    </DialogContent>
  );
}

function ScheduleDialog({
  suggestion,
  place,
  sortedDays,
  defaultDayId,
  onClose,
}: {
  suggestion: Suggestion;
  place: Place | undefined;
  sortedDays: Array<{ id: string; date: string; title: string | null }>;
  defaultDayId: string;
  onClose: () => void;
}) {
  const backend = useBackend();
  const [dayId, setDayId] = React.useState(defaultDayId);
  const [duration, setDuration] = React.useState(String(place?.estimatedDurationMinutes ?? 60));
  const [hasFixed, setHasFixed] = React.useState(false);
  const [fixedStartTime, setFixedStartTime] = React.useState("10:00");
  const [isFixed, setIsFixed] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const save = useAction(
    (input: { suggestionId: string; dayId: string; durationMinutes: number; fixedStartTime: string | null; isFixed: boolean }) =>
      backend.scheduleSuggestion(input),
    { success: "Added to the plan", onSuccess: onClose },
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!dayId) next.dayId = "Pick a day.";
    const dur = Number(duration);
    if (duration.trim() === "" || !Number.isFinite(dur) || !Number.isInteger(dur) || dur < 15 || dur > 1440) {
      next.duration = "Enter 15–1440 whole minutes.";
    }
    if (hasFixed && !isValidTime(fixedStartTime)) next.fixedStartTime = "Enter a time as HH:MM.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    await save.run({
      suggestionId: suggestion.id,
      dayId,
      durationMinutes: dur,
      fixedStartTime: hasFixed ? fixedStartTime : null,
      isFixed,
    });
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Schedule “{place?.name ?? "idea"}”</DialogTitle>
          <DialogDescription>
            It becomes a stop on the day you choose and is credited to {place ? "whoever pitched it" : "its proposer"}. You can fine-tune the time on the Plan tab.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sched-day">Day</Label>
              <Select value={dayId} onValueChange={setDayId}>
                <SelectTrigger id="sched-day" aria-invalid={!!errors.dayId || undefined}>
                  <SelectValue placeholder="Pick a day" />
                </SelectTrigger>
                <SelectContent>
                  {sortedDays.map((d, i) => (
                    <SelectItem key={d.id} value={d.id}>
                      Day {i + 1} · {formatDayDate(d.date)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.dayId ? <FieldError>{errors.dayId}</FieldError> : <FieldHint>Added at the end of the day; drag to reorder later.</FieldHint>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sched-duration">How long? (minutes)</Label>
              <Input id="sched-duration" type="number" inputMode="numeric" min={15} max={1440} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} aria-invalid={!!errors.duration || undefined} />
              {errors.duration ? <FieldError>{errors.duration}</FieldError> : null}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border-2 border-line/15 bg-muted/35 p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold leading-tight">Fixed start time</p>
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">For timed entries or bookings.</p>
              </div>
              <Switch checked={hasFixed} onCheckedChange={setHasFixed} aria-label="Has a fixed start time" />
            </div>
            {hasFixed ? (
              <div className="space-y-1.5">
                <Label htmlFor="sched-fixed">Starts at</Label>
                <Input id="sched-fixed" type="time" value={fixedStartTime} onChange={(e) => setFixedStartTime(e.target.value)} className="max-w-40" aria-invalid={!!errors.fixedStartTime || undefined} />
                {errors.fixedStartTime ? <FieldError>{errors.fixedStartTime}</FieldError> : null}
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-3 border-t-2 border-dashed border-line/20 pt-3">
              <div>
                <p className="text-sm font-bold leading-tight">Anchor stop</p>
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">Plan B will never move, shorten or cancel it.</p>
              </div>
              <Switch checked={isFixed} onCheckedChange={setIsFixed} aria-label="Anchor stop" />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.pending}>
              {save.pending ? <Spinner className="size-4" /> : <CalendarPlus aria-hidden />} {save.pending ? "Adding…" : "Add to the plan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CloseIdeaDialog({
  suggestion,
  place,
  mode,
  onClose,
}: {
  suggestion: Suggestion;
  place: Place | undefined;
  mode: "decline" | "withdraw";
  onClose: () => void;
}) {
  const backend = useBackend();
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const close = useAction(
    (status: "declined" | "withdrawn", outcome: string | null) => backend.setSuggestionStatus(suggestion.id, status, outcome),
    {
      success: mode === "decline" ? "Idea declined" : "Idea withdrawn",
      onSuccess: onClose,
    },
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length > 120) {
      setError("Keep the reason to 120 characters or fewer.");
      return;
    }
    await close.run(mode === "decline" ? "declined" : "withdrawn", reason.trim() || null);
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{mode === "decline" ? "Decline this idea?" : "Withdraw this idea?"}</DialogTitle>
          <DialogDescription>
            {mode === "decline"
              ? `“${place?.name ?? "This idea"}” moves off the open board with a short reason. The proposer can see it in the closed list.`
              : `“${place?.name ?? "This idea"}” will be taken off the board. Votes on it stop counting toward the plan.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="close-reason">{mode === "decline" ? "Reason (optional)" : "Note (optional)"}</Label>
            <Input
              id="close-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              maxLength={120}
              placeholder={mode === "decline" ? "e.g. We can’t fit it into this trip" : "e.g. Found somewhere better"}
              aria-invalid={!!error || undefined}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Keep it open
            </Button>
            <Button type="submit" variant={mode === "decline" ? "destructive" : "default"} disabled={close.pending}>
              {close.pending ? <Spinner className="size-4" /> : mode === "decline" ? <X aria-hidden /> : <Undo2 aria-hidden />}
              {close.pending ? "Saving…" : mode === "decline" ? "Decline idea" : "Withdraw idea"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
