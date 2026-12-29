"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import HTMLFlipBook from "react-pageflip";
import { useReducedMotion } from "motion/react";
import {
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

const WISHLIST_KEY = "quorum-city-book-wishlist-v1:";
const CONTINUATION_LIMIT = 360;
const MOBILE_BOOK_QUERY = "(max-width: 767px)";

interface FlipControllerInternal {
  flip: (point: { x: number; y: number }) => void;
  getDirectionByPoint: (point: { x: number; y: number }) => number;
}

interface PageCollectionInternal {
  getSpread: () => number[][];
  getSpreadIndexByPage: (page: number) => number | null;
  getCurrentSpreadIndex: () => number;
  setCurrentSpreadIndex: (spreadIndex: number) => void;
}

interface PageFlipInstance {
  flipNext: (corner?: "top" | "bottom") => void;
  flipPrev: (corner?: "top" | "bottom") => void;
  flip: (pageNum: number, corner?: "top" | "bottom") => void;
  turnToPage: (pageNum: number) => void;
  turnToNextPage: () => void;
  turnToPrevPage: () => void;
  getCurrentPageIndex: () => number;
  getBoundsRect?: () => { left: number; top: number; width: number; height: number; pageWidth: number };
  getState?: () => string;
  getRender?: () => { finishAnimation?: () => void; update?: () => void };
  getFlipController?: () => FlipControllerInternal | undefined;
  getPageCollection?: () => PageCollectionInternal | undefined;
}

interface FlipBookController {
  pageFlip: () => PageFlipInstance;
}

/**
 * Triggers StPageFlip's real 3D curl animation with a guaranteed direction
 * (`0` = forward / Next, `1` = backward / Prev). This avoids StPageFlip's
 * hardcoded screen-coordinate flipPrev/flipNext quirk in mobile portrait mode
 * where `x: 10` or stale `boundsRect.left` can flip in the wrong direction.
 */
function runLockedFlip(ctrl: PageFlipInstance, dir: 0 | 1): boolean {
  const fc = ctrl.getFlipController?.();
  const rect = ctrl.getBoundsRect?.();
  if (!fc || !rect || typeof fc.getDirectionByPoint !== "function") return false;

  const pt =
    dir === 0
      ? { x: rect.left + rect.width - 10, y: Math.max(2, rect.height - 2) }
      : { x: rect.left + 10, y: Math.max(2, rect.height - 2) };

  const origGetDir = fc.getDirectionByPoint;
  fc.getDirectionByPoint = () => dir;
  try {
    fc.flip(pt);
  } finally {
    fc.getDirectionByPoint = origGetDir;
  }
  return ctrl.getState?.() === "flipping";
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

function googleMapsUrl(
  name: string,
  city: string,
  lat: number | null,
  lng: number | null,
  existingMapUrl?: string | null,
): string {
  if (existingMapUrl) return existingMapUrl;
  if (lat !== null && lng !== null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name}, ${city}`)}`;
}

let sharedPaperCtx: AudioContext | null = null;

function getPaperAudioCtx(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedPaperCtx || sharedPaperCtx.state === "closed") {
      sharedPaperCtx = new AudioCtx();
    }
    if (sharedPaperCtx.state === "suspended") {
      void sharedPaperCtx.resume().catch(() => undefined);
    }
    return sharedPaperCtx;
  } catch {
    return null;
  }
}

/** Generates warm pink-filtered noise so paper turns sound silky instead of harsh static. */
function makePinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const out = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
    b6 = white * 0.115926;
    out[i] = Math.max(-1, Math.min(1, pink));
  }
  return buffer;
}

/** Warm, tactile foley mimicking turning a thick printed guidebook sheet. */
function playPaperSound() {
  try {
    const ctx = getPaperAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Soft thumb lift & gentle fiber release
    const liftDur = 0.12;
    const liftSrc = ctx.createBufferSource();
    liftSrc.buffer = makePinkNoiseBuffer(ctx, liftDur);
    const liftBand = ctx.createBiquadFilter();
    liftBand.type = "bandpass";
    liftBand.frequency.setValueAtTime(620, now);
    liftBand.frequency.exponentialRampToValueAtTime(1180, now + liftDur);
    liftBand.Q.value = 0.65;
    const liftGain = ctx.createGain();
    liftGain.gain.setValueAtTime(0.0001, now);
    liftGain.gain.linearRampToValueAtTime(0.055, now + 0.03);
    liftGain.gain.exponentialRampToValueAtTime(0.0001, now + liftDur);
    liftSrc.connect(liftBand);
    liftBand.connect(liftGain);
    liftGain.connect(ctx.destination);
    liftSrc.start(now);

    // 2. Smooth arcing sheet swoosh (rolls softly instead of hissing)
    const arcStart = now + 0.07;
    const arcDur = 0.28;
    const arcSrc = ctx.createBufferSource();
    arcSrc.buffer = makePinkNoiseBuffer(ctx, arcDur);
    const arcFilter = ctx.createBiquadFilter();
    arcFilter.type = "bandpass";
    arcFilter.frequency.setValueAtTime(480, arcStart);
    arcFilter.frequency.exponentialRampToValueAtTime(1550, arcStart + arcDur * 0.45);
    arcFilter.frequency.exponentialRampToValueAtTime(520, arcStart + arcDur);
    arcFilter.Q.value = 0.55;
    const arcGain = ctx.createGain();
    arcGain.gain.setValueAtTime(0.0001, arcStart);
    arcGain.gain.linearRampToValueAtTime(0.095, arcStart + arcDur * 0.36);
    arcGain.gain.exponentialRampToValueAtTime(0.0001, arcStart + arcDur);
    arcSrc.connect(arcFilter);
    arcFilter.connect(arcGain);
    arcGain.connect(ctx.destination);
    arcSrc.start(arcStart);

    // 3. Quiet muted landing settle as the page rests against the book
    const thudStart = now + 0.28;
    const thudDur = 0.14;
    const thudSrc = ctx.createBufferSource();
    thudSrc.buffer = makePinkNoiseBuffer(ctx, thudDur);
    const thudFilter = ctx.createBiquadFilter();
    thudFilter.type = "lowpass";
    thudFilter.frequency.setValueAtTime(420, thudStart);
    thudFilter.frequency.exponentialRampToValueAtTime(140, thudStart + thudDur);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.0001, thudStart);
    thudGain.gain.linearRampToValueAtTime(0.065, thudStart + 0.02);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, thudStart + thudDur);
    thudSrc.connect(thudFilter);
    thudFilter.connect(thudGain);
    thudGain.connect(ctx.destination);
    thudSrc.start(thudStart);
  } catch {
    /* ignore audio errors / autoplay policies */
  }
}

