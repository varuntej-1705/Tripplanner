"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import HTMLFlipBook from "react-pageflip";
import { useReducedMotion } from "motion/react";
import {
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Heart,
  List,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Plus,
  Search,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
const WISHLIST_KEY = "quorum-city-book-wishlist-v1:";
const CONTINUATION_LIMIT = 420;
const MOBILE_BOOK_QUERY = "(max-width: 767px)";

interface FlipBookController {
  pageFlip: () => {
    flipNext: (corner?: "top" | "bottom") => void;
    flipPrev: (corner?: "top" | "bottom") => void;
    flip: (pageNum: number, corner?: "top" | "bottom") => void;
    turnToPage: (pageNum: number) => void;
    getCurrentPageIndex: () => number;
  };
}

interface WishlistEntry {
  id: string;
  name: string;
  category: Category;
  categoryLabel: string | null;
  lat: number | null;
  lng: number | null;
  address: string | null;
  externalUrl: string | null;
  notes: string | null;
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

function wishlistStorageKey(city: string, tripId?: string): string {
  return tripId
    ? `${WISHLIST_KEY}trip:${tripId}`
    : `${WISHLIST_KEY}city:${city.toLowerCase()}`;
}

function readWishlist(key: string): WishlistEntry[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WishlistEntry[]) : [];
  } catch {
    return [];
  }
}

function writeWishlist(key: string, items: WishlistEntry[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    /* ignore storage errors */
  }
}

/** Splits long copy onto a continuation page without cutting or altering a single character. */
function splitExactText(text: string | null | undefined, maxChars: number): [string | null, string | null] {
  if (!text) return [null, null];
  if (text.length <= maxChars) return [text, null];
  const windowSlice = text.slice(0, maxChars);
  const sentenceBreak = Math.max(
    windowSlice.lastIndexOf(". "),
    windowSlice.lastIndexOf("! "),
    windowSlice.lastIndexOf("? "),
  );
  const splitAt =
    sentenceBreak > Math.floor(maxChars * 0.45)
      ? sentenceBreak + 1
      : windowSlice.lastIndexOf(" ") > Math.floor(maxChars * 0.45)
        ? windowSlice.lastIndexOf(" ")
        : maxChars;
  return [text.slice(0, splitAt).trimEnd(), text.slice(splitAt).trimStart() || null];
}

/** Soft synthesized paper-rustle sound (only played when user toggles sound ON). */
function playPaperSound() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const duration = 0.085;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.08;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1800;
    filter.Q.value = 0.7;
    noise.connect(filter);
    filter.connect(ctx.destination);
    noise.start();
    noise.onended = () => void ctx.close().catch(() => undefined);
  } catch {
    /* ignore audio errors */
  }
}

/** Keeps child buttons/links/inputs interactive inside StPageFlip without triggering a flip. */
const stopFlipProps = {
  onMouseDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onTouchStart: (e: React.SyntheticEvent) => e.stopPropagation(),
  onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(),
};

type BookLeaf =
  | { kind: "cover"; key: string }
  | { kind: "endpaper"; key: string }
  | { kind: "contents"; key: string }
  | { kind: "place"; key: string; entry: CityBookIndexEntry; entryIndex: number }
  | { kind: "continuation"; key: string; entry: CityBookIndexEntry; text: string }
  | { kind: "back-cover"; key: string };

/**
 * Clothbound City Book powered by react-pageflip (StPageFlip) for true drag & tap
 * physics page curls. Opens windowed on a warm desk backdrop with a Full screen toggle.
 */
export function CityBookDialog({
  open,
  onOpenChange,
  city,
  state,
  lat,
  lng,
  tripId,
  addedNames,
  onAddPlace,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  city: string;
  state?: string;
  lat?: number | null;
  lng?: number | null;
  tripId?: string;
  addedNames?: Set<string>;
  onAddPlace: (place: CityBookAddPayload) => Promise<void> | void;
}) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <CityBookBody
      key={`${city}-${state ?? ""}-${tripId ?? "preview"}`}
      city={city}
      state={state ?? ""}
      lat={lat ?? null}
      lng={lng ?? null}
      tripId={tripId}
      addedNames={addedNames}
      onAddPlace={onAddPlace}
      onClose={() => onOpenChange(false)}
    />,
    document.body,
  );
}

