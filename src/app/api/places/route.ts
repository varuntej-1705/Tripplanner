import { NextResponse } from "next/server";
import { z } from "zod";
import type { Category } from "@/lib/data/types";
import {
  ATTRIBUTION_GEOAPIFY,
  ATTRIBUTION_OSM,
  PLACE_CATEGORY_OPTIONS,
  type BBox,
  type BoundaryMode,
  type CityBoundary,
  type DiscoveredPlace,
  type PlaceCategoryFilter,
} from "@/lib/places-types";

export const dynamic = "force-dynamic";

const GEOAPIFY_BASE = "https://api.geoapify.com";
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_OFFSET = 2000;
const CITY_CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12h
const PLACES_CACHE_TTL_MS = 1000 * 60 * 5; // 5m
const CACHE_MAX = 300;

const CATEGORY_KEYS = PLACE_CATEGORY_OPTIONS.map((o) => o.value) as [
  PlaceCategoryFilter,
  ...PlaceCategoryFilter[],
];
const CATEGORY_MAP = new Map<PlaceCategoryFilter, string>(
  PLACE_CATEGORY_OPTIONS.map((o) => [o.value, o.geoapifyCategories]),
);

const querySchema = z.object({
  mode: z.enum(["resolve", "cities", "places"]).default("places"),
  state: z.string().trim().max(100).optional(),
  city: z.string().trim().max(120).optional(),
  q: z.string().trim().max(80).optional(),
  placeId: z.string().trim().max(160).optional(),
  bbox: z.string().trim().max(120).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  category: z.enum(CATEGORY_KEYS).default("all"),
  boundaryMode: z.enum(["place", "rect", "circle"]).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  offset: z.coerce.number().int().min(0).max(MAX_OFFSET).default(0),
});

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cityCache = new Map<string, CacheEntry<CityBoundary>>();
const citiesCache = new Map<string, CacheEntry<CityBoundary[]>>();
const placesCache = new Map<string, CacheEntry<{ places: DiscoveredPlace[]; rawCount: number; boundary: CityBoundary }>>();

function readCache<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    map.delete(key);
    return null;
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

const ATTRIBUTION = {
  geoapify: ATTRIBUTION_GEOAPIFY.label,
  osm: ATTRIBUTION_OSM.label,
};

