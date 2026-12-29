import { NextRequest, NextResponse } from "next/server";
import type { Category } from "@/lib/data/types";
import type {
  CityBookIndexEntry,
  CityBookIndexResponse,
  CityBookPageData,
  CityBookPhoto,
} from "@/lib/city-book-types";
import {
  NEARBY_MAX_KM,
  normalizeGeoText,
  type CityGeoScope,
} from "@/lib/place-accuracy";
import {
  GEOAPIFY_BASE,
  WIKI_USER_AGENT,
  fetchExactCommonsPhotos,
  getGeoapifyApiKey,
  guardAndSplitPlaces,
  matchVerifiedWikiMeta,
  resolveCityGeoScope,
} from "@/lib/server/city-place-guard";

export const dynamic = "force-dynamic";

const USER_AGENT = WIKI_USER_AGENT;

/** Verified starter Wikipedia article titles for Chennai (still validated by live coords & boundary!). */
const CHENNAI_STARTER_TITLES: Array<{ name: string; wikiTitle: string; category: Category; categoryLabel: string }> = [
  { name: "Marina Beach", wikiTitle: "Marina Beach", category: "nature", categoryLabel: "Beach" },
  { name: "Kapaleeshwarar Temple", wikiTitle: "Kapaleeshwarar Temple", category: "sight", categoryLabel: "Temple & Heritage" },
  { name: "Fort St. George", wikiTitle: "Fort St. George, India", category: "sight", categoryLabel: "Historic Fort" },
  { name: "Government Museum, Chennai", wikiTitle: "Government Museum, Chennai", category: "sight", categoryLabel: "Museum" },
  { name: "San Thome Basilica", wikiTitle: "San Thome Basilica", category: "sight", categoryLabel: "Church & Heritage" },
  { name: "Parthasarathy Temple", wikiTitle: "Parthasarathy Temple, Chennai", category: "sight", categoryLabel: "Temple & Heritage" },
  { name: "Vivekananda House", wikiTitle: "Vivekananda House", category: "sight", categoryLabel: "Landmark" },
  { name: "Valluvar Kottam", wikiTitle: "Valluvar Kottam", category: "sight", categoryLabel: "Monument" },
  { name: "Edward Elliot's Beach", wikiTitle: "Edward Elliot's Beach", category: "nature", categoryLabel: "Beach" },
  { name: "Guindy National Park", wikiTitle: "Guindy National Park", category: "nature", categoryLabel: "National Park" },
  { name: "DakshinaChitra", wikiTitle: "DakshinaChitra", category: "sight", categoryLabel: "Heritage Museum" },
  { name: "Semmozhi Poonga", wikiTitle: "Semmozhi Poonga", category: "nature", categoryLabel: "Botanical Garden" },
  { name: "Ripon Building", wikiTitle: "Ripon Building", category: "sight", categoryLabel: "Architecture" },
  { name: "Birla Planetarium, Chennai", wikiTitle: "Birla Planetarium, Chennai", category: "activity", categoryLabel: "Science & Museum" },
  { name: "Ashtalakshmi Temple", wikiTitle: "Ashtalakshmi Temple, Chennai", category: "sight", categoryLabel: "Temple" },
  { name: "Cholamandal Artists' Village", wikiTitle: "Cholamandal Artists' Village", category: "activity", categoryLabel: "Art Village" },
];

function normKey(raw: string): string {
  return normalizeGeoText(raw);
}

function mapGeoCategory(cats: string[]): { category: Category | null; label: string | null } {
  const joined = cats.join(" ").toLowerCase();
  if (/beach/.test(joined)) return { category: "nature", label: "Beach" };
  if (/park|garden|nature|national_park|lake|waterfall|mountain/.test(joined)) {
    return { category: "nature", label: "Nature & Park" };
  }
  if (/museum|gallery|planetarium/.test(joined)) return { category: "sight", label: "Museum" };
  if (/temple|worship|church|mosque|religion|shrine|monastery|gompa/.test(joined)) {
    return { category: "sight", label: "Heritage & Worship" };
  }
  if (/fort|palace|monument|memorial|heritage|historic/.test(joined)) {
    return { category: "sight", label: "Heritage" };
  }
  if (/tourism|attraction|sight|viewpoint/.test(joined)) return { category: "sight", label: "Landmark" };
  return { category: null, label: null };
}

