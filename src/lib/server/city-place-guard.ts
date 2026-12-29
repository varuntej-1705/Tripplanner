import type { CityBookPhoto } from "@/lib/city-book-types";
import type { BBox, BoundaryMode, CityBoundary, FlaggedSavedPlace } from "@/lib/places-types";
import {
  CITY_FALLBACK_RADIUS_KM,
  PLACE_CACHE_VERSION,
  cityNamesEquivalent,
  classifyPlaceAgainstCity,
  dedupePlaces,
  haversineKm,
  isCityBookWorthy,
  isNonTouristBusiness,
  isUsableCityBBox,
  normalizeGeoText,
  statesEquivalent,
  type CityGeoScope,
  type CityMultiPolygon,
  type CityPolygon,
  type GeoRing,
  type PlaceZone,
} from "@/lib/place-accuracy";

export const GEOAPIFY_BASE = "https://api.geoapify.com";
export const WIKI_USER_AGENT = "QuorumTripPlanner/1.0 (https://tripplanner-one-wheat.vercel.app)";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CITY_SCOPE_TTL_MS = 1000 * 60 * 60 * 6; // 6h
const WIKI_CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6h
const CACHE_MAX = 250;

const cityScopeCache = new Map<string, CacheEntry<CityGeoScope>>();
const wikiMetaCache = new Map<string, CacheEntry<VerifiedWikiMeta | null>>();

function readCache<T>(map: Map<string, CacheEntry<T>>, key: string): T | undefined {
  const entry = map.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    map.delete(key);
    return undefined;
  }
  return entry.value;
}

function writeCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number) {
  if (map.size >= CACHE_MAX) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function clearPlaceGuardCaches() {
  cityScopeCache.clear();
  wikiMetaCache.clear();
}

export function getGeoapifyApiKey(): string | null {
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  if (!key || /your-geoapify/i.test(key)) return null;
  return key;
}

export function parseCityAndState(destinationName: string): { city: string; state: string } {
  const parts = destinationName
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p.toLowerCase() !== "india");
  if (parts.length >= 2) return { city: parts[0]!, state: parts[1]! };
  return { city: parts[0] ?? destinationName.trim(), state: "" };
}

export function normalizeBBox(raw: unknown): BBox | null {
  if (Array.isArray(raw) && raw.length === 4) {
    const nums = raw.map((v) => Number(v));
    if (nums.every((n) => Number.isFinite(n))) {
      const [lon1, lat1, lon2, lat2] = nums;
      const minLon = Math.min(lon1!, lon2!);
      const maxLon = Math.max(lon1!, lon2!);
      const minLat = Math.min(lat1!, lat2!);
      const maxLat = Math.max(lat1!, lat2!);
      if (minLon >= -180 && maxLon <= 180 && minLat >= -90 && maxLat <= 90) {
        return [minLon, minLat, maxLon, maxLat];
      }
    }
    return null;
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const lon1 = Number(obj.lon1);
    const lat1 = Number(obj.lat1);
    const lon2 = Number(obj.lon2);
    const lat2 = Number(obj.lat2);
    if ([lon1, lat1, lon2, lat2].every((n) => Number.isFinite(n))) {
      const minLon = Math.min(lon1, lon2);
      const maxLon = Math.max(lon1, lon2);
      const minLat = Math.min(lat1, lat2);
      const maxLat = Math.max(lat1, lat2);
      if (minLon >= -180 && maxLon <= 180 && minLat >= -90 && maxLat <= 90) {
        return [minLon, minLat, maxLon, maxLat];
      }
    }
  }
  return null;
}

function isValidRing(raw: unknown): raw is GeoRing {
  if (!Array.isArray(raw) || raw.length < 3) return false;
  return raw.every(
    (pt) =>
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === "number" &&
      typeof pt[1] === "number" &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1]),
  );
}