/**
 * Keeps child buttons/links/inputs clickable inside StPageFlip without triggering a
 * page turn. Intentionally does NOT stop mousemove/pointermove so drags that cross
 * over a control never stall mid-curl.
 */
const stopFlipProps = {
  onMouseDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onTouchStart: (e: React.SyntheticEvent) => e.stopPropagation(),
  onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onClick: (e: React.SyntheticEvent) => e.stopPropagation(),
};

/**
 * Lightweight pub/sub store so leaf components (Heart/Wishlist, Add to trip,
 * photo plate thumbnails, lazy Wikipedia copy) update LIVE without changing
 * `HTMLFlipBook`'s `props.children` — eliminating page jumps caused by
 * `StPageFlip.updateFromHtml()`!
 */
interface BookLiveSnapshot {
  wishlist: WishlistEntry[];
  pagesCache: Record<string, CityBookPageData>;
  photoIndexByEntry: Record<string, number>;
  loadingIds: Set<string>;
  addingId: string | null;
  localAdded: Set<string>;
  tocTab: "all" | "wishlist";
  search: string;
}

interface BookLiveStore {
  getSnapshot: () => BookLiveSnapshot;
  subscribe: (listener: () => void) => () => void;
  setSnapshot: (updater: (prev: BookLiveSnapshot) => BookLiveSnapshot) => void;
}

function createBookStore(initial: BookLiveSnapshot): BookLiveStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSnapshot: (updater) => {
      state = updater(state);
      for (const fn of listeners) fn();
    },
  };
}

interface BookContextValue {
  store: BookLiveStore;
  city: string;
  addedNames?: Set<string>;
  toggleWishlist: (entry: CityBookIndexEntry) => void;
  toggleWishlistItem: (item: WishlistEntry) => void;
  choosePhoto: (entryId: string, photoIdx: number) => void;
  addPlace: (payload: CityBookAddPayload, id: string) => Promise<void>;
  flipTo: (pageIdx: number) => void;
  flipPrev: () => void;
  flipNext: () => void;
}

const BookContext = React.createContext<BookContextValue | null>(null);

function useBookContext(): BookContextValue {
  const ctx = React.useContext(BookContext);
  if (!ctx) throw new Error("Missing BookContext");
  return ctx;
}