function mapWikiCategory(desc: string | null): string | null {
  if (!desc) return null;
  const d = desc.toLowerCase();
  if (/beach/.test(d)) return "Beach";
  if (/temple/.test(d)) return "Temple";
  if (/monastery|gompa|stupa/.test(d)) return "Monastery";
  if (/church|basilica|cathedral/.test(d)) return "Church";
  if (/mosque|dargah/.test(d)) return "Mosque";
  if (/fort/.test(d)) return "Historic Fort";
  if (/palace/.test(d)) return "Palace";
  if (/museum|gallery/.test(d)) return "Museum";
  if (/park|garden|sanctuary|reserve/.test(d)) return "Nature & Park";
  if (/monument|memorial/.test(d)) return "Monument";
  if (/lake|river|waterfall|hill|pass|valley/.test(d)) return "Nature";
  if (/market|bazaar/.test(d)) return "Market";
  return null;
}

/** Extract a factual timing/best-time sentence only if explicitly stated in source text. */
function extractBestTime(text: string | null): string | null {
  if (!text) return null;
  const sentences = text.split(/(?<=[.!?])\s+/);
  for (const s of sentences) {
    if (/(best time to visit|peak season|ideal time to visit|best visited)/i.test(s)) {
      return s.trim().slice(0, 180);
    }
  }
  return null;
}

const PHOTO_BLOCKLIST =
  /logo|locator|\bmap\b|flag|icon|coat[ _]of[ _]arms|emblem|seal|stamp|diagram|commons|wiki|edit|symbol|barnstar|medal|award|signature|graph|chart|plot|question|portal|arrow|sound|audio|video|disambig|banner|protest/i;

function normalizeFileTitle(raw: string): string {
  const cleaned = raw.replace(/^File:/i, "").replace(/_/g, " ").trim();
  return cleaned ? `File:${cleaned}` : "";
}

