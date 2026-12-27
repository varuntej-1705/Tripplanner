"use client";

import * as React from "react";
import {
  Check,
  Languages,
  MapPin,
  Navigation,
  PackageCheck,
  PhoneCall,
  Plus,
  ShieldAlert,
  Square,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { requestCurrentLocation } from "@/lib/passport";
import { cn } from "@/lib/utils";

/** Reads the wall clock outside render so event handlers stay lint-clean. */
function currentTimeMs(): number {
  return Date.now();
}

const DEFAULT_PACKING = [
  "Government ID (Aadhaar / DL)",
  "Power bank & charger",
  "Water bottle",
  "Sunscreen & sunglasses",
  "Basic medicines & band-aids",
  "Comfortable walking shoes",
  "Cash (small notes for local shops)",
];

const PHRASE_GROUPS = [
  {
    lang: "Hindi",
    phrases: [
      { meaning: "How much?", local: "Kitna hua?", tip: "कितना हुआ?" },
      { meaning: "Thank you", local: "Dhanyavaad / Shukriya", tip: "धन्यवाद" },
      { meaning: "Where is…?", local: "…kahan hai?", tip: "…कहाँ है?" },
      { meaning: "Less spicy please", local: "Kam teekha, please", tip: "कम तीखा" },
    ],
  },
  {
    lang: "Tamil",
    phrases: [
      { meaning: "How much?", local: "Evvalavu?", tip: "எவ்வளவு?" },
      { meaning: "Thank you", local: "Nandri", tip: "நன்றி" },
      { meaning: "Where is…?", local: "…enga irukku?", tip: "…எங்க இருக்கு?" },
      { meaning: "Water please", local: "Thanni kudunga", tip: "தண்ணி குடுங்க" },
    ],
  },
  {
    lang: "Telugu",
    phrases: [
      { meaning: "How much?", local: "Entha?", tip: "ఎంత?" },
      { meaning: "Thank you", local: "Dhanyavaadaalu", tip: "ధన్యవాదాలు" },
      { meaning: "Where is…?", local: "…ekkada undi?", tip: "…ఎక్కడ ఉంది?" },
      { meaning: "Less spicy", local: "Kaaram takkuva", tip: "కారం తక్కువ" },
    ],
  },
  {
    lang: "Malayalam",
    phrases: [
      { meaning: "How much?", local: "Ethra aayi?", tip: "എത്ര ആയി?" },
      { meaning: "Thank you", local: "Nanni", tip: "നന്ദി" },
      { meaning: "Where is…?", local: "…evide aanu?", tip: "…എവിടെ ആണ്?" },
    ],
  },
];

const ESSENTIALS = [
  { key: "toilet", label: "Toilets", q: "public toilet" },
  { key: "atm", label: "ATMs", q: "ATM" },
  { key: "fuel", label: "Fuel", q: "petrol pump" },
  { key: "pharmacy", label: "Pharmacy", q: "pharmacy" },
  { key: "police", label: "Police", q: "police station" },
];

export function TripExtrasHub() {
  const { bundle, tripId, me } = useTrip();
  const city = bundle.trip.destinationName.split(",")[0]?.trim() || "India";

  // Packing list
  const [packing, setPacking] = React.useState<Array<{ id: string; text: string; done: boolean }>>([]);
  const [newItem, setNewItem] = React.useState("");

  // Phrases
  const [lang, setLang] = React.useState("Hindi");

  // Opt-in time-limited location sharing
  const [shareUntil, setShareUntil] = React.useState<number | null>(null);
  const [shareCoords, setShareCoords] = React.useState<{ lat: number; lng: number } | null>(null);
  const [nowMs, setNowMs] = React.useState(0);
  const [locBusy, setLocBusy] = React.useState(false);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(`quorum-packing-v1:${tripId}:${me.id}`);
        if (raw) setPacking(JSON.parse(raw) as Array<{ id: string; text: string; done: boolean }>);
        else setPacking(DEFAULT_PACKING.map((text, i) => ({ id: `d-${i}`, text, done: false })));
      } catch {
        setPacking(DEFAULT_PACKING.map((text, i) => ({ id: `d-${i}`, text, done: false })));
      }
      setNowMs(Date.now());
    }, 0);
    const id = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(id);
    };
  }, [tripId, me.id]);

  const savePacking = (next: Array<{ id: string; text: string; done: boolean }>) => {
    setPacking(next);
    try {
      window.localStorage.setItem(`quorum-packing-v1:${tripId}:${me.id}`, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const addPacking = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newItem.trim().slice(0, 60);
    if (!clean) return;
    savePacking([{ id: `p-${Date.now()}`, text: clean, done: false }, ...packing]);
    setNewItem("");
  };

  const startLocationShare = async (minutes: number) => {
    setLocBusy(true);
    try {
      const pos = await requestCurrentLocation();
      setShareCoords(pos);
      const now = currentTimeMs();
      setShareUntil(now + minutes * 60_000);
      setNowMs(now);
      toast.success(`Sharing location for ${minutes} min — tap Stop anytime.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn’t read location.");
    } finally {
      setLocBusy(false);
    }
  };

  const openEssential = (query: string) => {
    const base = shareCoords
      ? `https://www.google.com/maps/search/${encodeURIComponent(query)}/@${shareCoords.lat},${shareCoords.lng},14z`
      : `https://www.google.com/maps/search/${encodeURIComponent(`${query} near ${city}, India`)}`;
    window.open(base, "_blank", "noopener,noreferrer");
  };

  const minsLeft = shareUntil && nowMs > 0 ? Math.max(0, Math.ceil((shareUntil - nowMs) / 60_000)) : 0;
  const activePhraseGroup = PHRASE_GROUPS.find((g) => g.lang === lang) ?? PHRASE_GROUPS[0]!;

  return (
    <div className="space-y-4">
      {/* 112 Emergency & Nearby Essentials */}
      <Card className="space-y-3 border-destructive/35 bg-destructive/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-destructive" aria-hidden />
            <h2 className="font-sans text-sm font-semibold text-foreground">Emergency &amp; nearby essentials</h2>
          </div>
          <a
            href="tel:112"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-destructive px-3 font-mono text-xs font-bold text-destructive-foreground"
          >
            <PhoneCall className="size-3.5" aria-hidden /> Call 112
          </a>
        </div>
        <p className="font-mono text-[11px] text-muted-foreground">
          India National Emergency: <strong>112</strong> · Police: 100 · Ambulance: 108 · Women Helpline: 1091
        </p>
        <div className="flex flex-wrap gap-1.5">
          {ESSENTIALS.map((e) => (
            <button
              key={e.key}
              type="button"
              onClick={() => openEssential(e.q)}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-line/70 bg-card px-3 text-xs font-medium text-foreground hover:border-primary"
            >
              <MapPin className="size-3 text-primary" aria-hidden /> {e.label}
            </button>
          ))}
        </div>
      </Card>

      {/* Opt-in time-limited location sharing */}
      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Navigation className="size-4 text-primary" aria-hidden />
            <h2 className="font-sans text-sm font-semibold text-foreground">Time-limited location share</h2>
          </div>
          {minsLeft > 0 ? (
            <span className="rounded-full bg-primary/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-primary">
              Live · {minsLeft}m left
            </span>
          ) : null}
        </div>
        {minsLeft > 0 && shareCoords ? (
          <div className="space-y-2">
            <p className="font-mono text-xs text-muted-foreground">
              Active pin: {shareCoords.lat.toFixed(4)}, {shareCoords.lng.toFixed(4)} (expires automatically)
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const link = `https://www.google.com/maps?q=${shareCoords.lat},${shareCoords.lng}`;
                  void navigator.clipboard.writeText(link);
                  toast.success("Location link copied");
                }}
              >
                Copy map link
              </Button>
              <Button type="button" size="sm" variant="destructive" onClick={() => { setShareUntil(null); setShareCoords(null); toast.success("Location sharing stopped"); }}>
                <Square className="size-3" aria-hidden /> Stop sharing
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              Strictly optional. Location is requested only when you tap a duration below and auto-stops.
            </p>
            <div className="flex flex-wrap gap-2">
              {[15, 60, 180].map((m) => (
                <Button key={m} type="button" size="sm" variant="outline" disabled={locBusy} onClick={() => void startLocationShare(m)}>
                  {m < 60 ? `${m} min` : `${m / 60} hr`}
                </Button>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Packing list */}
      <details className="rounded-2xl border border-line/70 bg-card px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold text-foreground">
          <span className="flex items-center gap-2">
            <PackageCheck className="size-4 text-primary" aria-hidden /> Packing list
          </span>
          <span className="font-mono text-xs text-muted-foreground">
            {packing.filter((p) => p.done).length}/{packing.length}
          </span>
        </summary>
        <div className="mt-3 space-y-3 border-t border-line/40 pt-3">
          <form onSubmit={addPacking} className="flex gap-2">
            <Input value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="Add item…" className="h-9 flex-1 text-xs" />
            <Button type="submit" size="sm" className="h-9"><Plus className="size-3.5" aria-hidden /></Button>
          </form>
          <ul className="space-y-1.5">
            {packing.map((item) => (
              <li key={item.id} className="flex items-center gap-2 rounded-lg bg-muted/30 px-2.5 py-2 text-xs">
                <button
                  type="button"
                  onClick={() => savePacking(packing.map((p) => (p.id === item.id ? { ...p, done: !p.done } : p)))}
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-md border",
                    item.done ? "border-primary bg-primary text-primary-foreground" : "border-line/70 bg-card",
                  )}
                  aria-label={`Mark ${item.text} ${item.done ? "unpacked" : "packed"}`}
                >
                  {item.done ? <Check className="size-3" aria-hidden /> : null}
                </button>
                <span className={cn("flex-1", item.done && "text-muted-foreground line-through")}>{item.text}</span>
                <button type="button" aria-label={`Remove ${item.text}`} onClick={() => savePacking(packing.filter((p) => p.id !== item.id))} className="text-muted-foreground hover:text-destructive">
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </details>

      {/* Phrase helper */}
      <details className="rounded-2xl border border-line/70 bg-card px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold text-foreground">
          <span className="flex items-center gap-2">
            <Languages className="size-4 text-primary" aria-hidden /> Phrase helper
          </span>
          <span className="font-mono text-xs text-muted-foreground">India basics</span>
        </summary>
        <div className="mt-3 space-y-3 border-t border-line/40 pt-3">
          <div className="flex flex-wrap gap-1.5">
            {PHRASE_GROUPS.map((g) => (
              <button
                key={g.lang}
                type="button"
                onClick={() => setLang(g.lang)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium",
                  lang === g.lang ? "border-primary bg-primary text-primary-foreground" : "border-line/60 bg-muted/30 text-muted-foreground",
                )}
              >
                {g.lang}
              </button>
            ))}
          </div>
          <ul className="space-y-2">
            {activePhraseGroup.phrases.map((ph) => (
              <li key={ph.meaning} className="rounded-xl bg-muted/30 px-3 py-2 text-xs">
                <p className="text-muted-foreground">{ph.meaning}</p>
                <p className="mt-0.5 font-semibold text-foreground">{ph.local} <span className="font-normal text-muted-foreground">· {ph.tip}</span></p>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </div>
  );
}
