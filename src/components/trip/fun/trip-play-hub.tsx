"use client";

import * as React from "react";
import {
  Camera,
  Check,
  ExternalLink,
  Gamepad2,
  Music,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useTrip } from "@/components/trip/trip-context";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type PlayTab = "quiz" | "bingo" | "hunt" | "likely" | "tod" | "charades" | "playlist";

const QUIZ = [
  { q: "Which Indian city is known as the Pink City?", options: ["Udaipur", "Jaipur", "Jodhpur", "Bikaner"], ans: 1 },
  { q: "Which emergency number works across all of India?", options: ["911", "112", "119", "999"], ans: 1 },
  { q: "Which state is famous for backwaters & houseboats?", options: ["Goa", "Kerala", "Odisha", "Assam"], ans: 1 },
  { q: "What is the standard timezone across India (IST)?", options: ["UTC+5:00", "UTC+5:30", "UTC+6:00", "UTC+4:30"], ans: 1 },
  { q: "Which monument sits on the Yamuna river in Agra?", options: ["Hawa Mahal", "Taj Mahal", "Charminar", "India Gate"], ans: 1 },
];

const BINGO = [
  "Chai break", "Missed alarm", "Group selfie",
  "Wrong turn", "Local sweet", "Haggled well",
  "Sunrise win", "Spotted a dog", "Forgot charger",
];

const PHOTO_HUNT = [
  "Best reflection shot", "Colourful doorway", "Street food steam",
  "Matching outfit vibe", "Candid laughing shot", "Funniest sign board",
];

const LIKELY_PROMPTS = [
  "Most likely to lose their sunglasses?",
  "Most likely to ask 'Are we there yet?'",
  "Most likely to find the best local café?",
  "Most likely to overpack for a 3-day trip?",
  "Most likely to sleep through the sunrise?",
];

const TRUTH_OR_DARE = [
  { type: "Truth", text: "What’s the funniest travel fail you’ve ever had?" },
  { type: "Dare", text: "Give a dramatic 15-second tour guide speech about this room." },
  { type: "Truth", text: "Which trip snack could you eat every single day?" },
  { type: "Dare", text: "Order the next chai or snack in a polite local phrase." },
  { type: "Truth", text: "One place in India still at the top of your bucket list?" },
  { type: "Dare", text: "Take a creative group photo with everyone looking away." },
];

const CHARADES = [
  "Auto-rickshaw in traffic", "Missed train platform sprint", "Bargaining at a market",
  "Taking a windy cliff selfie", "Carrying too much luggage", "Spicy pani puri reaction",
  "Reading a paper map upside down", "Sleeping on a bus window",
];

interface PlaylistLink {
  id: string;
  title: string;
  url: string;
  addedBy: string;
}

