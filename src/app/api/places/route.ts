import { NextResponse } from "next/server";
import { z } from "zod";
import type { Category } from "@/lib/data/types";
import {
  ATTRIBUTION_GEOAPIFY,
  ATTRIBUTION_OSM,
  PLACE_CATEGORY_OPTIONS,
  type CityBoundary,
  type DiscoveredPlace,
  type PlaceCategoryFilter,
} from "@/lib/places-types";
import {
  CITY_FALLBACK_RADIUS_KM,
  NEARBY_MAX_KM,
  PLACE_CACHE_VERSION,
  normalizeGeoText,
  statesEquivalent,
} from "@/lib/place-accuracy";
import {
  GEOAPIFY_BASE,
  flagSavedPlacesOutsideCity,
  getGeoapifyApiKey,
  guardAndSplitPlaces,
  normalizeBBox,
  resolveCityGeoScope,
  toPublicCityBoundary,
} from "@/lib/server/city-place-guard";

export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_OFFSET = 2000;
const PLACES_CACHE_TTL_MS = 1000 * 60 * 3; // 3m (versioned v2)
const CACHE_MAX = 250;

const CATEGORY_KEYS = PLACE_CATEGORY_OPTIONS.map((o) => o.value) as [
  PlaceCategoryFilter,
  ...PlaceCategoryFilter[],
];
const CATEGORY_MAP = new Map<PlaceCategoryFilter, string>(
  PLACE_CATEGORY_OPTIONS.map((o) => [o.value, o.geoapifyCategories]),
);

const CURATED_TOP_FILTERS = new Set<PlaceCategoryFilter>([
  "sights",
  "worship",
  "nature",
  "entertainment",
]);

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
  includeNearby: z.enum(["0", "1"]).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  offset: z.coerce.number().int().min(0).max(MAX_OFFSET).default(0),
});

const checkSavedSchema = z.object({
  mode: z.literal("check-saved"),
  city: z.string().trim().min(1).max(120),
  state: z.string().trim().max(100).optional().default(""),
  placeId: z.string().trim().max(160).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  places: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        name: z.string().min(1).max(200),
        lat: z.number().min(-90).max(90).nullable(),
        lng: z.number().min(-180).max(180).nullable(),
      }),
    )
    .max(500),
});

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const citiesCache = new Map<string, CacheEntry<CityBoundary[]>>();
const placesCache = new Map<
  string,
  CacheEntry<{
    inCityPlaces: DiscoveredPlace[];
    nearbyPlaces: DiscoveredPlace[];
    rawCount: number;
    boundary: CityBoundary;
  }>
>();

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

function parseBBoxParam(raw: string | undefined) {
  if (!raw) return null;
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return normalizeBBox(parts);
}