function CityBookBody({
  city,
  state,
  lat,
  lng,
  tripId,
  addedNames,
  onAddPlace,
  onClose,
}: {
  city: string;
  state: string;
  lat: number | null;
  lng: number | null;
  tripId?: string;
  addedNames?: Set<string>;
  onAddPlace: (place: CityBookAddPayload) => Promise<void> | void;
  onClose: () => void;
}) {
  const reduce = Boolean(useReducedMotion());
  const theme = React.useMemo(() => cityThemeFor(state ? `${city}, ${state}` : city), [city, state]);
  const wKey = React.useMemo(() => wishlistStorageKey(city, tripId), [city, tripId]);

  const flipRef = React.useRef<FlipBookController | null>(null);
  const [isMobile, setIsMobile] = React.useState(false);
  const [fullscreen, setFullscreen] = React.useState(false);
  const [soundOn, setSoundOn] = React.useState(false);
  const [currentPage, setCurrentPage] = React.useState(0);

  const [indexData, setIndexData] = React.useState<CityBookIndexResponse | null>(null);
  const [indexLoading, setIndexLoading] = React.useState(true);
  const [indexError, setIndexError] = React.useState<string | null>(null);

  const [search, setSearch] = React.useState("");
  const [tocTab, setTocTab] = React.useState<"all" | "bookmarks" | "wishlist">("all");
  const [bookmarks, setBookmarks] = React.useState<string[]>([]);
  const [wishlist, setWishlist] = React.useState<WishlistEntry[]>([]);
  const [addingId, setAddingId] = React.useState<string | null>(null);
  const [localAdded, setLocalAdded] = React.useState<Set<string>>(() => new Set());

  const [pagesCache, setPagesCache] = React.useState<Record<string, CityBookPageData>>({});
  const [photoIndexByEntry, setPhotoIndexByEntry] = React.useState<Record<string, number>>({});
  const [loadingIds, setLoadingIds] = React.useState<Set<string>>(() => new Set());

  const entries = React.useMemo(() => indexData?.entries ?? [], [indexData]);

  // Responsive single-page mobile vs two-page spread desktop
  React.useEffect(() => {
    const mq = window.matchMedia(MOBILE_BOOK_QUERY);
    const update = () => setIsMobile(mq.matches);
    const t = window.setTimeout(update, 0);
    mq.addEventListener("change", update);
    return () => {
      window.clearTimeout(t);
      mq.removeEventListener("change", update);
    };
  }, []);

  // Load saved bookmarks & wishlist for this trip/city + lock page scroll
  React.useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = window.setTimeout(() => {
      setBookmarks(readBookmarks(city));
      setWishlist(readWishlist(wKey));
    }, 0);
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
    };
  }, [city, wKey]);

  // Fetch City Book index (works for Chennai and any Indian city via Wikipedia + Geoapify)
  React.useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ mode: "index", city });
    if (state) params.set("state", state);
    if (lat !== null && Number.isFinite(lat)) params.set("lat", String(lat));
    if (lng !== null && Number.isFinite(lng)) params.set("lng", String(lng));

    const t = window.setTimeout(() => {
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
      window.clearTimeout(t);
    };
  }, [city, state, lat, lng]);

  const fetchEntryPage = React.useCallback(
    async (entry: CityBookIndexEntry) => {
      if (pagesCache[entry.id]) return;
      setLoadingIds((prev) => new Set(prev).add(entry.id));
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
        /* keep missing fields hidden honestly */
      } finally {
        setLoadingIds((prev) => {
          const next = new Set(prev);
          next.delete(entry.id);
          return next;
        });
      }
    },
    [city, state, pagesCache],
  );

  // Build ordered physical book leaves (exact text; continues onto extra leaf if long!)
  const leaves: BookLeaf[] = React.useMemo(() => {
    const list: BookLeaf[] = [
      { kind: "cover", key: "front-cover" },
      { kind: "endpaper", key: "front-endpaper" },
      { kind: "contents", key: "contents" },
    ];
    entries.forEach((entry, idx) => {
      list.push({ kind: "place", key: `place-${entry.id}`, entry, entryIndex: idx });
      const data = pagesCache[entry.id];
      const [, overflow] = splitExactText(data?.description, CONTINUATION_LIMIT);
      if (overflow) {
        list.push({
          kind: "continuation",
          key: `cont-${entry.id}`,
          entry,
          text: overflow,
        });
      }
    });
    list.push({ kind: "back-cover", key: "back-cover" });
    return list;
  }, [entries, pagesCache]);

  const placePageIndexById = React.useMemo(() => {
    const map = new Map<string, number>();
    leaves.forEach((leaf, idx) => {
      if (leaf.kind === "place") map.set(leaf.entry.id, idx);
    });
    return map;
  }, [leaves]);

  // Lazy-fetch visible place pages + adjacent next page only (never bulk-download all!)
  React.useEffect(() => {
    const toLoad = new Set<string>();
    for (const offset of [-1, 0, 1, 2]) {
      const leaf = leaves[currentPage + offset];
      if (leaf && leaf.kind === "place" && !pagesCache[leaf.entry.id]) {
        toLoad.add(leaf.entry.id);
      }
    }
    if (toLoad.size === 0) return;
    const t = window.setTimeout(() => {
      for (const id of toLoad) {
        const entry = entries.find((e) => e.id === id);
        if (entry) void fetchEntryPage(entry);
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [currentPage, leaves, entries, pagesCache, fetchEntryPage]);

  const flipTo = React.useCallback(
    (targetIdx: number) => {
      const ctrl = flipRef.current?.pageFlip();
      if (!ctrl) return;
      const clamped = Math.max(0, Math.min(leaves.length - 1, targetIdx));
      if (reduce) ctrl.turnToPage(clamped);
      else ctrl.flip(clamped, "bottom");
    },
    [leaves.length, reduce],
  );

  const flipPrev = React.useCallback(() => {
    const ctrl = flipRef.current?.pageFlip();
    if (!ctrl) return;
    if (reduce) ctrl.turnToPage(Math.max(0, currentPage - 1));
    else ctrl.flipPrev("bottom");
  }, [currentPage, reduce]);

  const flipNext = React.useCallback(() => {
    const ctrl = flipRef.current?.pageFlip();
    if (!ctrl) return;
    if (reduce) ctrl.turnToPage(Math.min(leaves.length - 1, currentPage + 1));
    else ctrl.flipNext("bottom");
  }, [currentPage, leaves.length, reduce]);

  // Keyboard shortcuts
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight") flipNext();
      if (e.key === "ArrowLeft") flipPrev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flipNext, flipPrev, onClose]);

  const toggleBookmark = (entryId: string) => {
    setBookmarks((prev) => {
      const exists = prev.includes(entryId);
      const next = exists ? prev.filter((id) => id !== entryId) : [...prev, entryId];
      writeBookmarks(city, next);
      toast.success(exists ? "Ribbon bookmark removed" : "Bookmarked with ribbon");
      return next;
    });
  };

  const wishlistIds = React.useMemo(() => new Set(wishlist.map((w) => w.id)), [wishlist]);

  const toggleWishlist = (entry: CityBookIndexEntry, data?: CityBookPageData) => {
    setWishlist((prev) => {
      const exists = prev.some((w) => w.id === entry.id);
      const next = exists
        ? prev.filter((w) => w.id !== entry.id)
        : [
            ...prev,
            {
              id: entry.id,
              name: entry.name,
              category: entry.category ?? "sight",
              categoryLabel: data?.categoryLabel ?? entry.categoryLabel,
              lat: data?.lat ?? entry.lat,
              lng: data?.lng ?? entry.lng,
              address: data?.address ?? entry.address,
              externalUrl: data?.wikiUrl ?? null,
              notes: data?.description ?? null,
            },
          ];
      writeWishlist(wKey, next);
      toast.success(exists ? `Removed ${entry.name} from wishlist` : `Liked — added ${entry.name} to wishlist`);
      return next;
    });
  };

  const handleAdd = async (payload: CityBookAddPayload, id: string) => {
    setAddingId(id);
    try {
      await onAddPlace(payload);
      setLocalAdded((prev) => new Set(prev).add(payload.name.toLowerCase()));
    } finally {
      setAddingId(null);
    }
  };

  const pageWidth = fullscreen ? (isMobile ? 350 : 490) : isMobile ? 320 : 420;
  const pageHeight = fullscreen ? (isMobile ? 560 : 660) : isMobile ? 500 : 570;

  // Keep key stable during reading, flipping, liking, and lazy page loads!
  const flipBookKey = `${city}-${entries.length}-${isMobile ? "m" : "d"}-${fullscreen ? "f" : "w"}-${reduce ? "r" : "a"}`;
  const contentsIndex = 2;

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-state="open"
      aria-label={`${city} City Book`}
      onClick={(e) => {
        if (!fullscreen && e.target === e.currentTarget) onClose();
      }}
      className={cn(
        "citybook-desk fixed inset-0 z-[80] flex flex-col overflow-hidden transition-all duration-300",
        fullscreen ? "p-0" : "p-2.5 sm:p-5",
      )}
    >
      {/* Top toolbar */}
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-2 px-2 pb-2 pt-1 safe-top sm:px-4">
        <div className="flex min-w-0 items-center gap-2 text-[#f4e6c6]">
          <BookOpen className="size-4 shrink-0 text-[#e6c680]" aria-hidden />
          <span className="truncate font-mono text-[11px] font-semibold uppercase tracking-[0.16em]">
            {city} · City Book
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => flipTo(contentsIndex)}
            className="desk-nav-btn text-[#f4e6c6] hover:bg-white/15"
          >
            <List className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">Contents</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTocTab("wishlist");
              flipTo(contentsIndex);
            }}
            className="desk-nav-btn text-[#f4e6c6] hover:bg-white/15"
          >
            <Heart className={cn("size-3.5", wishlist.length > 0 && "fill-[#e67e73] text-[#e67e73]")} aria-hidden />
            <span className="hidden sm:inline">Wishlist</span>
            {wishlist.length > 0 ? <span className="tabular-nums">({wishlist.length})</span> : null}
          </button>

          <button
            type="button"
            onClick={() => setSoundOn((v) => !v)}
            aria-label={soundOn ? "Mute page turn sound" : "Enable page turn sound"}
            aria-pressed={soundOn}
            title={soundOn ? "Sound on" : "Sound off"}
            className="desk-nav-btn px-2.5 text-[#f4e6c6] hover:bg-white/15"
          >
            {soundOn ? <Volume2 className="size-3.5" aria-hidden /> : <VolumeX className="size-3.5 opacity-75" aria-hidden />}
          </button>

          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            aria-label={fullscreen ? "Exit full screen" : "Open full screen"}
            title={fullscreen ? "Window mode" : "Full screen"}
            className="desk-nav-btn px-2.5 text-[#f4e6c6] hover:bg-white/15"
          >
            {fullscreen ? <Minimize2 className="size-3.5" aria-hidden /> : <Maximize2 className="size-3.5" aria-hidden />}
            <span className="hidden sm:inline">{fullscreen ? "Window" : "Full screen"}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close city book"
            className="desk-nav-btn px-2.5 text-[#f4e6c6] hover:bg-white/15"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </header>

      {/* Book resting on the warm desk */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-1 py-2">
        {indexLoading ? (
          <div className="flex flex-col items-center gap-3 text-[#f4e6c6]">
            <Spinner className="size-6 text-[#e6c680]" />
            <p className="font-mono text-xs uppercase tracking-[0.14em]">Binding {city} City Book…</p>
          </div>
        ) : indexError ? (
          <div className="max-w-sm rounded-2xl border border-[#e6c680]/30 bg-[#1a221d] p-6 text-center text-[#f4e6c6]">
            <p className="text-sm">{indexError}</p>
            <Button type="button" variant="outline" size="sm" className="mt-4" onClick={onClose}>
              Close book
            </Button>
          </div>
        ) : (
          <div className="citybook-book relative flex items-center justify-center">
            {/* Stacked page edges & clothbound board backing */}
            <div aria-hidden className="citybook-board" />
            {!isMobile && currentPage > 0 ? <div aria-hidden className="citybook-stack citybook-stack--left" /> : null}
            {currentPage < leaves.length - 1 ? <div aria-hidden className="citybook-stack citybook-stack--right" /> : null}

            {/* Centre gutter shadow across open two-page spread */}
            {!isMobile && currentPage > 0 && currentPage < leaves.length - 1 ? (
              <div aria-hidden className="citybook-gutter" />
            ) : null}

            <HTMLFlipBook
              key={flipBookKey}
              ref={flipRef}
              className="relative z-10 shadow-2xl"
              style={{ margin: "0 auto" }}
              startPage={Math.min(currentPage, leaves.length - 1)}
              size="fixed"
              width={pageWidth}
              height={pageHeight}
              minWidth={280}
              maxWidth={560}
              minHeight={420}
              maxHeight={760}
              drawShadow={!reduce}
              flippingTime={reduce ? 1 : 680}
              usePortrait={isMobile}
              startZIndex={0}
              autoSize={false}
              maxShadowOpacity={0.48}
              showCover={true}
              mobileScrollSupport={true}
              clickEventForward={true}
              useMouseEvents={true}
              swipeDistance={28}
              showPageCorners={!reduce}
              disableFlipByClick={false}
              onFlip={(e: { data: number }) => {
                setCurrentPage(e.data);
                if (soundOn && !reduce) playPaperSound();
              }}
            >
              {leaves.map((leaf, leafIdx) => {
                const side: "left" | "right" | "single" = isMobile
                  ? "single"
                  : leafIdx % 2 === 0
                    ? "right"
                    : "left";

                if (leaf.kind === "cover") {
                  return (
                    <HardCoverPage
                      key={leaf.key}
                      city={city}
                      state={state}
                      accentHex={theme.accentHex}
                      placeCount={entries.length}
                      coverPhoto={indexData?.coverPhoto ?? null}
                      onOpen={flipNext}
                    />
                  );
                }

                if (leaf.kind === "endpaper") {
                  return (
                    <EndpaperLeaf
                      key={leaf.key}
                      city={city}
                      state={state}
                      placeCount={entries.length}
                    />
                  );
                }

                if (leaf.kind === "contents") {
                  return (
                    <ContentsLeaf
                      key={leaf.key}
                      side={side}
                      pageNum={leafIdx + 1}
                      city={city}
                      entries={entries}
                      search={search}
                      onSearch={setSearch}
                      tocTab={tocTab}
                      onTocTab={setTocTab}
                      bookmarks={bookmarks}
                      wishlist={wishlist}
                      addedNames={addedNames}
                      localAdded={localAdded}
                      addingId={addingId}
                      placePageIndexById={placePageIndexById}
                      onJump={flipTo}
                      onAdd={handleAdd}
                      onToggleWishlist={(item) => {
                        const found = entries.find((e) => e.id === item.id);
                        if (found) toggleWishlist(found, pagesCache[found.id]);
                      }}
                    />
                  );
                }

                if (leaf.kind === "place") {
                  const data = pagesCache[leaf.entry.id];
                  const [firstText, overflowText] = splitExactText(data?.description, CONTINUATION_LIMIT);
                  const liked = wishlistIds.has(leaf.entry.id);
                  const bookmarked = bookmarks.includes(leaf.entry.id);
                  const added =
                    localAdded.has(leaf.entry.name.toLowerCase()) ||
                    Boolean(addedNames?.has(leaf.entry.name.toLowerCase()));
                  const photos =
                    data && Array.isArray(data.photos) && data.photos.length > 0
                      ? data.photos
                      : data?.photo
                        ? [data.photo]
                        : [];
                  const photoIdx = photoIndexByEntry[leaf.entry.id] ?? 0;

                  return (
                    <PlaceLeaf
                      key={leaf.key}
                      side={side}
                      pageNum={leafIdx + 1}
                      chapter={leaf.entryIndex + 1}
                      city={city}
                      entry={leaf.entry}
                      data={data}
                      displayText={firstText}
                      hasContinuation={Boolean(overflowText)}
                      loading={loadingIds.has(leaf.entry.id)}
                      photos={photos}
                      photoIdx={photoIdx}
                      onChoosePhoto={(pi) =>
                        setPhotoIndexByEntry((prev) => ({ ...prev, [leaf.entry.id]: pi }))
                      }
                      bookmarked={bookmarked}
                      onToggleBookmark={() => toggleBookmark(leaf.entry.id)}
                      liked={liked}
                      onToggleLike={() => toggleWishlist(leaf.entry, data)}
                      added={added}
                      adding={addingId === leaf.entry.id}
                      onAdd={() =>
                        void handleAdd(
                          {
                            name: leaf.entry.name.slice(0, 80),
                            category: leaf.entry.category ?? "sight",
                            address: data?.address ?? leaf.entry.address,
                            lat: data?.lat ?? leaf.entry.lat,
                            lng: data?.lng ?? leaf.entry.lng,
                            externalUrl: data?.wikiUrl ?? null,
                            notes: data?.description ? data.description.slice(0, 220) : null,
                          },
                          leaf.entry.id,
                        )
                      }
                    />
                  );
                }

                if (leaf.kind === "continuation") {
                  const data = pagesCache[leaf.entry.id];
                  const liked = wishlistIds.has(leaf.entry.id);
                  const bookmarked = bookmarks.includes(leaf.entry.id);
                  return (
                    <ContinuationLeaf
                      key={leaf.key}
                      side={side}
                      pageNum={leafIdx + 1}
                      city={city}
                      entry={leaf.entry}
                      text={leaf.text}
                      wikiUrl={data?.wikiUrl ?? null}
                      bookmarked={bookmarked}
                      liked={liked}
                      onToggleBookmark={() => toggleBookmark(leaf.entry.id)}
                      onToggleLike={() => toggleWishlist(leaf.entry, data)}
                    />
                  );
                }

                return (
                  <BackCoverPage
                    key={leaf.key}
                    city={city}
                    state={state}
                    accentHex={theme.accentHex}
                    onRestart={() => flipTo(0)}
                  />
                );
              })}
            </HTMLFlipBook>
          </div>
        )}
      </div>

      {/* Bottom control rail */}
      <footer className="relative z-20 flex shrink-0 items-center justify-center gap-4 px-4 pb-2 pt-1 safe-bottom">
        <button
          type="button"
          disabled={currentPage <= 0}
          onClick={flipPrev}
          className="desk-nav-btn text-[#f4e6c6] disabled:opacity-35"
        >
          <ChevronLeft className="size-3.5" aria-hidden /> Prev
        </button>

        <span className="font-mono text-[11px] font-medium text-[#e6c680] tabular-nums">
          {currentPage === 0
            ? "Front cover"
            : currentPage >= leaves.length - 1
              ? "Back cover"
              : `Page ${currentPage + 1} / ${leaves.length}`}
        </span>

        <button
          type="button"
          disabled={currentPage >= leaves.length - 1}
          onClick={flipNext}
          className="desk-nav-btn text-[#f4e6c6] disabled:opacity-35"
        >
          Next <ChevronRight className="size-3.5" aria-hidden />
        </button>
      </footer>
    </div>
  );
}

