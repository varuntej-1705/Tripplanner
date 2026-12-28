"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion, type PanInfo } from "motion/react";
import {
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  List,
  MapPin,
  Navigation,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { cityThemeFor } from "@/lib/city-theme";
import type {
  CityBookIndexEntry,
  CityBookIndexResponse,
  CityBookPageData,
} from "@/lib/city-book-types";
import type { Category } from "@/lib/data/types";
import { cn } from "@/lib/utils";

const BOOKMARKS_KEY = "quorum-city-book-bookmarks-v1:";

function readBookmarks(city: string): string[] {
  try {
    const raw = window.localStorage.getItem(`${BOOKMARKS_KEY}${city.toLowerCase()}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeBookmarks(city: string, ids: string[]) {
  try {
    window.localStorage.setItem(`${BOOKMARKS_KEY}${city.toLowerCase()}`, JSON.stringify(ids));
  } catch {
    /* ignore storage errors */
  }
}

export interface CityBookAddPayload {
  name: string;
  category: Category;
  address: string | null;
  lat: number | null;
  lng: number | null;
  externalUrl: string | null;
  notes: string | null;
}

/**
 * Interactive City Book modal:
 * - Page 0: City cover with attribution & quick "Open book" / "Contents" actions.
 * - Page 1: Searchable Contents with Bookmarks filter & page numbers.
 * - Pages 2..N: One famous place per page, loaded lazily from Wikipedia/Wikimedia + Geoapify.
 * - Realistic 3D page turn via swipe or buttons (respects reduced motion).
 */
export function CityBookDialog({
  open,
  onOpenChange,
  city,
  state,
  lat,
  lng,
  addedNames,
  onAddPlace,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  city: string;
  state?: string;
  lat?: number | null;
  lng?: number | null;
  addedNames?: Set<string>;
  onAddPlace: (place: CityBookAddPayload) => Promise<void> | void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <CityBookBody
          key={`${city}-${state ?? ""}`}
          city={city}
          state={state ?? ""}
          lat={lat ?? null}
          lng={lng ?? null}
          addedNames={addedNames}
          onAddPlace={onAddPlace}
        />
      ) : null}
    </Dialog>
  );
}

function CityBookBody({
  city,
  state,
  lat,
  lng,
  addedNames,
  onAddPlace,
}: {
  city: string;
  state: string;
  lat: number | null;
  lng: number | null;
  addedNames?: Set<string>;
  onAddPlace: (place: CityBookAddPayload) => Promise<void> | void;
}) {
  const reduce = useReducedMotion();
  const theme = React.useMemo(() => cityThemeFor(state ? `${city}, ${state}` : city), [city, state]);

  const [indexData, setIndexData] = React.useState<CityBookIndexResponse | null>(null);
  const [indexLoading, setIndexLoading] = React.useState(true);
  const [indexError, setIndexError] = React.useState<string | null>(null);

  // Page index: 0 = cover, 1 = contents, 2.. = place entries[page - 2]
  const [page, setPage] = React.useState(0);
  const [direction, setDirection] = React.useState(1);
  const [search, setSearch] = React.useState("");
  const [tocTab, setTocTab] = React.useState<"all" | "bookmarks">("all");
  const [bookmarks, setBookmarks] = React.useState<string[]>([]);
  const [addingId, setAddingId] = React.useState<string | null>(null);
  const [localAdded, setLocalAdded] = React.useState<Set<string>>(() => new Set());

  // Lazy per-page cache so we never download all pages up front.
  const [pagesCache, setPagesCache] = React.useState<Record<string, CityBookPageData>>({});
  const [loadingEntryId, setLoadingEntryId] = React.useState<string | null>(null);

  const entries = React.useMemo(() => indexData?.entries ?? [], [indexData]);
  const totalPages = 2 + entries.length;

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setBookmarks(readBookmarks(city));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [city]);

  React.useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ mode: "index", city });
    if (state) params.set("state", state);
    if (lat !== null && Number.isFinite(lat)) params.set("lat", String(lat));
    if (lng !== null && Number.isFinite(lng)) params.set("lng", String(lng));

    const timer = window.setTimeout(() => {
      void fetch(`/api/city-book?${params.toString()}`)
        .then(async (res) => {
          if (!res.ok) throw new Error("Couldn’t open the city guide right now.");
          return (await res.json()) as CityBookIndexResponse;
        })
        .then((data) => {
          if (!cancelled) {
            setIndexData(data);
            setIndexLoading(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setIndexError(err instanceof Error ? err.message : "Couldn’t load places.");
            setIndexLoading(false);
          }
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [city, state, lat, lng]);

  const fetchEntryPage = React.useCallback(
    async (entry: CityBookIndexEntry) => {
      if (pagesCache[entry.id]) return;
      const params = new URLSearchParams({ mode: "page", city, name: entry.name });
      if (state) params.set("state", state);
      if (entry.wikiTitle) params.set("wikiTitle", entry.wikiTitle);
      if (entry.categoryLabel) params.set("categoryLabel", entry.categoryLabel);
      if (entry.address) params.set("address", entry.address);
      if (entry.openingHours) params.set("openingHours", entry.openingHours);
      if (entry.lat !== null) params.set("lat", String(entry.lat));
      if (entry.lng !== null) params.set("lng", String(entry.lng));

      try {
        const res = await fetch(`/api/city-book?${params.toString()}`);
        if (!res.ok) return;
        const data = (await res.json()) as CityBookPageData;
        setPagesCache((prev) => (prev[entry.id] ? prev : { ...prev, [entry.id]: data }));
      } catch {
        /* leave page fields empty gracefully */
      }
    },
    [city, state, pagesCache],
  );

  // Lazy-load the currently visible place page (+ quietly prefetch the adjacent next page).
  const activeEntry = page >= 2 ? entries[page - 2] ?? null : null;
  React.useEffect(() => {
    if (!activeEntry || pagesCache[activeEntry.id]) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingEntryId(activeEntry.id);
      void fetchEntryPage(activeEntry).finally(() => {
        if (!cancelled) setLoadingEntryId((prev) => (prev === activeEntry.id ? null : prev));
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeEntry, pagesCache, fetchEntryPage]);

  React.useEffect(() => {
    const nextEntry = page >= 1 ? entries[page - 1] : null;
    if (!nextEntry || pagesCache[nextEntry.id]) return;
    const t = window.setTimeout(() => void fetchEntryPage(nextEntry), 450);
    return () => window.clearTimeout(t);
  }, [page, entries, pagesCache, fetchEntryPage]);

  const goToPage = React.useCallback(
    (target: number) => {
      const clamped = Math.max(0, Math.min(totalPages - 1, target));
      if (clamped === page) return;
      setDirection(clamped > page ? 1 : -1);
      setPage(clamped);
    },
    [page, totalPages],
  );

  // Keyboard arrow navigation
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight") goToPage(page + 1);
      if (e.key === "ArrowLeft") goToPage(page - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page, goToPage]);

  const handleDragEnd = (_e: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.x < -55 || info.velocity.x < -450) goToPage(page + 1);
    else if (info.offset.x > 55 || info.velocity.x > 450) goToPage(page - 1);
  };

  const toggleBookmark = (entryId: string) => {
    setBookmarks((prev) => {
      const next = prev.includes(entryId) ? prev.filter((id) => id !== entryId) : [...prev, entryId];
      writeBookmarks(city, next);
      return next;
    });
  };

  const handleAdd = async (entry: CityBookIndexEntry, data: CityBookPageData | undefined) => {
    setAddingId(entry.id);
    try {
      await onAddPlace({
        name: entry.name.slice(0, 80),
        category: entry.category ?? "sight",
        address: data?.address ?? entry.address,
        lat: data?.lat ?? entry.lat,
        lng: data?.lng ?? entry.lng,
        externalUrl: data?.wikiUrl ?? null,
        notes: data?.description ? data.description.slice(0, 220) : null,
      });
      setLocalAdded((prev) => new Set(prev).add(entry.name.toLowerCase()));
    } finally {
      setAddingId(null);
    }
  };

  const filteredToc = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries
      .map((entry, idx) => ({ entry, pageNum: idx + 2 }))
      .filter(({ entry }) => {
        if (tocTab === "bookmarks" && !bookmarks.includes(entry.id)) return false;
        if (!q) return true;
        return (
          entry.name.toLowerCase().includes(q) ||
          (entry.categoryLabel?.toLowerCase().includes(q) ?? false)
        );
      });
  }, [entries, search, tocTab, bookmarks]);

  const flipVariants = reduce
    ? {
        enter: { opacity: 0 },
        center: { opacity: 1 },
        exit: { opacity: 0 },
      }
    : {
        enter: (dir: number) => ({
          rotateY: dir > 0 ? 52 : -52,
          opacity: 0,
          x: dir > 0 ? 28 : -28,
          scale: 0.96,
        }),
        center: {
          rotateY: 0,
          opacity: 1,
          x: 0,
          scale: 1,
        },
        exit: (dir: number) => ({
          rotateY: dir > 0 ? -52 : 52,
          opacity: 0,
          x: dir > 0 ? -28 : 28,
          scale: 0.96,
        }),
      };

  const activeData = activeEntry ? pagesCache[activeEntry.id] : undefined;
  const activeBookmarked = activeEntry ? bookmarks.includes(activeEntry.id) : false;
  const activeAdded = activeEntry
    ? localAdded.has(activeEntry.name.toLowerCase()) ||
      Boolean(addedNames?.has(activeEntry.name.toLowerCase()))
    : false;

  return (
    <DialogContent
      className="flex h-[88dvh] max-h-[760px] flex-col gap-0 overflow-hidden rounded-t-3xl border border-line/80 bg-card p-0 sm:max-w-md sm:rounded-3xl"
    >
      <DialogTitle className="sr-only">{city} City Book</DialogTitle>
      <DialogDescription className="sr-only">
        Swipe or use arrows to browse famous places in {city} with Wikipedia and Wikimedia Commons attribution.
      </DialogDescription>

      {/* Book top bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line/60 bg-background/90 px-4 py-2.5 pr-12 backdrop-blur-sm">
        <div className="flex min-w-0 items-center gap-2">
          <BookOpen className="size-4 shrink-0 text-primary" aria-hidden />
          <span className="truncate text-xs font-semibold text-foreground">{city} City Book</span>
        </div>
        <Button
          type="button"
          variant={page === 1 ? "default" : "ghost"}
          size="sm"
          className="h-7 gap-1 px-2.5 text-xs"
          onClick={() => goToPage(1)}
        >
          <List className="size-3.5" aria-hidden /> Contents
        </Button>
      </div>

      {/* Interactive book stage with realistic 3D page flip */}
      <div
        className="relative flex min-h-0 flex-1 overflow-hidden bg-muted/40"
        style={{ perspective: "1400px" }}
      >
        {/* Subtle paper spine crease */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 z-10 w-3 bg-gradient-to-r from-black/15 to-transparent"
        />

        <AnimatePresence mode="wait" custom={direction} initial={false}>
          <motion.div
            key={page}
            custom={direction}
            variants={flipVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={
              reduce
                ? { duration: 0.15 }
                : { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
            }
            drag={page === 1 ? false : "x"}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.18}
            onDragEnd={handleDragEnd}
            style={{ transformOrigin: direction > 0 ? "left center" : "right center" }}
            className="flex h-full w-full flex-col overflow-y-auto bg-card"
          >
            {/* PAGE 0: CITY COVER */}
            {page === 0 ? (
              <div className="flex min-h-full flex-col">
                <div className={cn("relative flex min-h-[58%] flex-col justify-end overflow-hidden bg-gradient-to-br p-6 text-white", theme.gradient)}>
                  {indexData?.coverPhoto ? (
                    <>
                      <img
                        src={indexData.coverPhoto.url}
                        alt={city}
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                      <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10" />
                    </>
                  ) : null}

                  <div className="relative z-10 space-y-2 text-white">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] backdrop-blur-sm">
                      <Sparkles className="size-3" aria-hidden /> Field Guide · India
                    </span>
                    <h2 className="font-brand text-4xl font-bold leading-none tracking-[-0.03em] sm:text-5xl">
                      {city}
                    </h2>
                    {state ? <p className="text-sm font-medium text-white/85">{state}</p> : null}
                  </div>

                  {indexData?.coverPhoto ? (
                    <a
                      href={indexData.coverPhoto.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute right-3 top-3 z-10 rounded-full bg-black/50 px-2 py-0.5 font-mono text-[9px] text-white/90 backdrop-blur-sm hover:bg-black/70"
                    >
                      Photo: {indexData.coverPhoto.author} · {indexData.coverPhoto.license}
                    </a>
                  ) : null}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-4 p-6">
                  <div className="space-y-1.5">
                    <p className="text-sm font-medium text-foreground">
                      {indexLoading
                        ? "Preparing famous landmarks…"
                        : indexError
                          ? indexError
                          : `${entries.length} famous places ready to flip through.`}
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Photos and facts load one page at a time from Wikipedia, Wikimedia Commons and Geoapify. Missing details are hidden rather than guessed.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={indexLoading || entries.length === 0}
                      onClick={() => goToPage(2)}
                      className="flex-1"
                    >
                      {indexLoading ? <Spinner className="size-4" /> : <BookOpen className="size-4" aria-hidden />}
                      {indexLoading ? "Loading…" : "Open book"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={indexLoading || entries.length === 0}
                      onClick={() => goToPage(1)}
                    >
                      <List className="size-4" aria-hidden /> Contents
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}

            {/* PAGE 1: CONTENTS + SEARCH + BOOKMARKS */}
            {page === 1 ? (
              <div className="flex min-h-full flex-col gap-3.5 p-5">
                <div>
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                    Contents
                  </p>
                  <h2 className="font-brand text-2xl font-bold tracking-tight text-foreground">
                    Inside {city}
                  </h2>
                </div>

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search places or categories…"
                    className="h-9 pl-9 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 rounded-xl border border-line/70 bg-muted/50 p-1">
                  <button
                    type="button"
                    onClick={() => setTocTab("all")}
                    className={cn(
                      "h-7 rounded-lg text-xs font-medium transition-colors",
                      tocTab === "all" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    All ({entries.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTocTab("bookmarks")}
                    className={cn(
                      "h-7 rounded-lg text-xs font-medium transition-colors",
                      tocTab === "bookmarks" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    Bookmarks ({bookmarks.length})
                  </button>
                </div>

                {filteredToc.length === 0 ? (
                  <p className="py-10 text-center text-xs text-muted-foreground">
                    {tocTab === "bookmarks"
                      ? "No bookmarked pages yet. Tap the ribbon on any place page to save it."
                      : "No places match that search."}
                  </p>
                ) : (
                  <ul className="divide-y divide-line/50">
                    {filteredToc.map(({ entry, pageNum }) => {
                      const saved = bookmarks.includes(entry.id);
                      return (
                        <li key={entry.id}>
                          <button
                            type="button"
                            onClick={() => goToPage(pageNum)}
                            className="flex w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-muted/40"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-foreground">
                                {entry.name}
                              </span>
                              {entry.categoryLabel ? (
                                <span className="block truncate text-[11px] text-muted-foreground">
                                  {entry.categoryLabel}
                                </span>
                              ) : null}
                            </span>
                            {saved ? <BookmarkCheck className="size-3.5 shrink-0 text-primary" aria-hidden /> : null}
                            <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                              p.{pageNum}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : null}

            {/* PAGES 2..N: SINGLE FAMOUS PLACE PAGE */}
            {page >= 2 && activeEntry ? (
              <div className="flex min-h-full flex-col">
                {/* Large top photo */}
                <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-muted">
                  {activeData?.photo ? (
                    <>
                      <img
                        src={activeData.photo.url}
                        alt={activeEntry.name}
                        className="h-full w-full object-cover"
                      />
                      <a
                        href={activeData.photo.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="absolute bottom-2 left-2 right-2 truncate rounded-lg bg-black/60 px-2.5 py-1 font-mono text-[9.5px] text-white/95 backdrop-blur-sm hover:bg-black/80"
                      >
                        Photo: {activeData.photo.author} · {activeData.photo.license}
                      </a>
                    </>
                  ) : loadingEntryId === activeEntry.id ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
                      <Spinner className="size-5 text-primary" />
                      <span className="text-xs">Loading page…</span>
                    </div>
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-6 text-center text-muted-foreground">
                      <BookOpen className="size-7 opacity-40" aria-hidden />
                      <span className="text-xs">No verified photo available</span>
                    </div>
                  )}

                  {/* Bookmark ribbon button */}
                  <button
                    type="button"
                    aria-label={activeBookmarked ? "Remove bookmark" : "Bookmark this page"}
                    aria-pressed={activeBookmarked}
                    onClick={() => toggleBookmark(activeEntry.id)}
                    className={cn(
                      "absolute right-3 top-3 flex size-9 items-center justify-center rounded-full shadow-md backdrop-blur-sm transition-colors",
                      activeBookmarked
                        ? "bg-primary text-primary-foreground"
                        : "bg-black/45 text-white hover:bg-black/65",
                    )}
                  >
                    {activeBookmarked ? <BookmarkCheck className="size-4" aria-hidden /> : <Bookmark className="size-4" aria-hidden />}
                  </button>
                </div>

                {/* Details below photo — hide any missing field honestly */}
                <div className="flex flex-1 flex-col gap-3 p-5">
                  <div className="space-y-1.5">
                    {(activeData?.categoryLabel ?? activeEntry.categoryLabel) ? (
                      <span className="inline-flex w-fit rounded-full bg-primary/12 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                        {activeData?.categoryLabel ?? activeEntry.categoryLabel}
                      </span>
                    ) : null}
                    <h2 className="font-brand text-2xl font-bold leading-tight tracking-tight text-foreground">
                      {activeEntry.name}
                    </h2>
                  </div>

                  {activeData?.description ? (
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {activeData.description}
                    </p>
                  ) : loadingEntryId === activeEntry.id ? (
                    <div className="space-y-2">
                      <div className="h-3 w-full rounded bg-muted" />
                      <div className="h-3 w-5/6 rounded bg-muted" />
                    </div>
                  ) : null}

                  {activeData?.bestTime || activeData?.openingHours || activeEntry.openingHours ? (
                    <div className="flex items-start gap-2 rounded-xl border border-line/60 bg-muted/35 px-3 py-2 text-xs text-foreground">
                      <Clock className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                      <div className="space-y-0.5">
                        {activeData?.bestTime ? (
                          <p><strong className="font-semibold">Best time:</strong> {activeData.bestTime}</p>
                        ) : null}
                        {(activeData?.openingHours ?? activeEntry.openingHours) ? (
                          <p className="text-muted-foreground">
                            Hours: {activeData?.openingHours ?? activeEntry.openingHours}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {(activeData?.address ?? activeEntry.address) ? (
                    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                      <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span>{activeData?.address ?? activeEntry.address}</span>
                    </p>
                  ) : null}

                  {activeData?.wikiUrl ? (
                    <a
                      href={activeData.wikiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-fit items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                    >
                      Source: Wikipedia <ExternalLink className="size-3" aria-hidden />
                    </a>
                  ) : null}

                  {/* Bottom CTAs */}
                  <div className="mt-auto flex flex-wrap gap-2 pt-3">
                    <Button
                      type="button"
                      disabled={addingId === activeEntry.id || activeAdded}
                      onClick={() => void handleAdd(activeEntry, activeData)}
                      className="flex-1"
                    >
                      {addingId === activeEntry.id ? (
                        <Spinner className="size-4" />
                      ) : activeAdded ? (
                        <Check className="size-4" aria-hidden />
                      ) : (
                        <Plus className="size-4" aria-hidden />
                      )}
                      {activeAdded ? "Added to trip" : "Add to trip"}
                    </Button>

                    {(activeData?.mapUrl || (activeEntry.lat !== null && activeEntry.lng !== null)) ? (
                      <Button asChild variant="outline">
                        <a
                          href={
                            activeData?.mapUrl ??
                            `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${activeEntry.lat},${activeEntry.lng}`)}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Navigation className="size-4" aria-hidden /> Navigate
                        </a>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Book pagination footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line/60 bg-card px-4 py-2.5 safe-bottom">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={page <= 0}
          onClick={() => goToPage(page - 1)}
          className="h-8 gap-1 px-2.5 text-xs"
        >
          <ChevronLeft className="size-4" aria-hidden /> Prev
        </Button>

        <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
          {page === 0
            ? "Cover"
            : page === 1
              ? "Contents"
              : `${page} / ${Math.max(1, totalPages - 1)}`}
        </span>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={page >= totalPages - 1}
          onClick={() => goToPage(page + 1)}
          className="h-8 gap-1 px-2.5 text-xs"
        >
          Next <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
    </DialogContent>
  );
}