interface GeoapifyGeocodeRow {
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

async function searchCitiesInState(
  query: string,
  stateName: string,
  apiKey: string,
): Promise<CityBoundary[]> {
  const key = `${PLACE_CACHE_VERSION}:cities:${normalizeGeoText(stateName)}::${normalizeGeoText(query)}`;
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

  const upstream = await fetch(`${GEOAPIFY_BASE}/v1/geocode/autocomplete?${params.toString()}`, {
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

  const data = (await upstream.json()) as { results?: GeoapifyGeocodeRow[] };
  const results = Array.isArray(data.results) ? data.results : [];
  // Strictly require matching Indian state (never fill from other states).
  const inState = results.filter(
    (r) => (!r.country_code || r.country_code.toLowerCase() === "in") && statesEquivalent(r.state, stateName),
  );

  const seen = new Set<string>();
  const out: CityBoundary[] = [];
  for (const row of inState) {
    if (typeof row.lat !== "number" || typeof row.lon !== "number") continue;
    const name =
      row.city ||
      row.town ||
      row.village ||
      row.name ||
      row.county ||
      row.state_district ||
      row.formatted?.split(",")[0]?.trim() ||
      "Selected city";
    const dedupe = `${normalizeGeoText(name)}::${normalizeGeoText(row.state || stateName)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const bbox = normalizeBBox(row.bbox);
    const placeId = typeof row.place_id === "string" && row.place_id.trim() ? row.place_id.trim() : null;
    out.push({
      name,
      state: row.state || stateName,
      lat: row.lat,
      lng: row.lon,
      placeId,
      bbox,
      boundaryMode: placeId ? "place" : bbox ? "rect" : "circle",
      hasBoundary: Boolean(placeId || bbox),
      fallbackRadiusKm: CITY_FALLBACK_RADIUS_KM,
    });
  }

  writeCache(citiesCache, key, out, 1000 * 60 * 60);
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
  if (!rawName || rawName.length < 3) return null;

  const rawCategories = Array.isArray(props.categories)
    ? props.categories.filter((c): c is string => typeof c === "string")
    : [];

  const datasourceRaw =
    props.datasource && typeof props.datasource === "object"
      ? ((props.datasource as { raw?: Record<string, unknown> }).raw ?? null)
      : null;

  const rawWikidata = datasourceRaw?.wikidata;
  const wikidataId = typeof rawWikidata === "string" && /^Q\d+$/i.test(rawWikidata.trim()) ? rawWikidata.trim().toUpperCase() : null;
  const rawWiki = datasourceRaw?.wikipedia;
  const wikiTitle =
    typeof rawWiki === "string" && rawWiki.startsWith("en:") ? rawWiki.slice(3).trim() : null;

  const formatted = typeof props.formatted === "string" ? props.formatted.trim() : "";
  const addressLine2 = typeof props.address_line2 === "string" ? props.address_line2.trim() : "";
  const address = (addressLine2 || formatted || null)?.slice(0, 160) ?? null;

  const id =
    typeof props.place_id === "string" && props.place_id.trim()
      ? props.place_id.trim()
      : `${lat.toFixed(5)},${lng.toFixed(5)}:${rawName.slice(0, 30)}`;

  return {
    id,
    name: rawName.slice(0, 120),
    category: mapCategory(rawCategories),
    rawCategories,
    address,
    subtitle: humanizeCategory(rawCategories),
    lat,
    lng,
    indoor: inferIndoor(rawCategories),
    website: safeUrl(props.website),
    wikidataId,
    wikiTitle,
  };
}

async function fetchPlacesWithFilter(
  params: {
    categories: string;
    filter: string;
    limit: number;
    offset: number;
    name?: string;
    bias?: string;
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
  if (params.bias) qs.set("bias", params.bias);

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
  const apiKey = getGeoapifyApiKey();
  if (!apiKey) {
    return NextResponse.json(
      {
        error: "not_configured",
        message: "Places search isn’t configured. Add GEOAPIFY_API_KEY to .env.local and restart the dev server.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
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
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const input = parsed.data;

  try {
    if (input.mode === "resolve") {
      if (!input.city || !input.state) {
        return NextResponse.json(
          { error: "invalid_request", message: "Provide both city and state." },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      }
      const scope = await resolveCityGeoScope(input.city, input.state, apiKey);
      if (!scope) {
        return NextResponse.json(
          { error: "not_found", message: `Couldn’t find ${input.city} in ${input.state}, India.` },
          { status: 404, headers: { "Cache-Control": "no-store" } },
        );
      }
      return NextResponse.json(
        { city: toPublicCityBoundary(scope), attribution: ATTRIBUTION },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (input.mode === "cities") {
      if (!input.state || !input.q || input.q.length < 2) {
        return NextResponse.json(
          { error: "invalid_request", message: "Provide state and at least 2 characters for the city name." },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      }
      const cities = await searchCitiesInState(input.q, input.state, apiKey);
      return NextResponse.json(
        { cities, attribution: ATTRIBUTION },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    // mode === "places": resolve authoritative city scope (state + city + boundary polygon).
    const explicitBBox = parseBBoxParam(input.bbox);
    if (!input.city && (input.lat === undefined || input.lng === undefined)) {
      return NextResponse.json(
        { error: "city_required", message: "Pick a city and state first to search places within its boundary." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const scope = await resolveCityGeoScope(input.city || "Selected city", input.state || "", apiKey, {
      placeId: input.placeId || null,
      bbox: explicitBBox,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
    });

    if (!scope) {
      return NextResponse.json(
        { error: "not_found", message: `Couldn’t resolve ${input.city ?? "that city"}${input.state ? ` in ${input.state}` : ""}.` },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    const categories = CATEGORY_MAP.get(input.category) ?? PLACE_CATEGORY_OPTIONS[0].geoapifyCategories;
    const placeNameFilter = input.q && input.q.length > 0 ? input.q : undefined;
    const wantNearby = input.includeNearby !== "0" && input.offset === 0;
    const isTopCurated = CURATED_TOP_FILTERS.has(input.category);

    const cacheKey = [
      PLACE_CACHE_VERSION,
      scope.placeId ?? "",
      scope.bbox ? scope.bbox.map((n) => n.toFixed(4)).join(",") : "",
      scope.lat.toFixed(3),
      scope.lng.toFixed(3),
      scope.hasBoundary ? "b1" : "b0",
      input.category,
      placeNameFilter?.toLowerCase() ?? "",
      wantNearby ? "n1" : "n0",
      input.limit,
      input.offset,
    ].join("|");

    const cached = readCache(placesCache, cacheKey);
    if (cached) {
      const hasMore = cached.rawCount === input.limit && input.offset + input.limit <= MAX_OFFSET;
      return NextResponse.json(
        {
          places: [...cached.inCityPlaces, ...cached.nearbyPlaces],
          inCityPlaces: cached.inCityPlaces,
          nearbyPlaces: cached.nearbyPlaces,
          page: {
            limit: input.limit,
            offset: input.offset,
            count: cached.rawCount,
            inCityCount: cached.inCityPlaces.length,
            nearbyCount: cached.nearbyPlaces.length,
            hasMore,
            nextOffset: hasMore ? input.offset + input.limit : null,
          },
          boundary: cached.boundary,
          attribution: ATTRIBUTION,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    // 1. Primary "In the city" fetch using polygon placeId, else trusted bbox, else strict 15 km radius.
    let primaryFilter = `circle:${scope.lng},${scope.lat},${CITY_FALLBACK_RADIUS_KM * 1000}`;
    if (scope.boundaryMode === "place" && scope.placeId) {
      primaryFilter = `place:${scope.placeId}`;
    } else if (scope.boundaryMode === "rect" && scope.bbox) {
      const [lon1, lat1, lon2, lat2] = scope.bbox;
      primaryFilter = `rect:${lon1},${lat1},${lon2},${lat2}`;
    }

    const primaryRes = await fetchPlacesWithFilter(
      {
        categories,
        filter: primaryFilter,
        limit: input.limit,
        offset: input.offset,
        name: placeNameFilter,
        bias: primaryFilter.startsWith("circle:") ? `proximity:${scope.lng},${scope.lat}` : undefined,
      },
      apiKey,
    );

    let primaryFeatures: GeoapifyPlaceFeature[] = [];
    if (primaryRes.ok) {
      primaryFeatures = primaryRes.features;
    } else {
      if (primaryRes.status === 401 || primaryRes.status === 403 || primaryRes.status === 429) {
        return NextResponse.json(
          {
            error: primaryRes.status === 429 ? "rate_limited" : "upstream_auth",
            message:
              primaryRes.status === 429
                ? "Geoapify rate limit reached. Try again in a moment."
                : "Geoapify rejected the API key. Check GEOAPIFY_API_KEY in .env.local.",
          },
          { status: primaryRes.status === 429 ? 429 : 502, headers: { "Cache-Control": "no-store" } },
        );
      }
      // If `place:` filter wasn't supported for this city, retry strictly with 15 km circle or bbox.
      const retryFilter = scope.bbox
        ? `rect:${scope.bbox[0]},${scope.bbox[1]},${scope.bbox[2]},${scope.bbox[3]}`
        : `circle:${scope.lng},${scope.lat},${CITY_FALLBACK_RADIUS_KM * 1000}`;
      const retry = await fetchPlacesWithFilter(
        { categories, filter: retryFilter, limit: input.limit, offset: input.offset, name: placeNameFilter },
        apiKey,
      );
      if (!retry.ok) {
        return NextResponse.json(
          { error: "places_failed", message: "Couldn’t load places from Geoapify right now." },
          { status: 502, headers: { "Cache-Control": "no-store" } },
        );
      }
      primaryFeatures = retry.features;
    }

    // 2. Optional "Nearby" fetch (strictly outside boundary, <= 50 km straight line) on page 1.
    let nearbyFeatures: GeoapifyPlaceFeature[] = [];
    if (wantNearby) {
      const nearbyRes = await fetchPlacesWithFilter(
        {
          categories,
          filter: `circle:${scope.lng},${scope.lat},${NEARBY_MAX_KM * 1000}`,
          bias: `proximity:${scope.lng},${scope.lat}`,
          limit: Math.min(40, Math.max(20, input.limit)),
          offset: 0,
          name: placeNameFilter,
        },
        apiKey,
      );
      if (nearbyRes.ok) nearbyFeatures = nearbyRes.features;
    }

    const rawCandidates: Array<DiscoveredPlace & { score: number }> = [];
    for (const f of [...primaryFeatures, ...nearbyFeatures]) {
      const norm = normalizePlace(f);
      if (!norm) continue;
      const score = (norm.wikidataId ? 20 : 0) + (norm.wikiTitle ? 15 : 0) + (norm.website ? 5 : 0) + (norm.address ? 2 : 0);
      rawCandidates.push({ ...norm, score });
    }

    const guarded = guardAndSplitPlaces(rawCandidates, scope, {
      curatedTopPlaces: isTopCurated,
    });

    const stripScore = (p: (typeof guarded.inCity)[number]): DiscoveredPlace => {
      const { score: _s, ...rest } = p;
      void _s;
      return rest;
    };

    const inCityPlaces = guarded.inCity.map(stripScore);
    const nearbyPlaces = guarded.nearby.map((p) => {
      const { score: _s, ...rest } = p;
      void _s;
      return rest;
    });
    const publicBoundary = toPublicCityBoundary(scope);

    writeCache(
      placesCache,
      cacheKey,
      { inCityPlaces, nearbyPlaces, rawCount: primaryFeatures.length, boundary: publicBoundary },
      PLACES_CACHE_TTL_MS,
    );

    const hasMore = primaryFeatures.length === input.limit && input.offset + input.limit <= MAX_OFFSET;
    return NextResponse.json(
      {
        places: [...inCityPlaces, ...nearbyPlaces],
        inCityPlaces,
        nearbyPlaces,
        page: {
          limit: input.limit,
          offset: input.offset,
          count: primaryFeatures.length,
          inCityCount: inCityPlaces.length,
          nearbyCount: nearbyPlaces.length,
          hasMore,
          nextOffset: hasMore ? input.offset + input.limit : null,
        },
        boundary: publicBoundary,
        attribution: ATTRIBUTION,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const errWithStatus = error as Error & { status?: number };
    if (errWithStatus?.status === 429) {
      return NextResponse.json({ error: "rate_limited", message: errWithStatus.message }, { status: 429, headers: { "Cache-Control": "no-store" } });
    }
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json(
      {
        error: timedOut ? "timeout" : "places_failed",
        message: timedOut ? "Geoapify took too long to respond." : "Couldn’t reach Geoapify right now.",
      },
      { status: timedOut ? 504 : 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}

/** Checks already-saved trip places against the selected city boundary and flags wrong ones without deleting them. */
export async function POST(request: Request) {
  const apiKey = getGeoapifyApiKey();
  if (!apiKey) {
    return NextResponse.json({ flagged: [], boundary: null }, { headers: { "Cache-Control": "no-store" } });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const parsed = checkSavedSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_request", message: parsed.error.issues[0]?.message ?? "Invalid check request." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const input = parsed.data;
    const scope = await resolveCityGeoScope(input.city, input.state, apiKey, {
      placeId: input.placeId ?? null,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
    });
    if (!scope) {
      return NextResponse.json({ flagged: [], boundary: null }, { headers: { "Cache-Control": "no-store" } });
    }
    const flagged = flagSavedPlacesOutsideCity(input.places, scope);
    return NextResponse.json(
      { flagged, boundary: toPublicCityBoundary(scope) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ flagged: [], boundary: null }, { headers: { "Cache-Control": "no-store" } });
  }
}