export function extractCityPolygons(geojson: unknown): CityMultiPolygon | null {
  if (!geojson || typeof geojson !== "object") return null;
  const obj = geojson as {
    type?: string;
    geometry?: { type?: string; coordinates?: unknown };
    coordinates?: unknown;
    features?: Array<{ geometry?: { type?: string; coordinates?: unknown } }>;
  };

  const geom =
    obj.type === "FeatureCollection"
      ? obj.features?.[0]?.geometry
      : obj.type === "Feature"
        ? obj.geometry
        : obj;

  if (!geom || !geom.type || !geom.coordinates) return null;

  if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
    const rings = geom.coordinates.filter(isValidRing) as CityPolygon;
    return rings.length > 0 ? [rings] : null;
  }

  if (geom.type === "MultiPolygon" && Array.isArray(geom.coordinates)) {
    const polys: CityMultiPolygon = [];
    for (const polyRaw of geom.coordinates) {
      if (!Array.isArray(polyRaw)) continue;
      const rings = polyRaw.filter(isValidRing) as CityPolygon;
      if (rings.length > 0) polys.push(rings);
    }
    return polys.length > 0 ? polys : null;
  }

  return null;
}

export function toPublicCityBoundary(scope: CityGeoScope): CityBoundary {
  return {
    name: scope.name,
    state: scope.state,
    lat: scope.lat,
    lng: scope.lng,
    placeId: scope.placeId,
    bbox: scope.bbox,
    boundaryMode: scope.boundaryMode,
    hasBoundary: scope.hasBoundary,
    fallbackRadiusKm: CITY_FALLBACK_RADIUS_KM,
  };
}

interface GeoapifyGeocodeResult {
  city?: string;
  town?: string;
  village?: string;
  county?: string;
  state_district?: string;
  state?: string;
  name?: string;
  formatted?: string;
  country_code?: string;
  result_type?: string;
  lat?: number;
  lon?: number;
  place_id?: string;
  bbox?: unknown;
}