export function TripPlayHub() {
  const { tripId, me, roster } = useTrip();
  const [tab, setTab] = React.useState<PlayTab>("bingo");

  // Bingo state
  const [bingo, setBingo] = React.useState<number[]>([]);
  // Photo hunt state
  const [hunt, setHunt] = React.useState<number[]>([]);
  // Quiz state
  const [qIdx, setQIdx] = React.useState(0);
  const [qScore, setQScore] = React.useState(0);
  const [qPick, setQPick] = React.useState<number | null>(null);
  // Most likely state
  const [likelyIdx, setLikelyIdx] = React.useState(0);
  const [likelyPick, setLikelyPick] = React.useState<string | null>(null);
  // Truth or dare state
  const [todIdx, setTodIdx] = React.useState(0);
  // Charades state
  const [charIdx, setCharIdx] = React.useState(0);
  const [timerSec, setTimerSec] = React.useState(0);
  // Playlist links
  const [playlists, setPlaylists] = React.useState<PlaylistLink[]>([]);
  const [plTitle, setPlTitle] = React.useState("");
  const [plUrl, setPlUrl] = React.useState("");

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const b = window.localStorage.getItem(`quorum-bingo-v1:${tripId}:${me.id}`);
        if (b) setBingo(JSON.parse(b) as number[]);
        const h = window.localStorage.getItem(`quorum-hunt-v1:${tripId}:${me.id}`);
        if (h) setHunt(JSON.parse(h) as number[]);
        const pl = window.localStorage.getItem(`quorum-playlist-v1:${tripId}`);
        if (pl) setPlaylists(JSON.parse(pl) as PlaylistLink[]);
      } catch {
        /* ignore */
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [tripId, me.id]);

  React.useEffect(() => {
    if (timerSec <= 0) return;
    const id = window.setTimeout(() => setTimerSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [timerSec]);

  const toggleBingo = (i: number) => {
    const next = bingo.includes(i) ? bingo.filter((x) => x !== i) : [...bingo, i];
    setBingo(next);
    try {
      window.localStorage.setItem(`quorum-bingo-v1:${tripId}:${me.id}`, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const toggleHunt = (i: number) => {
    const next = hunt.includes(i) ? hunt.filter((x) => x !== i) : [...hunt, i];
    setHunt(next);
    try {
      window.localStorage.setItem(`quorum-hunt-v1:${tripId}:${me.id}`, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const addPlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = plUrl.trim();
    if (!/^https?:\/\//i.test(cleanUrl)) return;
    const item: PlaylistLink = {
      id: `pl-${Date.now()}`,
      title: plTitle.trim() || "Road trip playlist",
      url: cleanUrl,
      addedBy: me.displayName.split(" ")[0] ?? "Member",
    };
    const next = [item, ...playlists];
    setPlaylists(next);
    setPlTitle("");
    setPlUrl("");
    try {
      window.localStorage.setItem(`quorum-playlist-v1:${tripId}`, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const removePlaylist = (id: string) => {
    const next = playlists.filter((p) => p.id !== id);
    setPlaylists(next);
    try {
      window.localStorage.setItem(`quorum-playlist-v1:${tripId}`, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const tabs: Array<{ key: PlayTab; label: string }> = [
    { key: "bingo", label: "Bingo" },
    { key: "quiz", label: "Quiz" },
    { key: "hunt", label: "Photo hunt" },
    { key: "likely", label: "Most likely" },
    { key: "tod", label: "Truth/Dare" },
    { key: "charades", label: "Charades" },
    { key: "playlist", label: "Playlist" },
  ];

  const q = QUIZ[qIdx];
  const tod = TRUTH_OR_DARE[todIdx]!;

  return (
    <Card padding="none" className="overflow-hidden border border-line/70">
      <div className="flex items-center gap-2.5 border-b border-line/50 px-5 py-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <Gamepad2 className="size-4" aria-hidden />
        </span>
        <div>
          <h2 className="font-sans text-base font-semibold leading-tight text-foreground">Play</h2>
          <p className="text-xs text-muted-foreground">Optional games for train rides, queues &amp; evenings</p>
        </div>
      </div>

      <div className="scrollbar-none flex gap-1.5 overflow-x-auto border-b border-line/40 px-4 py-2.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              tab === t.key ? "border-primary bg-primary text-primary-foreground" : "border-line/60 bg-muted/30 text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="p-4">
        {tab === "bingo" ? (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {BINGO.map((label, i) => {
                const done = bingo.includes(i);
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={done}
                    onClick={() => toggleBingo(i)}
                    className={cn(
                      "flex min-h-16 flex-col items-center justify-center rounded-xl border p-2 text-center text-xs font-medium transition-colors",
                      done ? "border-primary bg-primary/15 text-foreground" : "border-line/60 bg-muted/20 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {done ? <Check className="mb-1 size-3.5 text-primary" aria-hidden /> : null}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            <p className="font-mono text-[11px] text-muted-foreground">{bingo.length}/9 stamped on your board</p>
          </div>
        ) : tab === "quiz" ? (
          q ? (
            <div className="space-y-3">
              <p className="font-mono text-[11px] text-muted-foreground">Question {qIdx + 1} of {QUIZ.length} · Score {qScore}</p>
              <p className="font-sans text-sm font-semibold text-foreground">{q.q}</p>
              <div className="grid gap-2">
                {q.options.map((opt, idx) => {
                  const picked = qPick === idx;
                  const right = qPick !== null && idx === q.ans;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={qPick !== null}
                      onClick={() => {
                        setQPick(idx);
                        if (idx === q.ans) setQScore((s) => s + 1);
                      }}
                      className={cn(
                        "rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors",
                        right
                          ? "border-primary bg-primary/15 text-foreground"
                          : picked
                            ? "border-destructive bg-destructive/10 text-destructive"
                            : "border-line/60 bg-muted/20 hover:bg-muted/40",
                      )}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
              {qPick !== null ? (
                <Button type="button" size="sm" onClick={() => { setQPick(null); setQIdx((i) => i + 1); }}>
                  {qIdx + 1 < QUIZ.length ? "Next question" : "See score"}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3 text-center py-4">
              <p className="font-sans text-lg font-bold text-foreground">You scored {qScore} / {QUIZ.length}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => { setQIdx(0); setQScore(0); setQPick(null); }}>
                <RefreshCw className="size-3.5" aria-hidden /> Play again
              </Button>
            </div>
          )
        ) : tab === "hunt" ? (
          <ul className="space-y-2">
            {PHOTO_HUNT.map((prompt, i) => {
              const done = hunt.includes(i);
              return (
                <li key={prompt}>
                  <button
                    type="button"
                    aria-pressed={done}
                    onClick={() => toggleHunt(i)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-medium",
                      done ? "border-primary/50 bg-primary/10 text-foreground" : "border-line/50 bg-muted/20 text-foreground",
                    )}
                  >
                    <Camera className={cn("size-4 shrink-0", done ? "text-primary" : "text-muted-foreground")} aria-hidden />
                    <span className={cn("flex-1", done && "line-through opacity-75")}>{prompt}</span>
                    {done ? <Check className="size-4 text-primary" aria-hidden /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : tab === "likely" ? (
          <div className="space-y-3">
            <p className="font-sans text-sm font-semibold text-foreground">{LIKELY_PROMPTS[likelyIdx % LIKELY_PROMPTS.length]}</p>
            <div className="flex flex-wrap gap-2">
              {roster.map(({ profile }) => (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => setLikelyPick(profile.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-xs font-medium",
                    likelyPick === profile.id ? "border-primary bg-primary/15 text-foreground" : "border-line/60 bg-muted/20",
                  )}
                >
                  <Avatar name={profile.displayName} tone={profile.accent} size="xs" />
                  <span>{profile.displayName.split(" ")[0]}</span>
                </button>
              ))}
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => { setLikelyPick(null); setLikelyIdx((i) => i + 1); }}>
              <RefreshCw className="size-3.5" aria-hidden /> Next prompt
            </Button>
          </div>
        ) : tab === "tod" ? (
          <div className="space-y-3 text-center">
            <span className="inline-block rounded-full bg-primary/15 px-3 py-0.5 font-mono text-[11px] font-semibold text-primary">
              Family-safe {tod.type}
            </span>
            <p className="font-sans text-base font-semibold text-foreground">{tod.text}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => setTodIdx((i) => (i + 1) % TRUTH_OR_DARE.length)}>
              <RefreshCw className="size-3.5" aria-hidden /> Next card
            </Button>
          </div>
        ) : tab === "charades" ? (
          <div className="space-y-3 text-center">
            <p className="font-sans text-lg font-bold text-foreground">{CHARADES[charIdx % CHARADES.length]}</p>
            <p className="font-mono text-2xl font-semibold text-primary">{timerSec > 0 ? `${timerSec}s` : "Ready"}</p>
            <div className="flex justify-center gap-2">
              <Button type="button" size="sm" onClick={() => setTimerSec(60)}>Start 60s timer</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => { setTimerSec(0); setCharIdx((i) => i + 1); }}>Next word</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <form onSubmit={addPlaylist} className="space-y-2">
              <Input value={plTitle} onChange={(e) => setPlTitle(e.target.value)} placeholder="Playlist name" className="h-9 text-xs" />
              <div className="flex gap-2">
                <Input value={plUrl} onChange={(e) => setPlUrl(e.target.value)} placeholder="https://open.spotify.com/…" className="h-9 flex-1 text-xs" />
                <Button type="submit" size="sm" className="h-9"><Plus className="size-3.5" aria-hidden /> Add</Button>
              </div>
            </form>
            {playlists.length === 0 ? (
              <p className="text-xs text-muted-foreground">Paste a Spotify or YouTube Music playlist link for the ride.</p>
            ) : (
              <ul className="space-y-2">
                {playlists.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-line/50 bg-muted/20 px-3 py-2 text-xs">
                    <a href={p.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 font-medium text-primary hover:underline">
                      <Music className="size-3.5 shrink-0" aria-hidden />
                      <span className="truncate">{p.title}</span>
                      <ExternalLink className="size-3 shrink-0" aria-hidden />
                    </a>
                    <button type="button" aria-label="Remove playlist" onClick={() => removePlaylist(p.id)} className="text-muted-foreground hover:text-destructive">
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
