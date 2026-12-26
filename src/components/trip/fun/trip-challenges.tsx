"use client";

import * as React from "react";
import { Award, Check, Flame, Trophy } from "lucide-react";
import { toast } from "sonner";
import { useTrip } from "@/components/trip/trip-context";
import { Avatar } from "@/components/ui/controls";
import { Card } from "@/components/ui/card";
import { cityThemeFor } from "@/lib/city-theme";
import { readPassportStamps } from "@/lib/passport";
import { cn } from "@/lib/utils";

interface BonusChallenge {
  id: string;
  title: string;
  hint: string;
  points: number;
  emoji: string;
}

const BONUS_CHALLENGES: BonusChallenge[] = [
  { id: "sunrise", title: "Sunrise starter", hint: "Catch morning light at a stop before 7 AM", points: 35, emoji: "🌅" },
  { id: "street_food", title: "Local bite", hint: "Try a street-food or regional specialty", points: 20, emoji: "🍜" },
  { id: "golden_hour", title: "Golden hour photo", hint: "Snap one group photo at sunset", points: 25, emoji: "📸" },
  { id: "hidden_gem", title: "Hidden gem detour", hint: "Visit a spot not on the main tourist strip", points: 30, emoji: "🗺️" },
  { id: "local_tip", title: "Local recommendation", hint: "Ask a local where they actually eat or hang out", points: 25, emoji: "💬" },
  { id: "chai_break", title: "Unrushed chai break", hint: "Slow down together with zero rush", points: 15, emoji: "☕" },
  { id: "offline_hour", title: "One hour offline", hint: "Phones tucked away for a full hour together", points: 20, emoji: "🌿" },
];

function storageKey(tripId: string, userId: string): string {
  return `quorum-challenges-v1:${tripId}:${userId}`;
}