function useBookSnapshot(): BookLiveSnapshot {
  const { store } = useBookContext();
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

type BookLeaf =
  | { kind: "cover"; key: string }
  | { kind: "endpaper"; key: string }
  | { kind: "contents"; key: string }
  | { kind: "place"; key: string; entry: CityBookIndexEntry; entryIndex: number }
  | { kind: "back-cover"; key: string };

/**
 * Clothbound City Book powered by react-pageflip (StPageFlip) for true drag & tap
 * physics page curls. Uses a fixed leaf list + Context store so liking, adding,
 * or loading photos NEVER causes a page jump or DOM `insertBefore` crash.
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

  const [store] = React.useState(() =>
    createBookStore({
      wishlist: [],
      pagesCache: {},
      photoIndexByEntry: {},
      loadingIds: new Set(),
      addingId: null,
      localAdded: new Set(),
      tocTab: "all",
      search: "",
    }),
  );

  const flipRef = React.useRef<FlipBookController | null>(null);
  const [isMobile, setIsMobile] = React.useState(false);
  const [fullscreen, setFullscreen] = React.useState(false);
  const [currentPage, setCurrentPage] = React.useState(0);

  const [indexData, setIndexData] = React.useState<CityBookIndexResponse | null>(null);
  const [indexLoading, setIndexLoading] = React.useState(true);
  const [indexError, setIndexError] = React.useState<string | null>(null);

  const entries = React.useMemo(() => indexData?.entries ?? [], [indexData]);
  const wishlistCount = React.useSyncExternalStore(
    store.subscribe,
    () => store.getSnapshot().wishlist.length,
    () => 0,
  );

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

  React.useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = window.setTimeout(() => {
      const saved = readWishlist(wKey);
      store.setSnapshot((s) => ({ ...s, wishlist: saved }));
    }, 0);
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
    };
  }, [wKey, store]);

  React.useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ mode: "index", city });
    if (state) params.set("state", state);
    if (lat !== null && Number.isFinite(lat)) params.set("lat", String(lat));
    if (lng !== null && Number.isFinite(lng)) params.set("lng", String(lng));

    const t = window.setTimeout(() => {
      void fetch(`/api/city-book?${params.toString()}`, { cache: "no-store" })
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
      const snap = store.getSnapshot();
      if (snap.pagesCache[entry.id] || snap.loadingIds.has(entry.id)) return;

      store.setSnapshot((s) => {
        const loadingIds = new Set(s.loadingIds);
        loadingIds.add(entry.id);
        return { ...s, loadingIds };
      });

      const params = new URLSearchParams({ mode: "page", city, name: entry.name });
      if (state) params.set("state", state);
      if (entry.wikiTitle) params.set("wikiTitle", entry.wikiTitle);
      if (entry.wikidataId) params.set("wikidataId", entry.wikidataId);
      if (entry.categoryLabel) params.set("categoryLabel", entry.categoryLabel);
      if (entry.address) params.set("address", entry.address);
      if (entry.openingHours) params.set("openingHours", entry.openingHours);
      if (entry.lat !== null) params.set("lat", String(entry.lat));
      if (entry.lng !== null) params.set("lng", String(entry.lng));

      try {
        const res = await fetch(`/api/city-book?${params.toString()}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as CityBookPageData;
        store.setSnapshot((s) => ({
          ...s,
          pagesCache: s.pagesCache[entry.id] ? s.pagesCache : { ...s.pagesCache, [entry.id]: data },
        }));
      } catch {
        /* keep missing fields hidden honestly */
      } finally {
        store.setSnapshot((s) => {
          const loadingIds = new Set(s.loadingIds);
          loadingIds.delete(entry.id);
          return { ...s, loadingIds };
        });
      }
    },
    [city, state, store],
  );

  // Strictly fixed leaf array — StPageFlip NEVER sees child insertions/removals while reading!
  const leaves: BookLeaf[] = React.useMemo(() => {
    const list: BookLeaf[] = [
      { kind: "cover", key: "front-cover" },
      { kind: "endpaper", key: "front-endpaper" },
      { kind: "contents", key: "contents" },
    ];
    entries.forEach((entry, idx) => {
      list.push({ kind: "place", key: `place-${entry.id}`, entry, entryIndex: idx });
    });
    list.push({ kind: "back-cover", key: "back-cover" });
    return list;
  }, [entries]);

  // Lazy-fetch visible place pages + adjacent pages only
  React.useEffect(() => {
    const toLoad: CityBookIndexEntry[] = [];
    for (const offset of [-1, 0, 1, 2]) {
      const leaf = leaves[currentPage + offset];
      if (leaf && leaf.kind === "place") {
        toLoad.push(leaf.entry);
      }
    }
    if (toLoad.length === 0) return;
    const t = window.setTimeout(() => {
      for (const entry of toLoad) void fetchEntryPage(entry);
    }, 50);
    return () => window.clearTimeout(t);
  }, [currentPage, leaves, fetchEntryPage]);

  const flipTo = React.useCallback(
    (targetIdx: number) => {
      const ctrl = flipRef.current?.pageFlip();
      if (!ctrl) return;
      const clamped = Math.max(0, Math.min(leaves.length - 1, targetIdx));
      ctrl.getRender?.().finishAnimation?.();
      ctrl.getRender?.().update?.();

      const pc = ctrl.getPageCollection?.();
      const targetSpread = pc?.getSpreadIndexByPage(clamped);
      const curSpread = pc?.getCurrentSpreadIndex();
      if (pc && targetSpread !== null && targetSpread !== undefined && curSpread !== undefined) {
        if (targetSpread === curSpread) return;
        if (reduce) {
          ctrl.turnToPage(clamped);
          setCurrentPage(ctrl.getCurrentPageIndex());
          return;
        }
        if (targetSpread > curSpread) {
          pc.setCurrentSpreadIndex(targetSpread - 1);
          if (!runLockedFlip(ctrl, 0)) {
            ctrl.turnToPage(clamped);
            setCurrentPage(ctrl.getCurrentPageIndex());
          }
        } else {
          pc.setCurrentSpreadIndex(targetSpread + 1);
          if (!runLockedFlip(ctrl, 1)) {
            ctrl.turnToPage(clamped);
            setCurrentPage(ctrl.getCurrentPageIndex());
          }
        }
        return;
      }

      if (reduce) {
        ctrl.turnToPage(clamped);
        setCurrentPage(ctrl.getCurrentPageIndex());
      } else {
        ctrl.flip(clamped, "bottom");
      }
    },
    [leaves.length, reduce],
  );

  const flipPrev = React.useCallback(() => {
    const ctrl = flipRef.current?.pageFlip();
    if (!ctrl) return;
    ctrl.getRender?.().finishAnimation?.();
    ctrl.getRender?.().update?.();

    const pc = ctrl.getPageCollection?.();
    if (pc && pc.getCurrentSpreadIndex() <= 0) return;
    const active = ctrl.getCurrentPageIndex();
    if (active <= 0) return;

    if (reduce) {
      ctrl.turnToPage(Math.max(0, active - (isMobile ? 1 : 2)));
      setCurrentPage(ctrl.getCurrentPageIndex());
      return;
    }
    if (!runLockedFlip(ctrl, 1)) {
      ctrl.turnToPrevPage();
      setCurrentPage(ctrl.getCurrentPageIndex());
    }
  }, [isMobile, reduce]);

  const flipNext = React.useCallback(() => {
    const ctrl = flipRef.current?.pageFlip();
    if (!ctrl) return;
    ctrl.getRender?.().finishAnimation?.();
    ctrl.getRender?.().update?.();

    const pc = ctrl.getPageCollection?.();
    if (pc && pc.getCurrentSpreadIndex() >= pc.getSpread().length - 1) return;
    const active = ctrl.getCurrentPageIndex();
    if (active >= leaves.length - 1) return;

    if (reduce) {
      const step = !isMobile && active === 0 ? 1 : isMobile ? 1 : 2;
      ctrl.turnToPage(Math.min(leaves.length - 1, active + step));
      setCurrentPage(ctrl.getCurrentPageIndex());
      return;
    }
    if (!runLockedFlip(ctrl, 0)) {
      ctrl.turnToNextPage();
      setCurrentPage(ctrl.getCurrentPageIndex());
    }
  }, [isMobile, leaves.length, reduce]);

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

  const toggleWishlist = React.useCallback(
    (entry: CityBookIndexEntry) => {
      const data = store.getSnapshot().pagesCache[entry.id];
      let addedNow = false;
      store.setSnapshot((s) => {
        const exists = s.wishlist.some((w) => w.id === entry.id);
        addedNow = !exists;
        const next = exists
          ? s.wishlist.filter((w) => w.id !== entry.id)
          : [
            ...s.wishlist,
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
        return { ...s, wishlist: next };
      });
      toast.success(
        addedNow ? `Added ${entry.name} to wishlist` : `Removed ${entry.name} from wishlist`,
      );
    },
    [store, wKey],
  );

  const toggleWishlistItem = React.useCallback(
    (item: WishlistEntry) => {
      store.setSnapshot((s) => {
        const next = s.wishlist.filter((w) => w.id !== item.id);
        writeWishlist(wKey, next);
        return { ...s, wishlist: next };
      });
      toast.success(`Removed ${item.name} from wishlist`);
    },
    [store, wKey],
  );

  const choosePhoto = React.useCallback(
    (entryId: string, photoIdx: number) => {
      store.setSnapshot((s) => ({
        ...s,
        photoIndexByEntry: { ...s.photoIndexByEntry, [entryId]: photoIdx },
      }));
    },
    [store],
  );

  const addPlace = React.useCallback(
    async (payload: CityBookAddPayload, id: string) => {
      store.setSnapshot((s) => ({ ...s, addingId: id }));
      try {
        await onAddPlace(payload);
        store.setSnapshot((s) => {
          const localAdded = new Set(s.localAdded);
          localAdded.add(payload.name.toLowerCase());
          return { ...s, localAdded, addingId: null };
        });
      } catch {
        store.setSnapshot((s) => ({ ...s, addingId: null }));
      }
    },
    [onAddPlace, store],
  );

  const contextValue = React.useMemo<BookContextValue>(
    () => ({
      store,
      city,
      addedNames,
      toggleWishlist,
      toggleWishlistItem,
      choosePhoto,
      addPlace,
      flipTo,
      flipPrev,
      flipNext,
    }),
    [store, city, addedNames, toggleWishlist, toggleWishlistItem, choosePhoto, addPlace, flipTo, flipPrev, flipNext],
  );

  const pageWidth = fullscreen ? (isMobile ? 322 : 470) : isMobile ? 296 : 400;
  const pageHeight = fullscreen ? (isMobile ? 584 : 640) : isMobile ? 528 : 560;
  const flipBookKey = `${city}-${entries.length}-${isMobile ? "m" : "d"}-${fullscreen ? "f" : "w"}-${reduce ? "r" : "a"}`;
  const contentsIndex = 2;
  const isClosedCover = currentPage === 0;
  const isBackCover = isMobile
    ? currentPage >= leaves.length - 1
    : currentPage >= leaves.length - 1 || (leaves.length % 2 === 1 && currentPage >= leaves.length - 2);
  const controlsReady = !indexLoading && !indexError && leaves.length > 0;

  return (
    <BookContext.Provider value={contextValue}>
      <div
        role="dialog"
        aria-modal="true"
        data-state="open"
        aria-label={`${city} City Book`}
        className={cn(
          "citybook-desk fixed inset-0 z-[80] flex flex-col overflow-hidden transition-all duration-300",
          fullscreen ? "p-0" : "p-2.5 sm:p-5",
        )}
      >
        <DeskBackdropArt />
        {/* Top toolbar — kept strictly above the book stacking context */}
        <header className="relative z-30 flex shrink-0 items-center justify-between gap-2 px-2 pb-2 pt-1 safe-top sm:px-4">
          <div className="flex min-w-0 items-center gap-1.5 text-foreground sm:gap-2">
            <BookOpen className="size-4 shrink-0 text-primary" aria-hidden />
            <span className="truncate font-mono text-[11px] font-semibold uppercase tracking-[0.14em] sm:tracking-[0.16em]">
              {city}
              <span className="hidden sm:inline"> · City Book</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              disabled={!controlsReady}
              onClick={() => {
                store.setSnapshot((s) => ({ ...s, tocTab: "all" }));
                flipTo(contentsIndex);
              }}
              className="desk-nav-btn h-8 px-2.5 sm:h-9 sm:px-3"
              aria-label="Open contents"
            >
              <List className="size-3.5" aria-hidden />
              <span className="hidden sm:inline">Contents</span>
            </button>

            <button
              type="button"
              disabled={!controlsReady}
              onClick={() => {
                store.setSnapshot((s) => ({ ...s, tocTab: "wishlist" }));
                flipTo(contentsIndex);
              }}
              className="desk-nav-btn h-8 px-2.5 sm:h-9 sm:px-3"
              aria-label={`Wishlist (${wishlistCount})`}
            >
              <Heart className={cn("size-3.5", wishlistCount > 0 && "fill-[#e11d48] text-[#e11d48]")} aria-hidden />
              <span className="hidden sm:inline">Wishlist</span>
              {wishlistCount > 0 ? <span className="tabular-nums">({wishlistCount})</span> : null}
            </button>

            <button
              type="button"
              onClick={() => setFullscreen((v) => !v)}
              aria-label={fullscreen ? "Exit full screen" : "Open full screen"}
              title={fullscreen ? "Window mode" : "Full screen"}
              className="desk-nav-btn inline-flex h-8 px-2.5 sm:h-9"
            >
              {fullscreen ? <Minimize2 className="size-3.5" aria-hidden /> : <Maximize2 className="size-3.5" aria-hidden />}
              <span className="hidden sm:inline">{fullscreen ? "Window" : "Full screen"}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close city book"
              className="desk-nav-btn h-8 px-2.5 sm:h-9"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </header>

        {/* Book resting on the themed canvas (isolated z-10 stacking context) */}
        <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-hidden px-1 py-2">
          {indexLoading ? (
            <div className="flex flex-col items-center gap-3 text-foreground">
              <Spinner className="size-6 text-primary" />
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">Binding {city} City Book…</p>
            </div>
          ) : indexError ? (
            <div className="max-w-sm rounded-2xl border border-line bg-card p-6 text-center text-card-foreground shadow-lg">
              <p className="text-sm">{indexError}</p>
              <Button type="button" variant="outline" size="sm" className="mt-4" onClick={onClose}>
                Close book
              </Button>
            </div>
          ) : (
            <div
              className="citybook-book relative flex items-center justify-center transition-transform duration-500 ease-out"
              style={
                !isMobile && !reduce
                  ? {
                    transform: isClosedCover
                      ? `translateX(-${pageWidth / 2}px)`
                      : isBackCover
                        ? `translateX(${pageWidth / 2}px)`
                        : "translateX(0)",
                  }
                  : undefined
              }
            >
              {!isClosedCover && !isBackCover ? <div aria-hidden className="citybook-board" /> : null}
              {isMobile && !isClosedCover && !isBackCover && currentPage > 1 ? (
                <div aria-hidden className="citybook-folded-back">
                  {currentPage > 4 ? <span className="citybook-folded-sheet" data-layer="3" /> : null}
                  {currentPage > 2 ? <span className="citybook-folded-sheet" data-layer="2" /> : null}
                  <span className="citybook-folded-sheet" data-layer="1" />
                </div>
              ) : null}
              {isMobile && !isClosedCover && !isBackCover ? (
                <div aria-hidden className="citybook-mobile-spine">
                  <span className="citybook-spine-rib" />
                  <span className="citybook-spine-rib" />
                  <span className="citybook-spine-rib" />
                </div>
              ) : null}
              {!isMobile && !isClosedCover && !isBackCover ? <div aria-hidden className="citybook-stack citybook-stack--left" /> : null}
              {!isClosedCover && !isBackCover ? <div aria-hidden className="citybook-stack citybook-stack--right" /> : null}
              {!isMobile && !isClosedCover && !isBackCover ? (
                <div aria-hidden className="citybook-gutter" />
              ) : null}

              <div key={flipBookKey} className="relative z-10">
                <HTMLFlipBook
                  ref={flipRef}
                  className="relative z-10 shadow-2xl"
                  style={{ margin: "0 auto" }}
                  startPage={Math.min(currentPage, Math.max(0, leaves.length - 1))}
                  size="fixed"
                  width={pageWidth}
                  height={pageHeight}
                  minWidth={280}
                  maxWidth={560}
                  minHeight={420}
                  maxHeight={760}
                  renderOnlyPageLengthChange={true}
                  drawShadow={!reduce}
                  flippingTime={reduce ? 1 : isMobile ? 1080 : 880}
                  usePortrait={isMobile}
                  startZIndex={0}
                  autoSize={false}
                  maxShadowOpacity={0.48}
                  showCover={true}
                  mobileScrollSupport={true}
                  clickEventForward={true}
                  useMouseEvents={true}
                  swipeDistance={35}
                  showPageCorners={false}
                  disableFlipByClick={false}
                  onFlip={(e: { data: number }) => {
                    setCurrentPage(e.data);
                    if (!reduce) playPaperSound();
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
                          side={side}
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
                        />
                      );
                    }

                    if (leaf.kind === "place") {
                      return (
                        <PlaceLeaf
                          key={leaf.key}
                          side={side}
                          pageNum={leafIdx + 1}
                          chapter={leaf.entryIndex + 1}
                          city={city}
                          entry={leaf.entry}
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
            </div>
          )}
        </div>

        {/* Bottom control rail + clear drag/tap page-turn instruction */}
        <footer className="relative z-30 flex shrink-0 flex-col items-center gap-1.5 px-4 pb-2 pt-1 safe-bottom">
          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              disabled={!controlsReady || currentPage <= 0}
              onClick={flipPrev}
              className="desk-nav-btn"
            >
              <ChevronLeft className="size-3.5" aria-hidden /> Prev
            </button>

            <span className="font-mono text-[11px] font-medium text-foreground tabular-nums">
              {indexLoading
                ? "Loading…"
                : currentPage === 0
                  ? "Front cover"
                  : isBackCover
                    ? "Back cover"
                    : `Page ${currentPage + 1} / ${leaves.length}`}
            </span>

            <button
              type="button"
              disabled={!controlsReady || isBackCover}
              onClick={flipNext}
              className="desk-nav-btn"
            >
              Next <ChevronRight className="size-3.5" aria-hidden />
            </button>
          </div>

          <p className="text-center font-mono text-[10px] tracking-wide text-muted-foreground">
            <span className="sm:hidden">
              Drag pages, tap <strong className="font-semibold text-primary">bottom-right corner</strong>, or use Prev / Next
            </span>
            <span className="hidden sm:inline">
              Drag pages to turn, click a <strong className="font-semibold text-primary">bottom corner</strong>, or use Prev / Next
            </span>
          </p>
        </footer>
      </div>
    </BookContext.Provider>
  );
}

/* ── Aesthetic painted line-art & contour curves on desk margins ─────────── */

function DeskBackdropArt() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      {/* App-theme matched ambient washes (primary green & soft secondary lavender) */}
      <div className="absolute -left-24 top-10 h-96 w-96 rounded-full bg-primary/14 blur-3xl" />
      <div className="absolute -right-20 bottom-6 h-96 w-96 rounded-full bg-secondary/22 blur-3xl" />
      <div className="absolute right-1/4 top-0 h-72 w-72 rounded-full bg-sun/10 blur-3xl" />

      {/* Left-margin fine-line topographic curves, compass rose & dotted route arc */}
      <svg
        viewBox="0 0 360 900"
        fill="none"
        className="absolute inset-y-0 left-0 hidden h-full w-[26vw] max-w-[340px] text-primary opacity-45 lg:block"
        preserveAspectRatio="xMinYMid slice"
      >
        <path
          d="M-30 90 C90 120, 140 240, 60 350 C-10 450, 160 540, 95 690 C55 785, 130 840, 210 910"
          stroke="currentColor"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        <path
          d="M-20 40 C125 85, 185 225, 105 345 C30 460, 210 535, 140 700 C95 805, 175 860, 260 920"
          stroke="currentColor"
          strokeOpacity="0.22"
          strokeWidth="1"
        />
        <path
          d="M20 190 Q170 290 110 470 T180 760"
          stroke="currentColor"
          strokeOpacity="0.32"
          strokeWidth="1.1"
          strokeDasharray="4 7"
        />
        <path
          d="M42 540 V420 C42 360, 118 360, 118 420 V540"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="1"
        />
        <g transform="translate(86, 170)" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1">
          <circle cx="0" cy="0" r="34" />
          <circle cx="0" cy="0" r="26" strokeDasharray="2 4" strokeOpacity="0.3" />
          <path d="M0 -42 L5 -8 L42 0 L5 8 L0 42 L-5 8 L-42 0 L-5 -8 Z" fill="currentColor" fillOpacity="0.16" />
          <circle cx="0" cy="0" r="3" fill="currentColor" fillOpacity="0.7" />
        </g>
        <circle cx="110" cy="470" r="3.5" fill="currentColor" fillOpacity="0.7" />
        <circle cx="110" cy="470" r="9" stroke="currentColor" strokeOpacity="0.32" />
        <circle cx="180" cy="760" r="3" fill="currentColor" fillOpacity="0.55" />
      </svg>

      {/* Right-margin painterly curves, botanical leaf lines & celestial arc */}
      <svg
        viewBox="0 0 360 900"
        fill="none"
        className="absolute inset-y-0 right-0 hidden h-full w-[26vw] max-w-[340px] text-primary opacity-45 lg:block"
        preserveAspectRatio="xMaxYMid slice"
      >
        <path
          d="M390 110 C260 155, 210 290, 295 405 C365 500, 195 585, 265 735 C305 820, 220 865, 130 920"
          stroke="currentColor"
          strokeOpacity="0.4"
          strokeWidth="1.2"
        />
        <path
          d="M380 55 C225 110, 165 270, 250 395 C325 510, 150 580, 220 745 C265 845, 175 885, 90 930"
          stroke="currentColor"
          strokeOpacity="0.22"
          strokeWidth="1"
        />
        <path
          d="M330 220 Q180 350 250 540 T195 810"
          stroke="currentColor"
          strokeOpacity="0.3"
          strokeWidth="1.1"
          strokeDasharray="4 7"
        />
        <g transform="translate(274, 215)" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1">
          <circle cx="0" cy="0" r="46" strokeDasharray="3 6" />
          <circle cx="0" cy="0" r="24" />
          <path d="M-64 0 H64 M0 -64 V64" strokeOpacity="0.2" />
          <circle cx="0" cy="0" r="3" fill="currentColor" fillOpacity="0.65" />
        </g>
        <path
          d="M275 640 C245 595, 245 545, 285 510 C315 550, 310 600, 275 640 Z"
          stroke="currentColor"
          strokeOpacity="0.42"
          strokeWidth="1.1"
        />
        <path
          d="M275 640 C272 595, 276 550, 285 510"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="0.9"
        />
        <circle cx="250" cy="540" r="3.5" fill="currentColor" fillOpacity="0.65" />
        <circle cx="250" cy="540" r="10" stroke="currentColor" strokeOpacity="0.28" />
      </svg>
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
      <div className="absolute inset-0 z-20 flex flex-col justify-between p-6 pl-10">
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
              <img src={coverPhoto.url} alt={city} draggable={false} className="h-full w-full select-none object-cover" />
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
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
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
  { side: "left" | "right" | "single"; city: string; state: string; placeCount: number }
>(function EndpaperLeaf({ side, city, state, placeCount }, ref) {
  return (
    <div ref={ref} className="citybook-endpaper">
      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-8 text-center">
        <div className="space-y-3 rounded border border-[#e6c680]/30 bg-black/15 px-6 py-7 backdrop-blur-[1px]">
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
      {side === "single" ? (
        <div aria-hidden className="citybook-corner citybook-corner--next" />
      ) : null}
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
  }
>(function ContentsLeaf({ side, pageNum, city, entries }, ref) {
  const { store, addedNames, flipTo, addPlace, toggleWishlistItem } = useBookContext();
  const snap = useBookSnapshot();
  const q = snap.search.trim().toLowerCase();

  const rows =
    snap.tocTab === "wishlist"
      ? snap.wishlist.filter((w) => !q || w.name.toLowerCase().includes(q))
      : entries.filter((e) => {
        if (!q) return true;
        return (
          e.name.toLowerCase().includes(q) ||
          (e.categoryLabel?.toLowerCase().includes(q) ?? false)
        );
      });

  return (
    <div ref={ref} data-side={side} className="citybook-page">
      <div className="absolute inset-0 z-10 flex flex-col overflow-hidden">
        <div className="flex shrink-0 flex-col gap-2.5 px-5 pb-2.5 pt-5">
          <div className="border-b border-[#2b241a]/15 pb-2">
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
              value={snap.search}
              onChange={(e) => store.setSnapshot((s) => ({ ...s, search: e.target.value }))}
              placeholder="Search places…"
              className="h-8 rounded-md border-[#2b241a]/25 bg-white/70 pl-8 text-xs text-[#1e1912] placeholder:text-[#6b5a42]/70"
            />
          </div>

          <div
            className="grid grid-cols-2 rounded-md border border-[#2b241a]/15 bg-[#e6dac1]/60 p-0.5 font-mono text-[10px]"
            {...stopFlipProps}
          >
            {(
              [
                { key: "all", label: `All (${entries.length})` },
                { key: "wishlist", label: `Wishlist (${snap.wishlist.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => store.setSnapshot((s) => ({ ...s, tocTab: t.key }))}
                className={cn(
                  "rounded py-1 font-semibold transition-colors",
                  snap.tocTab === t.key
                    ? "bg-[#f8f2e4] text-[#1e1912] shadow-sm"
                    : "text-[#6b5a42] hover:text-[#1e1912]",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="scrollbar-none min-h-0 flex-1 overflow-y-auto px-5 pb-10">
          {rows.length === 0 ? (
            <p className="py-10 text-center text-xs italic text-[#6b5a42]">
              {snap.tocTab === "wishlist"
                ? "Tap the heart on any page to save places to this trip’s wishlist."
                : "No places match that search."}
            </p>
          ) : snap.tocTab === "wishlist" ? (
            <ul className="divide-y divide-[#2b241a]/12">
              {(rows as WishlistEntry[]).map((item) => {
                const entryIdx = entries.findIndex((e) => e.id === item.id);
                const targetPage = entryIdx >= 0 ? 3 + entryIdx : -1;
                const added =
                  snap.localAdded.has(item.name.toLowerCase()) ||
                  Boolean(addedNames?.has(item.name.toLowerCase()));
                const navUrl = googleMapsUrl(item.name, city, item.lat, item.lng);
                return (
                  <li key={item.id} className="flex items-center gap-1.5 py-2">
                    <button
                      type="button"
                      {...stopFlipProps}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (targetPage >= 0) flipTo(targetPage);
                        else toast.info("Not listed in this edition — use Add or Navigate.");
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block truncate font-brand text-sm font-bold text-[#1e1912]">
                        {item.name}
                      </span>
                      {item.categoryLabel ? (
                        <span className="block truncate font-mono text-[9px] text-[#7a5a32]">
                          {item.categoryLabel}
                        </span>
                      ) : null}
                    </button>
                    <a
                      href={navUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      {...stopFlipProps}
                      aria-label={`Navigate to ${item.name}`}
                      className="inline-flex h-6 shrink-0 items-center justify-center rounded border border-[#2b241a]/25 bg-white/75 px-1.5 text-[#1d4a36] hover:bg-white"
                    >
                      <Navigation className="size-3" aria-hidden />
                    </a>
                    <button
                      type="button"
                      {...stopFlipProps}
                      disabled={added || snap.addingId === item.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        void addPlace(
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
                        );
                      }}
                      className="inline-flex h-6 shrink-0 items-center gap-1 rounded bg-[#1d4a36] px-2 font-mono text-[9.5px] font-semibold text-[#f4e6c6] disabled:opacity-60"
                    >
                      {added ? <Check className="size-3" /> : <Plus className="size-3" />}
                      {added ? "Added" : "Add"}
                    </button>
                    <button
                      type="button"
                      {...stopFlipProps}
                      aria-label={`Remove ${item.name} from wishlist`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleWishlistItem(item);
                      }}
                      className="p-1 text-[#b84a42] hover:opacity-75"
                    >
                      <Heart className="size-3.5 fill-current" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="divide-y divide-[#2b241a]/12">
              {(rows as CityBookIndexEntry[]).map((entry) => {
                const entryIdx = entries.findIndex((e) => e.id === entry.id);
                const targetPage = 3 + entryIdx;
                const isLiked = snap.wishlist.some((w) => w.id === entry.id);
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      {...stopFlipProps}
                      onClick={(e) => {
                        e.stopPropagation();
                        flipTo(targetPage);
                      }}
                      className="flex w-full items-baseline gap-2 py-2 text-left transition-colors hover:bg-[#8a5a2b]/8"
                    >
                      <span className="min-w-0 truncate font-brand text-[13.5px] font-bold text-[#1e1912]">
                        {entry.name}
                      </span>
                      {entry.zone === "nearby" && typeof entry.distanceKm === "number" ? (
                        <span className="shrink-0 font-mono text-[8.5px] uppercase tracking-wider text-[#7a5a32]">
                          {entry.distanceKm} km
                        </span>
                      ) : null}
                      <span aria-hidden className="mx-0.5 min-w-2 flex-1 border-b border-dotted border-[#2b241a]/25" />
                      {isLiked ? <Heart className="size-3 shrink-0 translate-y-0.5 fill-[#b84a42] text-[#b84a42]" aria-hidden /> : null}
                      <span className="shrink-0 font-mono text-[10px] text-[#6b5a42] tabular-nums">
                        {targetPage + 1}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div aria-hidden className="citybook-corner citybook-corner--next" />

        <span className="pointer-events-none absolute bottom-1.5 right-11 z-30 font-mono text-[10px] text-[#7a5a32] tabular-nums">
          {pageNum}
        </span>
      </div>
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
  }
>(function PlaceLeaf({ side, pageNum, chapter, city, entry }, ref) {
  const { addedNames, toggleWishlist, choosePhoto, addPlace } = useBookContext();
  const snap = useBookSnapshot();
  const [partIdx, setPartIdx] = React.useState(0);

  const data = snap.pagesCache[entry.id];
  const loading = snap.loadingIds.has(entry.id);
  const liked = snap.wishlist.some((w) => w.id === entry.id);
  const added =
    snap.localAdded.has(entry.name.toLowerCase()) ||
    Boolean(addedNames?.has(entry.name.toLowerCase()));
  const adding = snap.addingId === entry.id;

  const photos =
    data && Array.isArray(data.photos) && data.photos.length > 0
      ? data.photos
      : data?.photo
        ? [data.photo]
        : [];
  const photoIdx = snap.photoIndexByEntry[entry.id] ?? 0;
  const activePhoto = photos[photoIdx] ?? photos[0] ?? null;

  const [part1, part2] = splitExactText(data?.description, CONTINUATION_LIMIT);
  const shownText = partIdx === 1 && part2 ? part2 : part1;
  const mapHref = googleMapsUrl(entry.name, city, data?.lat ?? entry.lat, data?.lng ?? entry.lng, data?.mapUrl);

  return (
    <div ref={ref} data-side={side} className="citybook-page">
      {/* `absolute inset-0 flex flex-col` guarantees pinned Add to trip + Navigate NEVER get pushed off-page */}
      <div className="absolute inset-0 z-10 flex flex-col overflow-hidden">
        {/* Top bar: Plate label + Wishlist Heart ONLY (no bookmark, never overlapped by corner curl!) */}
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-4 sm:px-5">
          <span className="truncate font-mono text-[9.5px] font-semibold uppercase tracking-[0.18em] text-[#7a5a32]">
            Plate {String(chapter).padStart(2, "0")} · {city}
            {entry.zone === "nearby" && typeof entry.distanceKm === "number"
              ? ` · Nearby ${entry.distanceKm} km`
              : ""}
          </span>
          <div className="relative z-40 flex shrink-0 items-center" {...stopFlipProps}>
            <button
              type="button"
              aria-label={liked ? "Remove from wishlist" : "Add to wishlist"}
              aria-pressed={liked}
              onClick={(e) => {
                e.stopPropagation();
                toggleWishlist(entry);
              }}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[10.5px] font-semibold transition-colors",
                liked
                  ? "border-[#b84a42] bg-[#b84a42]/15 text-[#b84a42]"
                  : "border-[#2b241a]/25 bg-white/80 text-[#4d4131] hover:border-[#b84a42]/60 hover:bg-white",
              )}
            >
              <Heart className={cn("size-3.5", liked && "fill-current")} aria-hidden />
              <span>{liked ? "Liked" : "Like"}</span>
            </button>
          </div>
        </div>

        {/* Scrollable photo + editorial text body (no ugly scrollbar; soft crease padding on mobile) */}
        <div className="scrollbar-none min-h-0 flex-1 space-y-2.5 overflow-y-auto pl-5 pr-4 pb-5 sm:px-5">
          <div className="space-y-1.5">
            <div className="citybook-plate relative aspect-[16/9] w-full overflow-hidden rounded-[2px] p-1.5 sm:aspect-[16/10]">
              <div className="relative h-full w-full overflow-hidden bg-[#d8cbb0]">
                {activePhoto ? (
                  <img
                    src={activePhoto.url}
                    alt={entry.name}
                    draggable={false}
                    className="h-full w-full select-none object-cover"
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

            <div className="flex items-center justify-between gap-2">
              {photos.length > 1 ? (
                <div className="flex items-center gap-1" {...stopFlipProps}>
                  {photos.map((plate, pi) => (
                    <button
                      key={plate.url}
                      type="button"
                      aria-label={`Photo ${pi + 1} of ${photos.length}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        choosePhoto(entry.id, pi);
                      }}
                      className={cn(
                        "h-6 w-8 overflow-hidden rounded-[2px] border transition-all",
                        pi === photoIdx
                          ? "border-[#1d4a36] opacity-100"
                          : "border-[#2b241a]/25 opacity-60 hover:opacity-100",
                      )}
                    >
                      <img src={plate.url} alt="" draggable={false} className="h-full w-full select-none object-cover" />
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
                  {...stopFlipProps}
                  className="min-w-0 truncate font-mono text-[9px] text-[#6b5a42] underline decoration-[#6b5a42]/40"
                >
                  {activePhoto.author} · {activePhoto.license}
                </a>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5 pt-0.5">
            {(data?.categoryLabel ?? entry.categoryLabel) ? (
              <span className="inline-flex rounded bg-[#1d4a36]/10 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#1d4a36]">
                {data?.categoryLabel ?? entry.categoryLabel}
              </span>
            ) : null}
            <h2 className="font-brand text-xl font-bold leading-tight text-[#1e1912]">
              {entry.name}
            </h2>
            {shownText ? (
              <div className="space-y-1">
                <p className="text-[12.5px] leading-[1.52] text-[#352d22]">{shownText}</p>
                {part2 ? (
                  <button
                    type="button"
                    {...stopFlipProps}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPartIdx((v) => (v === 0 ? 1 : 0));
                    }}
                    className="font-mono text-[9.5px] font-semibold text-[#1d4a36] underline underline-offset-2"
                  >
                    {partIdx === 0 ? "Continue reading →" : "← Back to start"}
                  </button>
                ) : null}
              </div>
            ) : loading ? (
              <div className="space-y-1.5 pt-1">
                <div className="citybook-skeleton h-2.5 w-full rounded" />
                <div className="citybook-skeleton h-2.5 w-4/5 rounded" />
              </div>
            ) : null}

            {(data?.bestTime || data?.openingHours || entry.openingHours || data?.address || entry.address) ? (
              <div className="space-y-1 border-t border-[#2b241a]/12 pt-1.5 text-[11px] leading-snug text-[#4d4131]">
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

            {data?.wikiUrl ? (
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
        </div>

        {/* Always-visible pinned footer bar: clears corner curl hit area */}
        <div
          className={cn(
            "relative z-40 shrink-0 bg-[#f4ecd9] pb-7 pt-2 sm:pt-2.5",
            side === "left" ? "pl-11 pr-4 sm:pr-5" : "pl-5 pr-11",
          )}
          {...stopFlipProps}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-6 h-6 bg-gradient-to-t from-[#f4ecd9] via-[#f4ecd9]/90 to-transparent"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-4 top-0 h-px bg-[#2b241a]/12 sm:inset-x-5"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={added || adding}
              onClick={(e) => {
                e.stopPropagation();
                void addPlace(
                  {
                    name: entry.name.slice(0, 80),
                    category: entry.category ?? "sight",
                    address: data?.address ?? entry.address,
                    lat: data?.lat ?? entry.lat,
                    lng: data?.lng ?? entry.lng,
                    externalUrl: data?.wikiUrl ?? null,
                    notes: data?.description ? data.description.slice(0, 220) : null,
                  },
                  entry.id,
                );
              }}
              className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1d4a36] px-3 text-xs font-semibold text-[#f4e6c6] shadow-sm transition-opacity hover:opacity-90 disabled:opacity-70"
            >
              {adding ? <Spinner className="size-3.5" /> : added ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
              {added ? "Added to trip" : "Add to trip"}
            </button>

            <a
              href={mapHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${entry.name} in Google Maps`}
              title="Open in Google Maps"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-[#1d4a36]/40 bg-white/90 text-[#1d4a36] shadow-sm transition-colors hover:bg-white"
            >
              <Navigation className="size-4" aria-hidden />
            </a>
          </div>
        </div>

        {/* Decorative curled-corner cues (pointer-events-none so dragging OR clicking them goes straight to StPageFlip!) */}
        {side === "left" ? (
          <div aria-hidden className="citybook-corner citybook-corner--prev" />
        ) : (
          <div aria-hidden className="citybook-corner citybook-corner--next" />
        )}

        <span
          className={cn(
            "pointer-events-none absolute bottom-1.5 z-40 font-mono text-[10px] font-medium text-[#7a5a32] tabular-nums",
            side === "left" ? "left-11" : "right-11",
          )}
        >
          {pageNum}
        </span>
      </div>
    </div>
  );
});

const BackCoverPage = React.forwardRef<
  HTMLDivElement,
  { city: string; state: string; accentHex: string; onRestart: () => void }
>(function BackCoverPage({ city, state, accentHex, onRestart }, ref) {
  return (
    <div ref={ref} data-density="hard" className="citybook-cover" style={{ ["--cover-accent" as string]: accentHex }}>
      <div className="absolute inset-0 z-20 flex flex-col items-center justify-between p-8 text-center">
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
          onClick={(e) => {
            e.stopPropagation();
            onRestart();
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#e6c680]/45 bg-[#e6c680]/12 px-4 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f4e6c6] hover:bg-[#e6c680]/25"
        >
          Back to front cover
        </button>
      </div>
    </div>
  );
});