/* ── Book Pages (forwarded refs required by StPageFlip) ──────────────────── */

const HardCoverPage = React.forwardRef<
  HTMLDivElement,
  {
    city: string;
    state: string;
    accentHex: string;
    placeCount: number;
    coverPhoto: { url: string; author: string; license: string; sourceUrl: string } | null;
    onOpen: () => void;
  }
>(function HardCoverPage({ city, state, accentHex, placeCount, coverPhoto, onOpen }, ref) {
  return (
    <div ref={ref} data-density="hard" className="citybook-cover" style={{ ["--cover-accent" as string]: accentHex }}>
      <div className="relative z-20 flex h-full flex-col justify-between p-6 pl-10">
        {/* Embossed outer gilt border */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-4 left-7 rounded border border-[#e6c680]/35"
        />

        <div className="relative flex items-center justify-between gap-2 pt-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.22em] text-[#e6c680]/90">
            Field Guide · India
          </span>
          <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-[#f4e6c6]/70">
            {placeCount} plates
          </span>
        </div>

        <div className="relative space-y-4">
          {coverPhoto ? (
            <div className="citybook-plate relative mx-auto aspect-[4/3] w-full overflow-hidden rounded-[2px] border-2 border-[#e6c680]/45">
              <img src={coverPhoto.url} alt={city} className="h-full w-full object-cover" />
            </div>
          ) : null}

          <div className="space-y-1 text-center">
            <h1
              className="font-brand text-4xl font-bold leading-none tracking-[-0.02em] text-[#f6e7c3] sm:text-5xl"
              style={{ textShadow: "0 2px 3px rgba(0,0,0,0.65), 0 -1px 0 rgba(255,245,214,0.22)" }}
            >
              {city}
            </h1>
            {state ? (
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#e6c680]/80">
                {state}
              </p>
            ) : null}
          </div>
        </div>

        <div className="relative flex flex-col items-center gap-2 pb-2">
          <button
            type="button"
            {...stopFlipProps}
            onClick={onOpen}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#e6c680]/55 bg-[#e6c680]/15 px-5 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f4e6c6] transition-colors hover:bg-[#e6c680]/28"
          >
            <BookOpen className="size-3.5" aria-hidden /> Tap to open
          </button>
          {coverPhoto ? (
            <a
              href={coverPhoto.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              {...stopFlipProps}
              className="max-w-full truncate font-mono text-[8.5px] text-[#f4e6c6]/60 underline decoration-current/30"
            >
              {coverPhoto.author} · {coverPhoto.license}
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
});

const EndpaperLeaf = React.forwardRef<
  HTMLDivElement,
  { city: string; state: string; placeCount: number }
>(function EndpaperLeaf({ city, state, placeCount }, ref) {
  return (
    <div ref={ref} className="citybook-endpaper flex flex-col items-center justify-center p-8 text-center">
      <div className="relative z-20 space-y-3 rounded border border-[#e6c680]/30 bg-black/15 px-6 py-7 backdrop-blur-[1px]">
        <p className="font-mono text-[9.5px] uppercase tracking-[0.22em] text-[#e6c680]">
          Quorum Field Guide
        </p>
        <p className="font-brand text-2xl font-bold text-[#f4e6c6]">{city}</p>
        {state ? <p className="text-xs text-[#f4e6c6]/75">{state}</p> : null}
        <p className="pt-2 font-mono text-[10px] leading-relaxed text-[#f4e6c6]/65">
          {placeCount} real places sourced from Wikipedia, Wikimedia Commons &amp; Geoapify.
        </p>
      </div>
    </div>
  );
});

const ContentsLeaf = React.forwardRef<
  HTMLDivElement,
  {
    side: "left" | "right" | "single";
    pageNum: number;
    city: string;
    entries: CityBookIndexEntry[];
    search: string;
    onSearch: (val: string) => void;
    tocTab: "all" | "bookmarks" | "wishlist";
    onTocTab: (tab: "all" | "bookmarks" | "wishlist") => void;
    bookmarks: string[];
    wishlist: WishlistEntry[];
    addedNames?: Set<string>;
    localAdded: Set<string>;
    addingId: string | null;
    placePageIndexById: Map<string, number>;
    onJump: (pageIdx: number) => void;
    onAdd: (payload: CityBookAddPayload, id: string) => Promise<void>;
    onToggleWishlist: (item: WishlistEntry) => void;
  }
>(function ContentsLeaf(
  {
    side,
    pageNum,
    city,
    entries,
    search,
    onSearch,
    tocTab,
    onTocTab,
    bookmarks,
    wishlist,
    addedNames,
    localAdded,
    addingId,
    placePageIndexById,
    onJump,
    onAdd,
    onToggleWishlist,
  },
  ref,
) {
  const q = search.trim().toLowerCase();
  const rows =
    tocTab === "wishlist"
      ? wishlist.filter((w) => !q || w.name.toLowerCase().includes(q))
      : entries.filter((e) => {
          if (tocTab === "bookmarks" && !bookmarks.includes(e.id)) return false;
          if (!q) return true;
          return (
            e.name.toLowerCase().includes(q) ||
            (e.categoryLabel?.toLowerCase().includes(q) ?? false)
          );
        });

  return (
    <div ref={ref} data-side={side} className="citybook-page flex flex-col">
      <div className="citybook-page-scroll flex flex-1 flex-col gap-3 p-5 pb-10">
        <div className="border-b border-[#2b241a]/15 pb-2.5">
          <p className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.2em] text-[#7a5a32]">
            Contents
          </p>
          <h2 className="font-brand text-2xl font-bold leading-tight text-[#1e1912]">
            {city}
          </h2>
        </div>

        <div className="relative" {...stopFlipProps}>
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#6b5a42]"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search places…"
            className="h-8 rounded-md border-[#2b241a]/25 bg-white/65 pl-8 text-xs text-[#1e1912] placeholder:text-[#6b5a42]/70"
          />
        </div>

        <div
          className="grid grid-cols-3 rounded-md border border-[#2b241a]/15 bg-[#e6dac1]/60 p-0.5 font-mono text-[9.5px]"
          {...stopFlipProps}
        >
          {(
            [
              { key: "all", label: `All (${entries.length})` },
              { key: "bookmarks", label: `Saved (${bookmarks.length})` },
              { key: "wishlist", label: `Wishlist (${wishlist.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onTocTab(t.key)}
              className={cn(
                "rounded py-1 font-semibold transition-colors",
                tocTab === t.key
                  ? "bg-[#f8f2e4] text-[#1e1912] shadow-sm"
                  : "text-[#6b5a42] hover:text-[#1e1912]",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {rows.length === 0 ? (
          <p className="py-10 text-center text-xs italic text-[#6b5a42]">
            {tocTab === "wishlist"
              ? "Tap the heart on any page to save places to this trip’s wishlist."
              : tocTab === "bookmarks"
                ? "No ribbon bookmarks yet."
                : "No places match that search."}
          </p>
        ) : tocTab === "wishlist" ? (
          <ul className="divide-y divide-[#2b241a]/12" {...stopFlipProps}>
            {(rows as WishlistEntry[]).map((item) => {
              const target = placePageIndexById.get(item.id);
              const added =
                localAdded.has(item.name.toLowerCase()) ||
                Boolean(addedNames?.has(item.name.toLowerCase()));
              return (
                <li key={item.id} className="flex items-center gap-2 py-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (target !== undefined) onJump(target);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate font-brand text-sm font-bold text-[#1e1912]">
                      {item.name}
                    </span>
                    {item.categoryLabel ? (
                      <span className="block truncate font-mono text-[9.5px] text-[#7a5a32]">
                        {item.categoryLabel}
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    disabled={added || addingId === item.id}
                    onClick={() =>
                      void onAdd(
                        {
                          name: item.name,
                          category: item.category,
                          address: item.address,
                          lat: item.lat,
                          lng: item.lng,
                          externalUrl: item.externalUrl,
                          notes: item.notes,
                        },
                        item.id,
                      )
                    }
                    className="inline-flex h-6 shrink-0 items-center gap-1 rounded bg-[#1d4a36] px-2 font-mono text-[9.5px] font-semibold text-[#f4e6c6] disabled:opacity-60"
                  >
                    {added ? <Check className="size-3" /> : <Plus className="size-3" />}
                    {added ? "Added" : "Add"}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${item.name} from wishlist`}
                    onClick={() => onToggleWishlist(item)}
                    className="p-1 text-[#b84a42] hover:opacity-75"
                  >
                    <Heart className="size-3.5 fill-current" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="divide-y divide-[#2b241a]/12" {...stopFlipProps}>
            {(rows as CityBookIndexEntry[]).map((entry) => {
              const target = placePageIndexById.get(entry.id) ?? 0;
              const isBookmarked = bookmarks.includes(entry.id);
              const isLiked = wishlist.some((w) => w.id === entry.id);
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => onJump(target)}
                    className="flex w-full items-baseline gap-2 py-2 text-left transition-colors hover:bg-[#8a5a2b]/8"
                  >
                    <span className="min-w-0 truncate font-brand text-[13.5px] font-bold text-[#1e1912]">
                      {entry.name}
                    </span>
                    <span aria-hidden className="mx-0.5 min-w-2 flex-1 border-b border-dotted border-[#2b241a]/25" />
                    {isLiked ? <Heart className="size-3 shrink-0 translate-y-0.5 fill-[#b84a42] text-[#b84a42]" aria-hidden /> : null}
                    {isBookmarked ? <BookmarkCheck className="size-3 shrink-0 translate-y-0.5 text-[#1d4a36]" aria-hidden /> : null}
                    <span className="shrink-0 font-mono text-[10px] text-[#6b5a42] tabular-nums">
                      {target + 1}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <span className="absolute bottom-2.5 right-5 z-30 font-mono text-[10px] text-[#7a5a32] tabular-nums">
        {pageNum}
      </span>
    </div>
  );
});

const PlaceLeaf = React.forwardRef<
  HTMLDivElement,
  {
    side: "left" | "right" | "single";
    pageNum: number;
    chapter: number;
    city: string;
    entry: CityBookIndexEntry;
    data: CityBookPageData | undefined;
    displayText: string | null;
    hasContinuation: boolean;
    loading: boolean;
    photos: Array<{ url: string; author: string; license: string; sourceUrl: string }>;
    photoIdx: number;
    onChoosePhoto: (idx: number) => void;
    bookmarked: boolean;
    onToggleBookmark: () => void;
    liked: boolean;
    onToggleLike: () => void;
    added: boolean;
    adding: boolean;
    onAdd: () => void;
  }
>(function PlaceLeaf(
  {
    side,
    pageNum,
    chapter,
    city,
    entry,
    data,
    displayText,
    hasContinuation,
    loading,
    photos,
    photoIdx,
    onChoosePhoto,
    bookmarked,
    onToggleBookmark,
    liked,
    onToggleLike,
    added,
    adding,
    onAdd,
  },
  ref,
) {
  const activePhoto = photos[photoIdx] ?? photos[0] ?? null;
  const mapHref =
    data?.mapUrl ??
    (entry.lat !== null && entry.lng !== null
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${entry.lat},${entry.lng}`)}`
      : null);

  return (
    <div ref={ref} data-side={side} className="citybook-page flex flex-col">
      {/* Draped silk ribbon bookmark when saved */}
      {bookmarked ? (
        <div
          aria-hidden
          className="citybook-ribbon pointer-events-none absolute right-5 top-0 z-30 h-11 w-5 bg-[#9e2a2b] shadow-md"
        />
      ) : null}

      <div className="citybook-page-scroll flex flex-1 flex-col gap-2.5 p-4 pb-9 sm:p-5 sm:pb-10">
        {/* Chapter bar + bookmark & wishlist heart */}
        <div className="flex items-center justify-between gap-2 pr-1">
          <span className="truncate font-mono text-[9.5px] font-semibold uppercase tracking-[0.18em] text-[#7a5a32]">
            Plate {String(chapter).padStart(2, "0")} · {city}
          </span>
          <div className="flex items-center gap-1" {...stopFlipProps}>
            <button
              type="button"
              aria-label={liked ? "Remove from wishlist" : "Add to wishlist"}
              aria-pressed={liked}
              onClick={onToggleLike}
              className={cn(
                "flex size-7 items-center justify-center rounded-full border transition-colors",
                liked
                  ? "border-[#b84a42] bg-[#b84a42]/12 text-[#b84a42]"
                  : "border-[#2b241a]/20 bg-white/50 text-[#5a4a34] hover:border-[#b84a42]/50",
              )}
            >
              <Heart className={cn("size-3.5", liked && "fill-current")} aria-hidden />
            </button>
            <button
              type="button"
              aria-label={bookmarked ? "Remove ribbon bookmark" : "Bookmark this page"}
              aria-pressed={bookmarked}
              onClick={onToggleBookmark}
              className={cn(
                "flex size-7 items-center justify-center rounded-full border transition-colors",
                bookmarked
                  ? "border-[#1d4a36] bg-[#1d4a36] text-[#f4e6c6]"
                  : "border-[#2b241a]/20 bg-white/50 text-[#5a4a34] hover:border-[#1d4a36]/50",
              )}
            >
              {bookmarked ? <BookmarkCheck className="size-3.5" aria-hidden /> : <Bookmark className="size-3.5" aria-hidden />}
            </button>
          </div>
        </div>

        {/* Printed guidebook plate photograph */}
        <div className="space-y-1.5">
          <div className="citybook-plate relative aspect-[4/3] w-full overflow-hidden rounded-[2px] p-1.5">
            <div className="relative h-full w-full overflow-hidden bg-[#d8cbb0]">
              {activePhoto ? (
                <img
                  src={activePhoto.url}
                  alt={entry.name}
                  className="h-full w-full object-cover"
                />
              ) : loading ? (
                <div className="citybook-skeleton flex h-full w-full items-center justify-center">
                  <Spinner className="size-5 text-[#7a5a32]" />
                </div>
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-[#6b5a42]">
                  <BookOpen className="size-6 opacity-45" aria-hidden />
                  <span className="font-mono text-[9.5px] uppercase tracking-widest">
                    No plate in the open archive
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2" {...stopFlipProps}>
            {photos.length > 1 ? (
              <div className="flex items-center gap-1">
                {photos.map((plate, pi) => (
                  <button
                    key={plate.url}
                    type="button"
                    aria-label={`Photo ${pi + 1} of ${photos.length}`}
                    onClick={() => onChoosePhoto(pi)}
                    className={cn(
                      "h-6 w-8 overflow-hidden rounded-[2px] border transition-all",
                      pi === photoIdx ? "border-[#1d4a36] opacity-100" : "border-[#2b241a]/25 opacity-60 hover:opacity-100",
                    )}
                  >
                    <img src={plate.url} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            ) : (
              <span />
            )}

            {activePhoto ? (
              <a
                href={activePhoto.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 truncate font-mono text-[9px] text-[#6b5a42] underline decoration-[#6b5a42]/40"
              >
                {activePhoto.author} · {activePhoto.license}
              </a>
            ) : null}
          </div>
        </div>

        {/* Text below plate (exact source text, missing fields hidden honestly) */}
        <div className="space-y-1.5 pt-0.5">
          {(data?.categoryLabel ?? entry.categoryLabel) ? (
            <span className="inline-flex rounded bg-[#1d4a36]/10 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#1d4a36]">
              {data?.categoryLabel ?? entry.categoryLabel}
            </span>
          ) : null}
          <h2 className="font-brand text-xl font-bold leading-tight text-[#1e1912] sm:text-[22px]">
            {entry.name}
          </h2>
          {displayText ? (
            <p className="text-[12.5px] leading-[1.58] text-[#352d22]">
              {displayText}
              {hasContinuation ? (
                <span className="ml-1 font-mono text-[9.5px] italic text-[#7a5a32]">
                  (continued →)
                </span>
              ) : null}
            </p>
          ) : loading ? (
            <div className="space-y-1.5 pt-1">
              <div className="citybook-skeleton h-2.5 w-full rounded" />
              <div className="citybook-skeleton h-2.5 w-4/5 rounded" />
            </div>
          ) : null}

          {(data?.bestTime || data?.openingHours || entry.openingHours || data?.address || entry.address) ? (
            <div className="space-y-1 border-t border-[#2b241a]/12 pt-2 text-[11px] leading-snug text-[#4d4131]">
              {data?.bestTime ? (
                <p className="flex items-start gap-1.5">
                  <Clock className="mt-0.5 size-3 shrink-0 text-[#7a5a32]" aria-hidden />
                  <span><strong>Best time:</strong> {data.bestTime}</span>
                </p>
              ) : null}
              {(data?.openingHours ?? entry.openingHours) ? (
                <p className="flex items-start gap-1.5">
                  <Clock className="mt-0.5 size-3 shrink-0 text-[#7a5a32]" aria-hidden />
                  <span>{data?.openingHours ?? entry.openingHours}</span>
                </p>
              ) : null}
              {(data?.address ?? entry.address) ? (
                <p className="flex items-start gap-1.5">
                  <MapPin className="mt-0.5 size-3 shrink-0 text-[#7a5a32]" aria-hidden />
                  <span>{data?.address ?? entry.address}</span>
                </p>
              ) : null}
            </div>
          ) : null}

          {data?.wikiUrl && !hasContinuation ? (
            <a
              href={data.wikiUrl}
              target="_blank"
              rel="noopener noreferrer"
              {...stopFlipProps}
              className="inline-flex w-fit items-center gap-1 font-mono text-[9.5px] font-semibold text-[#1d4a36] underline underline-offset-2"
            >
              Wikipedia <ExternalLink className="size-2.5" aria-hidden />
            </a>
          ) : null}
        </div>

        {/* Bottom actions: Add to trip · Like/Wishlist · Navigate */}
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2" {...stopFlipProps}>
          <button
            type="button"
            disabled={added || adding}
            onClick={onAdd}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-full bg-[#1d4a36] px-3 text-[11.5px] font-semibold text-[#f4e6c6] transition-opacity hover:opacity-90 disabled:opacity-70"
          >
            {adding ? <Spinner className="size-3" /> : added ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
            {added ? "Added" : "Add to trip"}
          </button>

          {mapHref ? (
            <a
              href={mapHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-[#2b241a]/25 bg-white/60 px-3 text-[11.5px] font-semibold text-[#1e1912] transition-colors hover:bg-white"
            >
              <Navigation className="size-3.5" aria-hidden /> Navigate
            </a>
          ) : null}
        </div>
      </div>

      <span
        className={cn(
          "absolute bottom-2.5 z-30 font-mono text-[10px] text-[#7a5a32] tabular-nums",
          side === "left" ? "left-5" : "right-5",
        )}
      >
        {pageNum}
      </span>
    </div>
  );
});

const ContinuationLeaf = React.forwardRef<
  HTMLDivElement,
  {
    side: "left" | "right" | "single";
    pageNum: number;
    city: string;
    entry: CityBookIndexEntry;
    text: string;
    wikiUrl: string | null;
    bookmarked: boolean;
    liked: boolean;
    onToggleBookmark: () => void;
    onToggleLike: () => void;
  }
>(function ContinuationLeaf(
  { side, pageNum, city, entry, text, wikiUrl, bookmarked, liked, onToggleBookmark, onToggleLike },
  ref,
) {
  return (
    <div ref={ref} data-side={side} className="citybook-page flex flex-col">
      {bookmarked ? (
        <div aria-hidden className="citybook-ribbon pointer-events-none absolute right-5 top-0 z-30 h-11 w-5 bg-[#9e2a2b] shadow-md" />
      ) : null}
      <div className="citybook-page-scroll flex flex-1 flex-col gap-4 p-6 pb-10">
        <div className="flex items-center justify-between border-b border-[#2b241a]/15 pb-2.5">
          <span className="truncate font-mono text-[9.5px] uppercase tracking-[0.18em] text-[#7a5a32]">
            {entry.name} · Continued · {city}
          </span>
          <div className="flex items-center gap-1" {...stopFlipProps}>
            <button
              type="button"
              aria-label={liked ? "Remove from wishlist" : "Add to wishlist"}
              onClick={onToggleLike}
              className="flex size-7 items-center justify-center rounded-full border border-[#2b241a]/20 bg-white/50 text-[#b84a42]"
            >
              <Heart className={cn("size-3.5", liked && "fill-current")} aria-hidden />
            </button>
            <button
              type="button"
              aria-label={bookmarked ? "Remove bookmark" : "Bookmark"}
              onClick={onToggleBookmark}
              className="flex size-7 items-center justify-center rounded-full border border-[#2b241a]/20 bg-white/50 text-[#1d4a36]"
            >
              {bookmarked ? <BookmarkCheck className="size-3.5" aria-hidden /> : <Bookmark className="size-3.5" aria-hidden />}
            </button>
          </div>
        </div>
        <p className="text-[13.5px] leading-[1.72] text-[#352d22]">{text}</p>
        {wikiUrl ? (
          <a
            href={wikiUrl}
            target="_blank"
            rel="noopener noreferrer"
            {...stopFlipProps}
            className="inline-flex w-fit items-center gap-1 font-mono text-[10px] font-semibold text-[#1d4a36] underline underline-offset-2"
          >
            Read full article on Wikipedia <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : null}
      </div>
      <span
        className={cn(
          "absolute bottom-2.5 z-30 font-mono text-[10px] text-[#7a5a32] tabular-nums",
          side === "left" ? "left-5" : "right-5",
        )}
      >
        {pageNum}
      </span>
    </div>
  );
});

const BackCoverPage = React.forwardRef<
  HTMLDivElement,
  { city: string; state: string; accentHex: string; onRestart: () => void }
>(function BackCoverPage({ city, state, accentHex, onRestart }, ref) {
  return (
    <div ref={ref} data-density="hard" className="citybook-cover" style={{ ["--cover-accent" as string]: accentHex }}>
      <div className="relative z-20 flex h-full flex-col items-center justify-between p-8 text-center">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-4 right-7 rounded border border-[#e6c680]/30"
        />
        <span className="font-mono text-[9.5px] uppercase tracking-[0.22em] text-[#e6c680]/80">
          Quorum · Field Guide
        </span>
        <div className="space-y-2">
          <p className="font-brand text-3xl font-bold text-[#f4e6c6]">{city}</p>
          {state ? <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#e6c680]/75">{state}</p> : null}
          <p className="mx-auto max-w-[240px] pt-2 text-[11px] leading-relaxed text-[#f4e6c6]/70">
            Photographs &amp; descriptions sourced live from Wikipedia, Wikimedia Commons, and Geoapify.
          </p>
        </div>
        <button
          type="button"
          {...stopFlipProps}
          onClick={onRestart}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#e6c680]/45 bg-[#e6c680]/12 px-4 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f4e6c6] hover:bg-[#e6c680]/25"
        >
          Back to front cover
        </button>
      </div>
    </div>
  );
});