function getApiKey(): string | null {
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  if (!key || /your-geoapify/i.test(key)) return null;
  return key;
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function statesMatch(candidate: string | undefined, expected: string): boolean {
  if (!candidate) return false;
  const a = normalizeText(candidate);
  const b = normalizeText(expected);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

/** Normalize Geoapify bbox which can be `{ lon1, lat1, lon2, lat2 }` or `[minLon, minLat, maxLon, maxLat]`. */
function normalizeBBox(raw: unknown): BBox | null {
  if (Array.isArray(raw) && raw.length === 4) {
    const nums = raw.map((v) => Number(v));
    if (nums.every((n) => Number.isFinite(n))) {
      const [lon1, lat1, lon2, lat2] = nums;
      const minLon = Math.min(lon1, lon2);
      const maxLon = Math.max(lon1, lon2);
      const minLat = Math.min(lat1, lat2);
      const maxLat = Math.max(lat1, lat2);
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

function parseBBoxParam(raw: string | undefined): BBox | null {
  if (!raw) return null;
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return normalizeBBox(parts);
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

function toCityBoundary(row: GeoapifyGeocodeResult, fallbackState: string, fallbackCity?: string): CityBoundary | null {
  if (typeof row.lat !== "number" || typeof row.lon !== "number") return null;
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) return null;
  const bbox = normalizeBBox(row.bbox);
  const placeId = typeof row.place_id === "string" && row.place_id.trim() ? row.place_id.trim() : null;
  const boundaryMode: BoundaryMode = placeId ? "place" : bbox ? "rect" : "circle";
  const name =
    row.city ||
    row.town ||
    row.village ||
    row.name ||
    row.county ||
    row.state_district ||
    fallbackCity ||
    row.formatted?.split(",")[0]?.trim() ||
    "Selected city";
  return {
    name,
    state: row.state || fallbackState,
    lat: row.lat,
    lng: row.lon,
    placeId,
    bbox,
    boundaryMode,
  };
}

async function fetchGeocode(
  endpoint: "search" | "autocomplete",
  params: URLSearchParams,
): Promise<GeoapifyGeocodeResult[]> {
  const upstream = await fetch(`${GEOAPIFY_BASE}/v1/geocode/${endpoint}?${params.toString()}`, {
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

function pickBestCityMatch(
  results: GeoapifyGeocodeResult[],
  cityQuery: string,
  stateQuery: string,
): GeoapifyGeocodeResult | null {
  const inIndia = results.filter((r) => !r.country_code || r.country_code.toLowerCase() === "in");
  if (!inIndia.length) return null;

  const cityNorm = normalizeText(cityQuery);
  const scored = inIndia.map((r) => {
    let score = 0;
    if (statesMatch(r.state, stateQuery)) score += 100;
    if (r.result_type === "city") score += 30;
    else if (r.result_type === "county" || r.result_type === "district") score += 18;
    else if (r.result_type === "suburb" || r.result_type === "postcode") score += 5;
    if (r.place_id) score += 15;
    if (r.bbox) score += 10;
    const candidateName = normalizeText(r.city || r.town || r.village || r.name || "");
    if (candidateName && cityNorm && candidateName === cityNorm) score += 40;
    else if (candidateName && cityNorm && (candidateName.includes(cityNorm) || cityNorm.includes(candidateName))) {
      score += 20;
    }
    return { r, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.r ?? null;
}

async function resolveCityBoundary(
  cityName: string,
  stateName: string,
  apiKey: string,
): Promise<CityBoundary | null> {
  const key = `${normalizeText(stateName)}::${normalizeText(cityName)}`;
  const cached = readCache(cityCache, key);
  if (cached) return cached;

  const text = `${cityName}, ${stateName}, India`;
  const baseParams = {
    text,
    filter: "countrycode:in",
    format: "json",
    lang: "en",
    limit: "6",
    apiKey,
  };

  // Prefer administrative city boundary first.
  const cityParams = new URLSearchParams({ ...baseParams, type: "city" });
  let results = await fetchGeocode("search", cityParams);
  let best = pickBestCityMatch(results, cityName, stateName);

  // Small towns / hill stations / islands sometimes aren't classified strictly as `type=city`.
  if (!best || (!best.place_id && !best.bbox)) {
    const broadParams = new URLSearchParams(baseParams);
    const broadResults = await fetchGeocode("search", broadParams);
    if (broadResults.length) {
      results = broadResults;
      best = pickBestCityMatch(results, cityName, stateName) ?? best;
    }
  }

  if (!best) return null;
  const boundary = toCityBoundary(best, stateName, cityName);
  if (!boundary) return null;
  writeCache(cityCache, key, boundary, CITY_CACHE_TTL_MS);
  return boundary;
}

async function searchCitiesInState(
  query: string,
  stateName: string,
  apiKey: string,
): Promise<CityBoundary[]> {
  const key = `${normalizeText(stateName)}::${normalizeText(query)}`;
  const cached = readCache(citiesCache, key);
  if (cached) return cached;

  const params = new URLSearchParams({
    text: `${query}, ${stateName}, India`,
    filter: "countrycode:in",
    type: "city",
    format: "json",
    lang: "en",
    limit: "10",
    apiKey,
  });

  const results = await fetchGeocode("autocomplete", params);
  const matchingState = results.filter((r) => statesMatch(r.state, stateName));
  const pool = matchingState.length > 0 ? matchingState : results;

  const seen = new Set<string>();
  const out: CityBoundary[] = [];
  for (const row of pool) {
    if (row.country_code && row.country_code.toLowerCase() !== "in") continue;
    const city = toCityBoundary(row, stateName);
    if (!city) continue;
    const dedupe = `${normalizeText(city.name)}::${normalizeText(city.state)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    out.push(city);
  }

  writeCache(citiesCache, key, out, CITY_CACHE_TTL_MS);
  return out;
}

function mapCategory(rawCategories: string[]): Category {
  const joined = rawCategories.join(" ").toLowerCase();
  if (joined.includes("catering") || joined.includes("restaurant") || joined.includes("cafe")) return "food";
  if (joined.includes("accommodation") || joined.includes("hotel") || joined.includes("hostel")) return "stay";
  if (joined.includes("natural") || joined.includes("national_park") || joined.includes("leisure.park") || joined.includes("beach")) {
    return "nature";
  }
  if (joined.includes("nightclub") || joined.includes("pub") || joined.includes("bar")) return "nightlife";
  if (joined.includes("tourism") || joined.includes("heritage") || joined.includes("religion") || joined.includes("place_of_worship")) {
    return "sight";
  }
  if (joined.includes("entertainment") || joined.includes("commercial.shopping_mall") || joined.includes("commercial.marketplace")) {
    return "activity";
  }
  return "other";
}

function inferIndoor(rawCategories: string[]): boolean {
  const joined = rawCategories.join(" ").toLowerCase();
  if (
    joined.includes("natural") ||
    joined.includes("national_park") ||
    joined.includes("leisure.park") ||
    joined.includes("beach") ||
    joined.includes("viewpoint") ||
    joined.includes("fort") ||
    joined.includes("ruines") ||
    joined.includes("zoo")
  ) {
    return false;
  }
  return (
    joined.includes("museum") ||
    joined.includes("gallery") ||
    joined.includes("cinema") ||
    joined.includes("theatre") ||
    joined.includes("shopping_mall") ||
    joined.includes("catering") ||
    joined.includes("accommodation")
  );
}

function humanizeCategory(rawCategories: string[]): string | null {
  const mostSpecific = [...rawCategories].sort((a, b) => b.length - a.length)[0];
  if (!mostSpecific) return null;
  const tail = mostSpecific.split(".").pop();
  if (!tail) return null;
  const label = tail.replace(/_/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function safeUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const u = new URL(value.trim());
    if (u.protocol === "http:" || u.protocol === "https:") return u.toString().slice(0, 500);
    return null;
  } catch {
    return null;
  }
}

interface GeoapifyPlaceFeature {
  geometry?: { type?: string; coordinates?: unknown };
  properties?: Record<string, unknown>;
}

function normalizePlace(feature: GeoapifyPlaceFeature): DiscoveredPlace | null {
  const props = feature.properties;
  if (!props) return null;

  let lat = typeof props.lat === "number" ? props.lat : Number.NaN;
  let lng = typeof props.lon === "number" ? props.lon : Number.NaN;

  if ((!Number.isFinite(lat) || !Number.isFinite(lng)) && Array.isArray(feature.geometry?.coordinates)) {
    const coords = feature.geometry.coordinates;
    if (coords.length >= 2) {
      lng = Number(coords[0]);
      lat = Number(coords[1]);
    }
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const rawName = typeof props.name === "string" ? props.name.trim() : "";
  const addressLine1 = typeof props.address_line1 === "string" ? props.address_line1.trim() : "";
  const name = rawName || addressLine1;
  if (!name) return null;

  const rawCategories = Array.isArray(props.categories)
    ? props.categories.filter((c): c is string => typeof c === "string")
    : [];

  const formatted = typeof props.formatted === "string" ? props.formatted.trim() : "";
  const addressLine2 = typeof props.address_line2 === "string" ? props.address_line2.trim() : "";
  const address = (addressLine2 || formatted || null)?.slice(0, 160) ?? null;

  const id =
    typeof props.place_id === "string" && props.place_id.trim()
      ? props.place_id.trim()
      : `${lat.toFixed(5)},${lng.toFixed(5)}:${name.slice(0, 30)}`;

  return {
    id,
    name: name.slice(0, 120),
    category: mapCategory(rawCategories),
    rawCategories,
    address,
    subtitle: humanizeCategory(rawCategories),
    lat,
    lng,
    indoor: inferIndoor(rawCategories),
    website: safeUrl(props.website),
  };
}

async function fetchPlacesWithFilter(
  params: {
    categories: string;
    filter: string;
    limit: number;
    offset: number;
    name?: string;
  },
  apiKey: string,
): Promise<{ ok: true; features: GeoapifyPlaceFeature[] } | { ok: false; status: number; message: string }> {
  const qs = new URLSearchParams({
    categories: params.categories,
    filter: params.filter,
    limit: String(params.limit),
    offset: String(params.offset),
    lang: "en",
    apiKey,
  });
  if (params.name) qs.set("name", params.name);

  const upstream = await fetch(`${GEOAPIFY_BASE}/v2/places?${qs.toString()}`, {
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });

  if (!upstream.ok) {
    let detail = "";
    try {
      const body = (await upstream.json()) as { message?: string };
      if (typeof body.message === "string") detail = body.message;
    } catch {
      /* ignore parse error */
    }
    return {
      ok: false,
      status: upstream.status,
      message: detail || "Geoapify Places request failed.",
    };
  }

  const data = (await upstream.json()) as { features?: GeoapifyPlaceFeature[] };
  return {
    ok: true,
    features: Array.isArray(data.features) ? data.features : [],
  };
}

export async function GET(request: Request) {
  const apiKey = getApiKey();
  if (!apiKey) {
    return NextResponse.json(
      {
        error: "not_configured",
        message: "Places search isn’t configured. Add GEOAPIFY_API_KEY to .env.local and restart the dev server.",
      },
      { status: 503 },
    );
  }

  const url = new URL(request.url);
  const rawParams: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    rawParams[key] = value;
  });

  const parsed = querySchema.safeParse(rawParams);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_request",
        message: parsed.error.issues[0]?.message ?? "Invalid places query.",
      },
      { status: 400 },
    );
  }

  const input = parsed.data;

  try {
    if (input.mode === "resolve") {
      if (!input.city || !input.state) {
        return NextResponse.json(
          { error: "invalid_request", message: "Provide both city and state." },
          { status: 400 },
        );
      }
      const city = await resolveCityBoundary(input.city, input.state, apiKey);
      if (!city) {
        return NextResponse.json(
          { error: "not_found", message: `Couldn’t find ${input.city} in ${input.state}, India.` },
          { status: 404 },
        );
      }
      return NextResponse.json(
        { city, attribution: ATTRIBUTION },
        { headers: { "Cache-Control": "private, max-age=3600" } },
      );
    }

    if (input.mode === "cities") {
      if (!input.state || !input.q || input.q.length < 2) {
        return NextResponse.json(
          { error: "invalid_request", message: "Provide state and at least 2 characters for the city name." },
          { status: 400 },
        );
      }
      const cities = await searchCitiesInState(input.q, input.state, apiKey);
      return NextResponse.json(
        { cities, attribution: ATTRIBUTION },
        { headers: { "Cache-Control": "private, max-age=1800" } },
      );
    }

    // mode === "places": fetch ONE page strictly within the selected city boundary.
    const explicitBBox = parseBBoxParam(input.bbox);
    let boundary: CityBoundary | null = null;

    if (input.placeId || explicitBBox) {
      boundary = {
        name: input.city || "Selected city",
        state: input.state || "",
        lat: input.lat ?? (explicitBBox ? (explicitBBox[1] + explicitBBox[3]) / 2 : 20.5937),
        lng: input.lng ?? (explicitBBox ? (explicitBBox[0] + explicitBBox[2]) / 2 : 78.9629),
        placeId: input.placeId || null,
        bbox: explicitBBox,
        boundaryMode: input.boundaryMode ?? (input.placeId ? "place" : "rect"),
      };
    } else if (input.city && input.state) {
      boundary = await resolveCityBoundary(input.city, input.state, apiKey);
    } else if (input.lat !== undefined && input.lng !== undefined) {
      boundary = {
        name: input.city || "Selected area",
        state: input.state || "",
        lat: input.lat,
        lng: input.lng,
        placeId: null,
        bbox: null,
        boundaryMode: "circle",
      };
    }

    if (!boundary) {
      return NextResponse.json(
        { error: "city_required", message: "Pick a city and state first to search places within its boundary." },
        { status: 400 },
      );
    }

    const categories = CATEGORY_MAP.get(input.category) ?? PLACE_CATEGORY_OPTIONS[0].geoapifyCategories;
    const placeNameFilter = input.q && input.q.length > 0 ? input.q : undefined;
    const cacheKey = [
      input.boundaryMode ?? "auto",
      boundary.placeId ?? "",
      boundary.bbox ? boundary.bbox.map((n) => n.toFixed(4)).join(",") : "",
      boundary.lat.toFixed(3),
      boundary.lng.toFixed(3),
      input.category,
      placeNameFilter?.toLowerCase() ?? "",
      input.limit,
      input.offset,
    ].join("|");

    const cached = readCache(placesCache, cacheKey);
    if (cached) {
      const hasMore = cached.rawCount === input.limit && input.offset + input.limit <= MAX_OFFSET;
      return NextResponse.json(
        {
          places: cached.places,
          page: {
            limit: input.limit,
            offset: input.offset,
            count: cached.rawCount,
            hasMore,
            nextOffset: hasMore ? input.offset + input.limit : null,
          },
          boundary: cached.boundary,
          attribution: ATTRIBUTION,
        },
        { headers: { "Cache-Control": "private, max-age=300" } },
      );
    }

    let usedBoundary: CityBoundary = boundary;
    let features: GeoapifyPlaceFeature[] | null = null;
    let lastFailure: { status: number; message: string } | null = null;

    // 1. Prefer the exact Geoapify city boundary polygon (`filter=place:<placeId>`).
    if (boundary.placeId && (!input.boundaryMode || input.boundaryMode === "place")) {
      const res = await fetchPlacesWithFilter(
        { categories, filter: `place:${boundary.placeId}`, limit: input.limit, offset: input.offset, name: placeNameFilter },
        apiKey,
      );
      if (res.ok) {
        features = res.features;
        usedBoundary = { ...boundary, boundaryMode: "place" };
      } else {
        lastFailure = res;
        // Stop immediately on auth or rate-limit errors.
        if (res.status === 401 || res.status === 403 || res.status === 429) {
          return NextResponse.json(
            {
              error: res.status === 429 ? "rate_limited" : "upstream_auth",
              message:
                res.status === 429
                  ? "Geoapify rate limit reached. Try again in a moment."
                  : "Geoapify rejected the API key. Check GEOAPIFY_API_KEY in .env.local.",
            },
            { status: res.status === 429 ? 429 : 502 },
          );
        }
      }
    }

    // 2. Use city bounding box if explicitly pinned to rect or place_id boundary wasn't supported / returned empty on page 1.
    const shouldTryRect =
      boundary.bbox &&
      (input.boundaryMode === "rect" ||
        features === null ||
        (features.length === 0 && input.offset === 0 && !placeNameFilter && input.category === "all"));

    if (shouldTryRect && boundary.bbox && input.boundaryMode !== "circle") {
      const [lon1, lat1, lon2, lat2] = boundary.bbox;
      const res = await fetchPlacesWithFilter(
        {
          categories,
          filter: `rect:${lon1},${lat1},${lon2},${lat2}`,
          limit: input.limit,
          offset: input.offset,
          name: placeNameFilter,
        },
        apiKey,
      );
      if (res.ok && (features === null || res.features.length > 0)) {
        features = res.features;
        usedBoundary = { ...boundary, boundaryMode: "rect" };
      } else if (!res.ok) {
        lastFailure = res;
      }
    }

    // 3. Final fallback for small towns lacking polygon/bbox data.
    if (features === null) {
      const res = await fetchPlacesWithFilter(
        {
          categories,
          filter: `circle:${boundary.lng},${boundary.lat},12000`,
          limit: input.limit,
          offset: input.offset,
          name: placeNameFilter,
        },
        apiKey,
      );
      if (res.ok) {
        features = res.features;
        usedBoundary = { ...boundary, boundaryMode: "circle" };
      } else {
        lastFailure = res;
      }
    }

    if (features === null) {
      const status = lastFailure?.status === 429 ? 429 : 502;
      return NextResponse.json(
        {
          error: status === 429 ? "rate_limited" : "places_failed",
          message:
            status === 429
              ? "Geoapify rate limit reached. Try again in a moment."
              : "Couldn’t load places from Geoapify right now.",
        },
        { status },
      );
    }

    const seen = new Set<string>();
    const places: DiscoveredPlace[] = [];
    for (const f of features) {
      const normalized = normalizePlace(f);
      if (!normalized || seen.has(normalized.id)) continue;
      seen.add(normalized.id);
      places.push(normalized);
    }

    writeCache(placesCache, cacheKey, { places, rawCount: features.length, boundary: usedBoundary }, PLACES_CACHE_TTL_MS);

    const hasMore = features.length === input.limit && input.offset + input.limit <= MAX_OFFSET;
    return NextResponse.json(
      {
        places,
        page: {
          limit: input.limit,
          offset: input.offset,
          count: features.length,
          hasMore,
          nextOffset: hasMore ? input.offset + input.limit : null,
        },
        boundary: usedBoundary,
        attribution: ATTRIBUTION,
      },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch (error) {
    const errWithStatus = error as Error & { status?: number };
    if (errWithStatus?.status === 429) {
      return NextResponse.json({ error: "rate_limited", message: errWithStatus.message }, { status: 429 });
    }
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json(
      {
        error: timedOut ? "timeout" : "places_failed",
        message: timedOut ? "Geoapify took too long to respond." : "Couldn’t reach Geoapify right now.",
      },
      { status: timedOut ? 504 : 502 },
    );
  }
}