/** Used to keep deterministic Commons lookup + REST summary endpoint helpers intact. */
async function fetchArticleImages(
  wikiTitle: string,
): Promise<{ pageImage: string | null; files: string[] }> {
  try {
    const api = new URL("https://en.wikipedia.org/w/api.php");
    api.searchParams.set("action", "query");
    api.searchParams.set("format", "json");
    api.searchParams.set("titles", wikiTitle);
    api.searchParams.set("redirects", "1");
    api.searchParams.set("prop", "images|pageimages");
    api.searchParams.set("imlimit", "30");
    api.searchParams.set("piprop", "name");

    const res = await fetch(api.toString(), {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) return { pageImage: null, files: [] };

    const data = (await res.json()) as {
      query?: { pages?: Record<string, { pageimage?: string; images?: Array<{ title?: string }> }> };
    };
    const page = Object.values(data.query?.pages ?? {})[0];
    if (!page) return { pageImage: null, files: [] };
    const pageImage =
      typeof page.pageimage === "string" && !PHOTO_BLOCKLIST.test(page.pageimage)
        ? normalizeFileTitle(page.pageimage)
        : null;
    const files = (page.images ?? [])
      .map((i) => (typeof i.title === "string" ? normalizeFileTitle(i.title) : ""))
      .filter((t) => Boolean(t) && /\.(jpe?g|png|webp)$/i.test(t) && !PHOTO_BLOCKLIST.test(t));
    return { pageImage, files };
  } catch {
    return { pageImage: null, files: [] };
  }
}

async function fetchWikiPhotos(
  candidates: string[],
  limit = 4,
): Promise<CityBookPhoto[]> {
  return fetchExactCommonsPhotos(candidates, 1200, limit);
}

/**
 * Fetches verified REST summary copy only AFTER `matchVerifiedWikiMeta` confirms
 * the Wikipedia/Wikidata ID and coordinates match the selected place and city.
 */
async function fetchVerifiedSummary(wikiTitle: string): Promise<{ extract: string | null; description: string | null; wikiUrl: string | null } | null> {
  try {
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiTitle)}`,
      { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(8_000), cache: "no-store" },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      type?: string;
      extract?: string;
      description?: string;
      content_urls?: { desktop?: { page?: string } };
    };
    if (data.type === "disambiguation") return null;
    return {
      extract: typeof data.extract === "string" ? data.extract.trim() : null,
      description: typeof data.description === "string" ? data.description.trim() : null,
      wikiUrl: data.content_urls?.desktop?.page ?? null,
    };
  } catch {
    return null;
  }
}

interface RawBookCandidate {
  id: string;
  name: string;
  wikiTitle: string | null;
  wikidataId: string | null;
  category: Category | null;
  categoryLabel: string | null;
  rawCategories: string[];
  lat: number | null;
  lng: number | null;
  address: string | null;
  openingHours: string | null;
  score: number;
}

const INDEX_BANNED =
  /list of|tourism in|history of|transport in|geography of|culture of|economy of|demographics|election|constituency|airport|railway station|metro station|district|university|college|school|hospital|cemetery|games week|christmas tree|casino|shopping mall|terminal|prison|bus stand|it park/i;

function cleanDisplayTitle(title: string, city: string): string {
  return title
    .replace(/,\s*(India|Tamil Nadu|Rajasthan|Goa|Kerala|Karnataka|Maharashtra|Telangana|Andhra Pradesh|West Bengal|Gujarat|Uttar Pradesh|Madhya Pradesh|Punjab|Himachal Pradesh|Uttarakhand|Ladakh|Puducherry|Pondicherry|Odisha|Assam|Bihar)$/i, "")
    .replace(/,\s*[^,]+$/, (suffix) =>
      normKey(suffix.slice(2)) === normKey(city) ? "" : suffix,
    )
    .trim();
}

/**
 * Fetches candidate Wikipedia titles from `Category:Tourist attractions in <City>`
 * plus Wikipedia geosearch around the city centre, then resolves exact coordinates
 * and Wikidata IDs in batches so zero unverified / out-of-city places ever slip in.
 */
async function fetchVerifiedWikipediaIndex(
  city: string,
  scope: CityGeoScope,
): Promise<RawBookCandidate[]> {
  const categoryMembers = async (): Promise<string[]> => {
    try {
      const api = new URL("https://en.wikipedia.org/w/api.php");
      api.searchParams.set("action", "query");
      api.searchParams.set("format", "json");
      api.searchParams.set("list", "categorymembers");
      api.searchParams.set("cmtitle", `Category:Tourist attractions in ${city}`);
      api.searchParams.set("cmnamespace", "0");
      api.searchParams.set("cmlimit", "80");

      const res = await fetch(api.toString(), {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(8_000),
        cache: "no-store",
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        query?: { categorymembers?: Array<{ title?: string }> };
      };
      return (data.query?.categorymembers ?? []).map((item) => item.title ?? "");
    } catch {
      return [];
    }
  };

  const geoSearch = async (): Promise<string[]> => {
    try {
      const api = new URL("https://en.wikipedia.org/w/api.php");
      api.searchParams.set("action", "query");
      api.searchParams.set("format", "json");
      api.searchParams.set("list", "geosearch");
      api.searchParams.set("gscoord", `${scope.lat}|${scope.lng}`);
      api.searchParams.set("gsradius", "10000");
      api.searchParams.set("gslimit", "50");

      const res = await fetch(api.toString(), {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(8_000),
        cache: "no-store",
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        query?: { geosearch?: Array<{ title?: string }> };
      };
      return (data.query?.geosearch ?? []).map((item) => item.title ?? "");
    } catch {
      return [];
    }
  };

  const [catTitles, geoTitles] = await Promise.all([categoryMembers(), geoSearch()]);
  const starterTitles =
    normKey(city) === "chennai" ? CHENNAI_STARTER_TITLES.map((s) => s.wikiTitle) : [];
  const starterMap = new Map(CHENNAI_STARTER_TITLES.map((s) => [s.wikiTitle.toLowerCase(), s]));

  const combinedTitles = Array.from(
    new Set(
      [...starterTitles, ...catTitles, ...geoTitles]
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && normKey(t) !== normKey(city) && !INDEX_BANNED.test(t)),
    ),
  ).slice(0, 100);

  if (combinedTitles.length === 0) return [];

  const resolved: RawBookCandidate[] = [];
  for (let i = 0; i < combinedTitles.length; i += 40) {
    const batch = combinedTitles.slice(i, i + 40);
    try {
      const api = new URL("https://en.wikipedia.org/w/api.php");
      api.searchParams.set("action", "query");
      api.searchParams.set("format", "json");
      api.searchParams.set("titles", batch.join("|"));
      api.searchParams.set("redirects", "1");
      api.searchParams.set("prop", "coordinates|pageprops|description");
      api.searchParams.set("ppprop", "wikibase_item|disambiguation");
      api.searchParams.set("colimit", "max");

      const res = await fetch(api.toString(), {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      });
      if (!res.ok) continue;

      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              missing?: unknown;
              title?: string;
              description?: string;
              pageprops?: { wikibase_item?: string; disambiguation?: string };
              coordinates?: Array<{ lat?: number; lon?: number }>;
            }
          >;
        };
      };

      for (const page of Object.values(data.query?.pages ?? {})) {
        if ("missing" in page || !page.title) continue;
        if (page.pageprops?.disambiguation !== undefined) continue;
        if (INDEX_BANNED.test(page.title)) continue;
        const coord = page.coordinates?.[0];
        // Strictly drop Wikipedia candidates lacking coordinates (never guess!).
        if (typeof coord?.lat !== "number" || typeof coord?.lon !== "number") continue;

        const desc = typeof page.description === "string" ? page.description : null;
        // Drop geosearch hits that are random people/schools/roads unless they map to a real attraction type or starter/category title.
        const isStarter = starterMap.has(page.title.toLowerCase());
        const isInCategory = catTitles.some((t) => t.toLowerCase() === page.title!.toLowerCase());
        const wikiCatLabel = mapWikiCategory(desc);
        if (!isStarter && !isInCategory && !wikiCatLabel) continue;

        const starter = starterMap.get(page.title.toLowerCase());
        const name = starter?.name ?? cleanDisplayTitle(page.title, city);
        const wikidataId = page.pageprops?.wikibase_item ?? null;
        resolved.push({
          id: wikidataId ? `wd-${wikidataId}` : `wiki-${normKey(page.title)}`,
          name,
          wikiTitle: page.title,
          wikidataId,
          category: starter?.category ?? "sight",
          categoryLabel: starter?.categoryLabel ?? wikiCatLabel,
          rawCategories: [],
          lat: coord.lat,
          lng: coord.lon,
          address: null,
          openingHours: null,
          score: (isStarter ? 60 : 0) + (isInCategory ? 40 : 0) + (wikidataId ? 25 : 0) + (wikiCatLabel ? 15 : 0),
        });
      }
    } catch {
      continue;
    }
  }
  return resolved;
}

async function fetchGeoapifyBookSights(
  scope: CityGeoScope,
  apiKey: string,
): Promise<RawBookCandidate[]> {
  try {
    const placesUrl = new URL(`${GEOAPIFY_BASE}/v2/places`);
    placesUrl.searchParams.set(
      "categories",
      "tourism.sights,tourism.attraction,heritage,religion,entertainment.museum,natural.beach,leisure.park",
    );
    placesUrl.searchParams.set("filter", `circle:${scope.lng},${scope.lat},${NEARBY_MAX_KM * 1000}`);
    placesUrl.searchParams.set("bias", `proximity:${scope.lng},${scope.lat}`);
    placesUrl.searchParams.set("limit", "60");
    placesUrl.searchParams.set("lang", "en");
    placesUrl.searchParams.set("apiKey", apiKey);

    const res = await fetch(placesUrl.toString(), {
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) return [];

    const json = (await res.json()) as {
      features?: Array<{
        properties?: {
          place_id?: string;
          name?: string;
          categories?: string[];
          formatted?: string;
          address_line2?: string;
          lat?: number;
          lon?: number;
          datasource?: { raw?: { opening_hours?: string; wikipedia?: string; wikidata?: string } };
        };
      }>;
    };

    const rows: RawBookCandidate[] = [];
    for (const f of json.features ?? []) {
      const p = f.properties;
      if (!p?.name || p.name.trim().length < 3) continue;
      if (typeof p.lat !== "number" || typeof p.lon !== "number") continue;
      const cats = Array.isArray(p.categories) ? p.categories : [];
      const mapped = mapGeoCategory(cats);
      const rawWiki = p.datasource?.raw?.wikipedia;
      const wikiTitle =
        typeof rawWiki === "string" && rawWiki.startsWith("en:") ? rawWiki.slice(3).trim() : null;
      const rawWd = p.datasource?.raw?.wikidata;
      const wikidataId =
        typeof rawWd === "string" && /^Q\d+$/i.test(rawWd.trim()) ? rawWd.trim().toUpperCase() : null;
      const openingHours =
        typeof p.datasource?.raw?.opening_hours === "string"
          ? p.datasource.raw.opening_hours.trim().slice(0, 120)
          : null;

      rows.push({
        id: p.place_id ?? `geo-${normKey(p.name)}`,
        name: p.name.trim(),
        wikiTitle,
        wikidataId,
        category: mapped.category ?? "sight",
        categoryLabel: mapped.label,
        rawCategories: cats,
        lat: p.lat,
        lng: p.lon,
        address: (p.formatted ?? p.address_line2 ?? null)?.slice(0, 180) ?? null,
        openingHours,
        score: (wikidataId ? 30 : 0) + (wikiTitle ? 25 : 0) + (openingHours ? 5 : 0) + 10,
      });
    }
    return rows;
  } catch {
    return [];
  }
}

async function fetchVerifiedCoverPhoto(
  scope: CityGeoScope,
  topEntry: CityBookIndexEntry | null,
): Promise<CityBookPhoto | null> {
  // Prefer the city's own verified Wikipedia article photo (matching coordinates!).
  const cityMeta = await matchVerifiedWikiMeta({
    name: scope.name,
    lat: scope.lat,
    lng: scope.lng,
    wikiTitle: scope.name,
    categoryHint: "city",
    scope,
  });
  if (cityMeta) {
    const candidates = [cityMeta.commonsFileP18, cityMeta.pageImage, ...cityMeta.images].filter(
      (f): f is string => Boolean(f),
    );
    const photos = await fetchExactCommonsPhotos(candidates, 1400, 1);
    if (photos[0]) return photos[0];
  }

  // Otherwise use the verified top in-city landmark photo.
  if (topEntry && (topEntry.wikidataId || topEntry.wikiTitle) && topEntry.lat !== null && topEntry.lng !== null) {
    const lm = await matchVerifiedWikiMeta({
      name: topEntry.name,
      lat: topEntry.lat,
      lng: topEntry.lng,
      wikidataId: topEntry.wikidataId ?? null,
      wikiTitle: topEntry.wikiTitle,
      categoryHint: topEntry.categoryLabel,
      scope,
    });
    if (lm) {
      const candidates = [lm.commonsFileP18, lm.pageImage, ...lm.images].filter(
        (f): f is string => Boolean(f),
      );
      const photos = await fetchExactCommonsPhotos(candidates, 1400, 1);
      if (photos[0]) return photos[0];
    }
  }
  return null;
}

export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("mode") ?? "index";
  const city = req.nextUrl.searchParams.get("city")?.trim() || "";
  const state = req.nextUrl.searchParams.get("state")?.trim() || (normKey(city) === "chennai" ? "Tamil Nadu" : "");
  const apiKey = getGeoapifyApiKey();

  if (!city) {
    return NextResponse.json({ message: "City is required." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  if (mode === "index") {
    const latRaw = req.nextUrl.searchParams.get("lat");
    const lngRaw = req.nextUrl.searchParams.get("lng");
    const hintLat = latRaw && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
    const hintLng = lngRaw && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;

    if (!apiKey && (hintLat === null || hintLng === null)) {
      return NextResponse.json(
        {
          city,
          state,
          coverPhoto: null,
          entries: [],
          inCityEntries: [],
          nearbyEntries: [],
          sources: { wikipedia: false, geoapify: false },
        } satisfies CityBookIndexResponse,
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const scope = apiKey
      ? await resolveCityGeoScope(city, state, apiKey, { lat: hintLat, lng: hintLng })
      : {
          name: city,
          state,
          lat: hintLat!,
          lng: hintLng!,
          placeId: null,
          bbox: null,
          boundaryMode: "circle" as const,
          polygons: null,
          hasBoundary: false,
          fallbackRadiusKm: 15,
        };

    if (!scope) {
      return NextResponse.json(
        {
          city,
          state,
          coverPhoto: null,
          entries: [],
          inCityEntries: [],
          nearbyEntries: [],
          sources: { wikipedia: false, geoapify: false },
        } satisfies CityBookIndexResponse,
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const [geoCandidates, wikiCandidates] = await Promise.all([
      apiKey ? fetchGeoapifyBookSights(scope, apiKey) : Promise.resolve([]),
      fetchVerifiedWikipediaIndex(scope.name, scope),
    ]);

    // Merge metadata (coords/address/hours/wikidata) before deduplicating.
    const geoByName = new Map<string, RawBookCandidate>();
    for (const g of geoCandidates) {
      geoByName.set(normKey(g.name), g);
    }
    const mergedWiki = wikiCandidates.map((w) => {
      const g = geoByName.get(normKey(w.name));
      return {
        ...w,
        address: w.address ?? g?.address ?? null,
        openingHours: w.openingHours ?? g?.openingHours ?? null,
        categoryLabel: w.categoryLabel ?? g?.categoryLabel ?? null,
        rawCategories: g?.rawCategories ?? w.rawCategories,
      };
    });

    const guarded = guardAndSplitPlaces([...mergedWiki, ...geoCandidates], scope, {
      cityBook: true,
    });

    const toEntry = (c: (typeof guarded.inCity)[number] | (typeof guarded.nearby)[number]): CityBookIndexEntry => ({
      id: c.id,
      name: c.name,
      wikiTitle: c.wikiTitle,
      wikidataId: c.wikidataId,
      category: c.category,
      categoryLabel: c.categoryLabel,
      lat: c.lat,
      lng: c.lng,
      address: c.address,
      openingHours: c.openingHours,
      zone: c.zone,
      distanceKm: c.distanceKm,
    });

    const inCityEntries = guarded.inCity.slice(0, 40).map(toEntry);
    const nearbyEntries = guarded.nearby.slice(0, Math.max(0, 50 - inCityEntries.length)).map(toEntry);
    const entries = [...inCityEntries, ...nearbyEntries];

    const coverPhoto = await fetchVerifiedCoverPhoto(scope, inCityEntries[0] ?? entries[0] ?? null);

    const payload: CityBookIndexResponse = {
      city: scope.name,
      state: scope.state || state,
      coverPhoto,
      entries,
      inCityEntries,
      nearbyEntries,
      boundary: {
        hasBoundary: scope.hasBoundary,
        boundaryMode: scope.boundaryMode,
        lat: scope.lat,
        lng: scope.lng,
        fallbackRadiusKm: scope.fallbackRadiusKm,
      },
      sources: {
        wikipedia: wikiCandidates.length > 0,
        geoapify: geoCandidates.length > 0,
      },
    };

    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  }

  // Lazy single-page loader: strictly matches by Wikidata/Wikipedia ID AND coordinates!
  const name = req.nextUrl.searchParams.get("name")?.trim() ?? "";
  const wikiTitle = req.nextUrl.searchParams.get("wikiTitle")?.trim() || null;
  const wikidataId = req.nextUrl.searchParams.get("wikidataId")?.trim() || null;
  const categoryLabelParam = req.nextUrl.searchParams.get("categoryLabel")?.trim() || null;
  const addressParam = req.nextUrl.searchParams.get("address")?.trim() || null;
  const openingHoursParam = req.nextUrl.searchParams.get("openingHours")?.trim() || null;
  const latParam = req.nextUrl.searchParams.get("lat");
  const lngParam = req.nextUrl.searchParams.get("lng");

  if (!name) {
    return NextResponse.json({ message: "Place name is required." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const lat = latParam !== null && latParam !== "" && Number.isFinite(Number(latParam)) ? Number(latParam) : null;
  const lng = lngParam !== null && lngParam !== "" && Number.isFinite(Number(lngParam)) ? Number(lngParam) : null;

  const scope = apiKey ? await resolveCityGeoScope(city, state, apiKey) : null;

  // Rule 5: Match strictly by Wikidata/Wikipedia ID and coordinates. If unsure, return no photo or description!
  const verified = await matchVerifiedWikiMeta({
    name,
    lat,
    lng,
    wikidataId,
    wikiTitle,
    categoryHint: categoryLabelParam,
    scope,
  });

  let description: string | null = null;
  let wikiUrl: string | null = null;
  let wikiDescLabel: string | null = null;
  let bestTime: string | null = null;
  let photos: CityBookPhoto[] = [];

  if (verified) {
    const [summary, articleImgs] = await Promise.all([
      fetchVerifiedSummary(verified.title),
      fetchArticleImages(verified.title),
    ]);
    const rawExtract = summary?.extract || verified.description;
    if (rawExtract && rawExtract.trim()) {
      description = rawExtract.trim();
      if (description.length > 340) {
        description = `${description.slice(0, 337).replace(/\s+\S*$/, "")}…`;
      }
      bestTime = extractBestTime(rawExtract);
    }
    wikiDescLabel = mapWikiCategory(summary?.description ?? verified.wikiDescShort);
    wikiUrl = summary?.wikiUrl ?? verified.wikiUrl;

    const photoCandidates = [
      verified.commonsFileP18,
      verified.pageImage,
      articleImgs.pageImage,
      ...articleImgs.files,
      ...verified.images,
    ].filter((f): f is string => Boolean(f));

    photos = await fetchWikiPhotos(photoCandidates, 4);
  }

  const finalLat = lat ?? verified?.lat ?? null;
  const finalLng = lng ?? verified?.lng ?? null;
  const mapUrl =
    finalLat !== null && finalLng !== null
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${finalLat},${finalLng}`)}`
      : null;

  const page: CityBookPageData = {
    name,
    description,
    categoryLabel: categoryLabelParam ?? wikiDescLabel,
    bestTime,
    openingHours: openingHoursParam,
    address: addressParam,
    lat: finalLat,
    lng: finalLng,
    photo: photos[0] ?? null,
    photos,
    wikiUrl,
    mapUrl,
    sourceLabel:
      [
        wikiUrl ? "Wikipedia" : null,
        photos.length > 0 ? "Wikimedia Commons" : null,
        addressParam ? "Geoapify" : null,
      ]
        .filter(Boolean)
        .join(" · ") || null,
  };

  return NextResponse.json(page, { headers: { "Cache-Control": "no-store" } });
}