async function fetchGeocodeResults(params: URLSearchParams): Promise<GeoapifyGeocodeResult[]> {
  const upstream = await fetch(`${GEOAPIFY_BASE}/v1/geocode/search?${params.toString()}`, {
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!upstream.ok) {
    const err = new Error(
      upstream.status === 429
        ? "Geoapify rate limit reached. Try again in a moment."
        : "Could not reach Geoapify geocoding.",
    ) as Error & { status?: number };
    err.status = upstream.status === 429 ? 429 : 502;
    throw err;
  }
  const data = (await upstream.json()) as { results?: GeoapifyGeocodeResult[] };
  return Array.isArray(data.results) ? data.results : [];
}

function pickBestCityCandidate(
  results: GeoapifyGeocodeResult[],
  cityQuery: string,
  stateQuery: string,
): GeoapifyGeocodeResult | null {
  const inIndia = results.filter((r) => !r.country_code || r.country_code.toLowerCase() === "in");
  if (inIndia.length === 0) return null;

  const scored = inIndia
    .map((r) => {
      let score = 0;
      const stateOk = stateQuery ? statesEquivalent(r.state, stateQuery) : true;
      const candidateName = r.city || r.town || r.village || r.name || r.county || "";
      const cityOk = cityNamesEquivalent(candidateName, cityQuery);

      if (stateQuery) {
        score += stateOk ? 200 : -150;
      }
      if (cityOk) score += 120;
      else if (normalizeGeoText(candidateName).includes(normalizeGeoText(cityQuery))) score += 45;

      if (r.result_type === "city") score += 40;
      else if (r.result_type === "county" || r.result_type === "district") score += 12;
      else if (r.result_type === "suburb" || r.result_type === "postcode" || r.result_type === "amenity") {
        score -= 30;
      }

      if (r.place_id) score += 20;
      if (r.bbox) score += 15;
      return { r, score, stateOk };
    })
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  if (!top) return null;
  // If user explicitly provided a state, reject results from a completely different state unless no match exists at all and score is still strong.
  if (stateQuery && !top.stateOk && top.score < 50) return null;
  return top.r;
}

async function fetchBoundaryPolygonsForPlaceId(
  placeId: string,
  apiKey: string,
): Promise<CityMultiPolygon | null> {
  try {
    const url = new URL(`${GEOAPIFY_BASE}/v2/place-details`);
    url.searchParams.set("id", placeId);
    url.searchParams.set("features", "details");
    url.searchParams.set("apiKey", apiKey);

    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as unknown;
    return extractCityPolygons(json);
  } catch {
    return null;
  }
}

/**
 * Resolves a city strictly by BOTH `state` and `city` together using Geoapify
 * geocoding + Place Details polygon boundary. When no boundary polygon or
 * trusted city bbox exists, sets `hasBoundary: false` so the 15 km radius rule applies.
 */
export async function resolveCityGeoScope(
  cityName: string,
  stateName: string,
  apiKey: string,
  hints?: { placeId?: string | null; bbox?: BBox | null; lat?: number | null; lng?: number | null },
): Promise<CityGeoScope | null> {
  const cleanCity = cityName.trim();
  const cleanState = stateName.trim();
  if (!cleanCity) return null;

  const cacheKey = `${PLACE_CACHE_VERSION}:scope:${normalizeGeoText(cleanState)}::${normalizeGeoText(cleanCity)}::${hints?.placeId ?? ""}`;
  const cached = readCache(cityScopeCache, cacheKey);
  if (cached) return cached;

  let lat = typeof hints?.lat === "number" && Number.isFinite(hints.lat) ? hints.lat : null;
  let lng = typeof hints?.lng === "number" && Number.isFinite(hints.lng) ? hints.lng : null;
  let placeId = hints?.placeId?.trim() || null;
  let bbox = hints?.bbox ?? null;
  let resolvedName = cleanCity;
  let resolvedState = cleanState;

  if (!placeId || lat === null || lng === null) {
    const text = cleanState ? `${cleanCity}, ${cleanState}, India` : `${cleanCity}, India`;
    const baseParams = {
      text,
      filter: "countrycode:in",
      format: "json",
      lang: "en",
      limit: "8",
      apiKey,
    };

    let best: GeoapifyGeocodeResult | null = null;
    try {
      const cityResults = await fetchGeocodeResults(new URLSearchParams({ ...baseParams, type: "city" }));
      best = pickBestCityCandidate(cityResults, cleanCity, cleanState);

      if (!best || (!best.place_id && !best.bbox)) {
        const broadResults = await fetchGeocodeResults(new URLSearchParams(baseParams));
        const broadBest = pickBestCityCandidate(broadResults, cleanCity, cleanState);
        if (broadBest) best = broadBest;
      }
    } catch (err) {
      if (lat === null || lng === null) throw err;
    }

    if (best && typeof best.lat === "number" && typeof best.lon === "number") {
      lat = best.lat;
      lng = best.lon;
      placeId = typeof best.place_id === "string" && best.place_id.trim() ? best.place_id.trim() : placeId;
      bbox = normalizeBBox(best.bbox) ?? bbox;
      resolvedName =
        best.city ||
        best.town ||
        best.village ||
        best.name ||
        cleanCity;
      resolvedState = best.state || cleanState;
    }
  }

  if (lat === null || lng === null) return null;

  const polygons = placeId ? await fetchBoundaryPolygonsForPlaceId(placeId, apiKey) : null;
  const trustedBBox = isUsableCityBBox(bbox) ? bbox : null;
  const hasBoundary = Boolean((polygons && polygons.length > 0) || trustedBBox);
  const boundaryMode: BoundaryMode =
    polygons && polygons.length > 0 ? "place" : trustedBBox ? "rect" : "circle";

  const scope: CityGeoScope = {
    name: resolvedName,
    state: resolvedState,
    lat,
    lng,
    placeId,
    bbox: trustedBBox ?? bbox,
    boundaryMode,
    polygons: polygons && polygons.length > 0 ? polygons : null,
    hasBoundary,
    fallbackRadiusKm: CITY_FALLBACK_RADIUS_KM,
  };

  writeCache(cityScopeCache, cacheKey, scope, CITY_SCOPE_TTL_MS);
  return scope;
}

export interface PlaceClassifiable {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  rawCategories?: string[];
  wikidataId?: string | null;
  wikiTitle?: string | null;
  score?: number;
}

/**
 * Shared server guard applied to Places, Top places, City Book, Scratch to Reveal,
 * Surprise Me, and map pins. Drops everything outside boundary + 50 km, separates
 * `inCity` vs `nearby` (with straight-line km), removes non-tourist businesses when
 * requested, and deduplicates cleanly.
 */
export function guardAndSplitPlaces<T extends PlaceClassifiable>(
  items: T[],
  scope: CityGeoScope,
  opts: {
    curatedTopPlaces?: boolean;
    cityBook?: boolean;
  } = {},
): {
  inCity: Array<T & { zone: "in_city"; distanceKm: number }>;
  nearby: Array<T & { zone: "nearby"; distanceKm: number }>;
  droppedOutside: number;
  droppedNonTourist: number;
} {
  let droppedOutside = 0;
  let droppedNonTourist = 0;

  const valid: Array<T & { zone: PlaceZone; distanceKm: number }> = [];

  for (const item of items) {
    if (item.lat === null || item.lng === null || !Number.isFinite(item.lat) || !Number.isFinite(item.lng)) {
      droppedOutside += 1;
      continue;
    }

    if (opts.cityBook) {
      if (!isCityBookWorthy(item.name, item.rawCategories ?? [], item.wikiTitle)) {
        droppedNonTourist += 1;
        continue;
      }
    } else if (opts.curatedTopPlaces) {
      if (isNonTouristBusiness(item.name, item.rawCategories ?? [], item.wikiTitle)) {
        droppedNonTourist += 1;
        continue;
      }
    }

    const cls = classifyPlaceAgainstCity(item.lat, item.lng, scope);
    if (cls.zone === "outside") {
      droppedOutside += 1;
      continue;
    }

    valid.push({
      ...item,
      zone: cls.zone,
      distanceKm: cls.distanceKm,
    });
  }

  const deduped = dedupePlaces(valid, scope.name);
  const inCity = deduped
    .filter((p): p is T & { zone: "in_city"; distanceKm: number } => p.zone === "in_city");
  const nearby = deduped
    .filter((p): p is T & { zone: "nearby"; distanceKm: number } => p.zone === "nearby")
    .sort((a, b) => a.distanceKm - b.distanceKm);

  return { inCity, nearby, droppedOutside, droppedNonTourist };
}

/** Flags wrong already-saved trip places without deleting them. */
export function flagSavedPlacesOutsideCity(
  places: Array<{ id: string; name: string; lat: number | null; lng: number | null }>,
  scope: CityGeoScope,
): FlaggedSavedPlace[] {
  const flagged: FlaggedSavedPlace[] = [];
  for (const p of places) {
    if (p.lat === null || p.lng === null || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    const cls = classifyPlaceAgainstCity(p.lat, p.lng, scope);
    if (cls.zone === "outside") {
      flagged.push({
        id: p.id,
        name: p.name,
        distanceKm: cls.distanceKm,
        reason: scope.hasBoundary
          ? `Outside ${scope.name} boundary (${cls.distanceKm} km away — over 50 km limit)`
          : `Over 50 km from ${scope.name} centre (${cls.distanceKm} km away)`,
      });
    }
  }
  return flagged;
}

/* ── Verified Wikidata / Wikipedia / Commons matching (ID + coordinates) ──── */

export interface VerifiedWikiMeta {
  title: string;
  wikidataId: string | null;
  wikiUrl: string;
  description: string | null;
  wikiDescShort: string | null;
  lat: number;
  lng: number;
  pageImage: string | null;
  commonsFileP18: string | null;
  images: string[];
}

const PHOTO_BLOCKLIST =
  /logo|locator|\bmap\b|flag|icon|coat[ _]of[ _]arms|emblem|seal|stamp|diagram|commons|wiki|edit|symbol|barnstar|medal|award|signature|graph|chart|plot|question|portal|arrow|sound|audio|video|disambig|banner|protest|collage|montage/i;

function normalizeFileTitle(raw: string): string {
  const cleaned = raw.replace(/^File:/i, "").replace(/_/g, " ").trim();
  return cleaned ? `File:${cleaned}` : "";
}

function fileKey(raw: string): string {
  return raw.replace(/^File:/i, "").replace(/_/g, " ").trim().toLowerCase();
}

function plainText(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function maxCoordToleranceKm(categoryHint?: string | null): number {
  const c = (categoryHint ?? "").toLowerCase();
  if (/(beach|national park|park|lake|river|forest|hill|mountain|valley|fort|sanctuary|reserve|backwater|island)/.test(c)) {
    return 12;
  }
  return 4;
}

async function fetchWikidataEntity(
  wikidataId: string,
): Promise<{ enwikiTitle: string | null; lat: number | null; lng: number | null; p18: string | null } | null> {
  if (!/^Q\d+$/i.test(wikidataId.trim())) return null;
  const id = wikidataId.trim().toUpperCase();
  try {
    const url = new URL("https://www.wikidata.org/w/api.php");
    url.searchParams.set("action", "wbgetentities");
    url.searchParams.set("ids", id);
    url.searchParams.set("props", "sitelinks|claims");
    url.searchParams.set("sitefilter", "enwiki");
    url.searchParams.set("format", "json");
    const res = await fetch(url.toString(), {
      headers: { "User-Agent": WIKI_USER_AGENT },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      entities?: Record<
        string,
        {
          sitelinks?: { enwiki?: { title?: string } };
          claims?: {
            P625?: Array<{ mainsnak?: { datavalue?: { value?: { latitude?: number; longitude?: number } } } }>;
            P18?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>;
          };
        }
      >;
    };
    const ent = data.entities?.[id];
    if (!ent) return null;
    const coord = ent.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
    const p18Raw = ent.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    return {
      enwikiTitle: ent.sitelinks?.enwiki?.title ?? null,
      lat: typeof coord?.latitude === "number" ? coord.latitude : null,
      lng: typeof coord?.longitude === "number" ? coord.longitude : null,
      p18: typeof p18Raw === "string" && p18Raw.trim() ? normalizeFileTitle(p18Raw) : null,
    };
  } catch {
    return null;
  }
}

async function fetchWikiArticleWithCoords(title: string): Promise<VerifiedWikiMeta | null> {
  const key = `${PLACE_CACHE_VERSION}:wiki:${title.toLowerCase()}`;
  const cached = readCache(wikiMetaCache, key);
  if (cached !== undefined) return cached;

  try {
    const api = new URL("https://en.wikipedia.org/w/api.php");
    api.searchParams.set("action", "query");
    api.searchParams.set("format", "json");
    api.searchParams.set("titles", title);
    api.searchParams.set("redirects", "1");
    api.searchParams.set("prop", "coordinates|pageprops|pageimages|images|description|extracts");
    api.searchParams.set("exintro", "1");
    api.searchParams.set("explaintext", "1");
    api.searchParams.set("piprop", "name");
    api.searchParams.set("ppprop", "wikibase_item|disambiguation");
    api.searchParams.set("imlimit", "25");
    api.searchParams.set("colimit", "1");

    const res = await fetch(api.toString(), {
      headers: { "User-Agent": WIKI_USER_AGENT },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) {
      writeCache(wikiMetaCache, key, null, 1000 * 60 * 10);
      return null;
    }

    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            missing?: unknown;
            title?: string;
            description?: string;
            extract?: string;
            pageimage?: string;
            pageprops?: { wikibase_item?: string; disambiguation?: string };
            coordinates?: Array<{ lat?: number; lon?: number }>;
            images?: Array<{ title?: string }>;
          }
        >;
      };
    };

    const page = Object.values(data.query?.pages ?? {})[0];
    if (!page || "missing" in page || !page.title) {
      writeCache(wikiMetaCache, key, null, 1000 * 60 * 15);
      return null;
    }
    if (page.pageprops?.disambiguation !== undefined) {
      writeCache(wikiMetaCache, key, null, WIKI_CACHE_TTL_MS);
      return null;
    }

    const coord = page.coordinates?.[0];
    if (typeof coord?.lat !== "number" || typeof coord?.lon !== "number") {
      writeCache(wikiMetaCache, key, null, WIKI_CACHE_TTL_MS);
      return null;
    }

    const files = (page.images ?? [])
      .map((i) => (typeof i.title === "string" ? normalizeFileTitle(i.title) : ""))
      .filter((t) => Boolean(t) && /\.(jpe?g|png|webp)$/i.test(t) && !PHOTO_BLOCKLIST.test(t));

    const meta: VerifiedWikiMeta = {
      title: page.title,
      wikidataId: page.pageprops?.wikibase_item ?? null,
      wikiUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`,
      description: typeof page.extract === "string" && page.extract.trim() ? page.extract.trim() : null,
      wikiDescShort: typeof page.description === "string" ? page.description.trim() : null,
      lat: coord.lat,
      lng: coord.lon,
      pageImage: typeof page.pageimage === "string" && !PHOTO_BLOCKLIST.test(page.pageimage) ? normalizeFileTitle(page.pageimage) : null,
      commonsFileP18: null,
      images: files,
    };
    writeCache(wikiMetaCache, key, meta, WIKI_CACHE_TTL_MS);
    return meta;
  } catch {
    return null;
  }
}

/**
 * Matches a place to a Wikipedia/Wikidata entry strictly by ID and coordinates —
 * never by name alone. Returns `null` if coordinates are missing or disagree.
 */
export async function matchVerifiedWikiMeta(opts: {
  name: string;
  lat: number | null;
  lng: number | null;
  wikidataId?: string | null;
  wikiTitle?: string | null;
  categoryHint?: string | null;
  scope?: CityGeoScope | null;
}): Promise<VerifiedWikiMeta | null> {
  const wikidataId = opts.wikidataId?.trim() || null;
  let wikiTitle = opts.wikiTitle?.trim() || null;
  let p18: string | null = null;
  let wdLat: number | null = null;
  let wdLng: number | null = null;

  if (wikidataId && /^Q\d+$/i.test(wikidataId)) {
    const ent = await fetchWikidataEntity(wikidataId);
    if (ent) {
      if (ent.enwikiTitle) wikiTitle = ent.enwikiTitle;
      wdLat = ent.lat;
      wdLng = ent.lng;
      p18 = ent.p18;
    }
  }

  // If no explicit Wikidata/Wikipedia ID, ONLY try Wikipedia Geosearch near provided coords (never name alone!).
  if (!wikiTitle && opts.lat !== null && opts.lng !== null && Number.isFinite(opts.lat) && Number.isFinite(opts.lng)) {
    const geoMatch = await findGeoMatchedWikiTitle(opts.name, opts.lat, opts.lng);
    if (geoMatch) wikiTitle = geoMatch;
  }

  if (!wikiTitle) return null;

  const meta = await fetchWikiArticleWithCoords(wikiTitle);
  if (!meta) return null;

  const resolvedLat = meta.lat;
  const resolvedLng = meta.lng;

  // Verify Wikidata ID agreement when both are present.
  if (wikidataId && meta.wikidataId && wikidataId.toUpperCase() !== meta.wikidataId.toUpperCase()) {
    return null;
  }

  // Verify Wikidata coordinate agreement with Wikipedia article coordinate when both exist.
  if (wdLat !== null && wdLng !== null && haversineKm(wdLat, wdLng, resolvedLat, resolvedLng) > 5) {
    return null;
  }

  // Verify coordinate proximity against Geoapify/caller coordinates.
  if (opts.lat !== null && opts.lng !== null && Number.isFinite(opts.lat) && Number.isFinite(opts.lng)) {
    const maxKm = maxCoordToleranceKm(opts.categoryHint ?? meta.wikiDescShort);
    if (haversineKm(opts.lat, opts.lng, resolvedLat, resolvedLng) > maxKm) {
      return null;
    }
  }

  // Verify article itself sits inside the selected city boundary or within 50 km.
  if (opts.scope) {
    const cls = classifyPlaceAgainstCity(resolvedLat, resolvedLng, opts.scope);
    if (cls.zone === "outside") return null;
  }

  return {
    ...meta,
    wikidataId: meta.wikidataId ?? wikidataId,
    commonsFileP18: p18,
  };
}

/** Finds a Wikipedia article strictly near `(lat, lng)` whose title clearly corresponds to `name`. */
async function findGeoMatchedWikiTitle(name: string, lat: number, lng: number): Promise<string | null> {
  const normTarget = normalizeGeoText(name);
  if (!normTarget || normTarget.length < 3) return null;

  try {
    const api = new URL("https://en.wikipedia.org/w/api.php");
    api.searchParams.set("action", "query");
    api.searchParams.set("format", "json");
    api.searchParams.set("list", "geosearch");
    api.searchParams.set("gscoord", `${lat}|${lng}`);
    api.searchParams.set("gsradius", "2500");
    api.searchParams.set("gslimit", "15");

    const res = await fetch(api.toString(), {
      headers: { "User-Agent": WIKI_USER_AGENT },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: { geosearch?: Array<{ title?: string; dist?: number }> };
    };
    const hits = data.query?.geosearch ?? [];
    const targetTokens = new Set(normTarget.split(" ").filter((t) => t.length >= 3));
    if (targetTokens.size === 0) return null;

    let best: { title: string; score: number } | null = null;
    for (const h of hits) {
      if (!h.title) continue;
      const normHit = normalizeGeoText(h.title);
      if (normHit === normTarget) {
        return h.title;
      }
      const hitTokens = normHit.split(" ").filter((t) => t.length >= 3);
      let overlap = 0;
      for (const t of hitTokens) {
        if (targetTokens.has(t)) overlap += 1;
      }
      const ratio = overlap / Math.max(targetTokens.size, 1);
      // Require strong token overlap (no loose single-word false positives).
      if (overlap >= 1 && (ratio >= 0.6 || (overlap >= 2 && (h.dist ?? 9999) < 800))) {
        const score = ratio * 100 - (h.dist ?? 1000) / 100;
        if (!best || score > best.score) best = { title: h.title, score };
      }
    }
    return best?.title ?? null;
  } catch {
    return null;
  }
}

export async function fetchExactCommonsPhotos(
  fileTitles: string[],
  width: number,
  limit = 4,
): Promise<CityBookPhoto[]> {
  const unique = Array.from(new Set(fileTitles.map(normalizeFileTitle).filter((t) => Boolean(t) && !PHOTO_BLOCKLIST.test(t))));
  if (unique.length === 0) return [];

  const photos: CityBookPhoto[] = [];
  const seenUrls = new Set<string>();
  const preferredOrder = new Map(unique.map((t, idx) => [fileKey(t), idx]));
  const collected: Array<{ key: string; photo: CityBookPhoto }> = [];

  for (let i = 0; i < Math.min(unique.length, 16); i += 8) {
    const batch = unique.slice(i, i + 8);
    try {
      const api = new URL("https://commons.wikimedia.org/w/api.php");
      api.searchParams.set("action", "query");
      api.searchParams.set("format", "json");
      api.searchParams.set("titles", batch.join("|"));
      api.searchParams.set("prop", "imageinfo");
      api.searchParams.set("iiprop", "url|size|mime|extmetadata");
      api.searchParams.set("iiurlwidth", String(width));
      api.searchParams.set("redirects", "1");

      const res = await fetch(api.toString(), {
        headers: { "User-Agent": WIKI_USER_AGENT },
        signal: AbortSignal.timeout(8_000),
        cache: "no-store",
      });
      if (!res.ok) continue;

      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                thumburl?: string;
                url?: string;
                width?: number;
                height?: number;
                mime?: string;
                descriptionurl?: string;
                extmetadata?: {
                  Artist?: { value?: string };
                  LicenseShortName?: { value?: string };
                };
              }>;
            }
          >;
        };
      };

      for (const page of Object.values(data.query?.pages ?? {})) {
        const info = page.imageinfo?.[0];
        const url = info?.thumburl ?? info?.url;
        if (!info || !url) continue;
        if (!info.mime || !/^image\/(jpeg|png|webp)$/i.test(info.mime)) continue;
        if ((info.width ?? 0) < 480 || (info.height ?? 0) < 300) continue;
        const ratio = (info.width ?? 0) / Math.max(1, info.height ?? 1);
        if (ratio < 0.62 || ratio > 2.25) continue;
        if (page.title && PHOTO_BLOCKLIST.test(page.title)) continue;

        collected.push({
          key: fileKey(page.title ?? ""),
          photo: {
            url,
            author: plainText(info.extmetadata?.Artist?.value).slice(0, 70) || "Wikimedia Commons contributor",
            license: plainText(info.extmetadata?.LicenseShortName?.value).slice(0, 40) || "Creative Commons",
            sourceUrl: info.descriptionurl ?? "https://commons.wikimedia.org",
          },
        });
      }
    } catch {
      continue;
    }
  }

  collected.sort((a, b) => (preferredOrder.get(a.key) ?? 999) - (preferredOrder.get(b.key) ?? 999));
  for (const item of collected) {
    if (seenUrls.has(item.photo.url)) continue;
    seenUrls.add(item.photo.url);
    photos.push(item.photo);
    if (photos.length >= limit) break;
  }
  return photos;
}