function readCompleted(tripId: string, userId: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey(tripId, userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function computeChallengeScores(bundle: {
  suggestions: Array<{ proposedBy: string; status: string }>;
  expenses: Array<{ createdBy: string }>;
  settlements: Array<{ fromUser: string; status?: string }>;
  recapPhotos: Array<{ uploadedBy: string }>;
}, rosterIds: string[], tripId: string, myUserId: string) {
  const scores = new Map<
    string,
    { points: number; ideas: number; scheduled: number; expenses: number; photos: number; stamps: number; bonus: number }
  >();
  for (const id of rosterIds) {
    scores.set(id, { points: 0, ideas: 0, scheduled: 0, expenses: 0, photos: 0, stamps: 0, bonus: 0 });
  }

  for (const s of bundle.suggestions) {
    const row = scores.get(s.proposedBy);
    if (!row) continue;
    row.ideas += 1;
    row.points += 10;
    if (s.status === "scheduled") {
      row.scheduled += 1;
      row.points += 20;
    }
  }
  for (const e of bundle.expenses) {
    const row = scores.get(e.createdBy);
    if (!row) continue;
    row.expenses += 1;
    row.points += 15;
  }
  for (const st of bundle.settlements) {
    if ((st.status ?? "confirmed") !== "confirmed") continue;
    const row = scores.get(st.fromUser);
    if (!row) continue;
    row.points += 20;
  }
  for (const ph of bundle.recapPhotos) {
    const row = scores.get(ph.uploadedBy);
    if (!row) continue;
    row.photos += 1;
    row.points += 15;
  }

  // Add local passport stamps & completed bonus challenges for the current user
  const myRow = scores.get(myUserId);
  if (myRow) {
    const stampCount = readPassportStamps(tripId, myUserId).length;
    myRow.stamps = stampCount;
    myRow.points += stampCount * 15;

    const doneIds = readCompleted(tripId, myUserId);
    for (const c of BONUS_CHALLENGES) {
      if (doneIds.includes(c.id)) {
        myRow.bonus += c.points;
        myRow.points += c.points;
      }
    }
  }

  return scores;
}

export function TripChallengesCard() {
  const { bundle, tripId, me, roster } = useTrip();
  const theme = React.useMemo(() => cityThemeFor(bundle.trip.destinationName), [bundle.trip.destinationName]);
  const [tab, setTab] = React.useState<"challenges" | "leaderboard">("challenges");
  const [doneIds, setDoneIds] = React.useState<string[]>([]);
  const [stampRevision, setStampRevision] = React.useState(0);

  React.useEffect(() => {
    const sync = () => {
      setDoneIds(readCompleted(tripId, me.id));
      setStampRevision((r) => r + 1);
    };
    const timer = window.setTimeout(sync, 0);
    window.addEventListener("quorum-passport-updated", sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("quorum-passport-updated", sync);
    };
  }, [tripId, me.id]);

  const toggleChallenge = (challenge: BonusChallenge) => {
    const exists = doneIds.includes(challenge.id);
    const next = exists ? doneIds.filter((id) => id !== challenge.id) : [...doneIds, challenge.id];
    setDoneIds(next);
    try {
      window.localStorage.setItem(storageKey(tripId, me.id), JSON.stringify(next));
    } catch {
      /* ignore */
    }
    if (!exists) toast.success(`+${challenge.points} pts · ${challenge.title}!`);
  };

  const leaderboard = React.useMemo(() => {
    // Depend on stampRevision & doneIds so points refresh live.
    void stampRevision;
    void doneIds;
    const scoreMap = computeChallengeScores(
      bundle,
      roster.map((r) => r.profile.id),
      tripId,
      me.id,
    );
    return roster
      .map(({ profile }) => ({
        profile,
        stats: scoreMap.get(profile.id) ?? {
          points: 0,
          ideas: 0,
          scheduled: 0,
          expenses: 0,
          photos: 0,
          stamps: 0,
          bonus: 0,
        },
      }))
      .sort((a, b) => b.stats.points - a.stats.points || a.profile.displayName.localeCompare(b.profile.displayName));
  }, [bundle, roster, tripId, me.id, stampRevision, doneIds]);

  const myPoints = leaderboard.find((row) => row.profile.id === me.id)?.stats.points ?? 0;
  const maxPoints = Math.max(100, leaderboard[0]?.stats.points ?? 0);

  return (
    <Card padding="none" className="overflow-hidden border border-line/70">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/50 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-xl text-background"
            style={{ backgroundColor: theme.accentHex }}
          >
            <Trophy className="size-4" aria-hidden />
          </span>
          <div>
            <h2 className="font-sans text-base font-semibold leading-tight text-foreground">
              Trip challenges
            </h2>
            <p className="font-mono text-[11px] text-muted-foreground">
              {myPoints} pts · {doneIds.length}/{BONUS_CHALLENGES.length} bonus done
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 rounded-xl border border-line/60 bg-muted/50 p-0.5" role="tablist">
          {(
            [
              { key: "challenges", label: "Tasks" },
              { key: "leaderboard", label: "Board" },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "h-7 rounded-lg px-3 text-xs font-medium transition-colors",
                tab === t.key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4">
        {tab === "challenges" ? (
          <div className="space-y-3">
            <ul className="space-y-2">
              {BONUS_CHALLENGES.map((c) => {
                const done = doneIds.includes(c.id);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-pressed={done}
                      onClick={() => toggleChallenge(c)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        done
                          ? "border-primary/45 bg-primary/10"
                          : "border-line/50 bg-muted/20 hover:bg-muted/40",
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors",
                          done
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-line/70 bg-card",
                        )}
                      >
                        {done ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden /> : null}
                      </span>
                      <span aria-hidden className="text-base">{c.emoji}</span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-xs font-semibold text-foreground", done && "line-through opacity-75")}>
                          {c.title}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">{c.hint}</span>
                      </span>
                      <span className="shrink-0 rounded-full bg-card px-2 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                        +{c.points}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Auto points: idea +10 · scheduled +20 · expense +15 · settled +20 · photo +15 · stamp +15.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {leaderboard.map(({ profile, stats }, idx) => {
              const pct = Math.max(4, Math.round((stats.points / maxPoints) * 100));
              const isMe = profile.id === me.id;
              return (
                <div
                  key={profile.id}
                  className={cn(
                    "space-y-1.5 rounded-xl border px-3.5 py-2.5",
                    isMe ? "border-primary/45 bg-primary/8" : "border-line/50 bg-muted/20",
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-5 shrink-0 items-center justify-center font-mono text-xs font-bold text-muted-foreground">
                      {idx === 0 ? (
                        <Award className="size-4 text-[#fbbf24]" aria-label="1st place" />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <Avatar name={profile.displayName} tone={profile.accent} src={profile.avatarUrl} size="xs" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                      {profile.displayName.split(" ")[0]}
                      {isMe ? " (you)" : ""}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-foreground">
                      <Flame className="size-3 text-primary" aria-hidden /> {stats.points} pts
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{ width: `${pct}%`, backgroundColor: idx === 0 ? theme.accentHex : "var(--primary)" }}
                    />
                  </div>
                  <p className="font-mono text-[10px] text-muted-foreground">
                    {stats.ideas} ideas · {stats.expenses} exp · {stats.photos} photos
                    {isMe && stats.stamps > 0 ? ` · ${stats.stamps} stamps` : ""}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
