import { NextRequest, NextResponse } from "next/server";
import type { Category } from "@/lib/data/types";
import type {
  CityBookIndexEntry,
  CityBookIndexResponse,
  CityBookPageData,
  CityBookPhoto,
} from "@/lib/city-book-types";

export const dynamic = "force-dynamic";

const USER_AGENT = "QuorumTripPlanner/1.0 (https://tripplanner-one-wheat.vercel.app)";
const GEOAPIFY_BASE = "https://api.geoapify.com";

/** Verified Wikipedia article titles only — zero invented descriptions, timings, or ratings. */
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

function stripHtml(raw: string | undefined): string {
  if (!raw) return "";
  return raw.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function normKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/,\s*(chennai|india|tamil nadu|rajasthan|goa|kerala|karnataka|maharashtra|delhi).*$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getGeoapifyKey(): string | null {
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  if (!key || /your-geoapify/i.test(key)) return null;
  return key;
}

function mapGeoCategory(cats: string[]): { category: Category | null; label: string | null } {
  const joined = cats.join(" ").toLowerCase();
  if (/beach/.test(joined)) return { category: "nature", label: "Beach" };
  if (/park|garden|nature|national_park|lake|waterfall|mountain/.test(joined)) {
    return { category: "nature", label: "Nature & Park" };
  }
  if (/museum|gallery|planetarium/.test(joined)) return { category: "sight", label: "Museum" };
  if (/temple|worship|church|mosque|religion|shrine/.test(joined)) {
    return { category: "sight", label: "Heritage & Worship" };
  }
  if (/fort|palace|monument|memorial|heritage|historic/.test(joined)) {
    return { category: "sight", label: "Heritage" };
  }
  if (/market|mall|shopping/.test(joined)) return { category: "other", label: "Market" };
  if (/catering|restaurant|cafe/.test(joined)) return { category: "food", label: "Food & Café" };
  if (/tourism|attraction|sight/.test(joined)) return { category: "sight", label: "Landmark" };
  return { category: null, label: null };
}

function mapWikiCategory(desc: string | null): string | null {
  if (!desc) return null;
  const d = desc.toLowerCase();
  if (/beach/.test(d)) return "Beach";
  if (/temple/.test(d)) return "Temple";
  if (/church|basilica|cathedral/.test(d)) return "Church";
  if (/mosque|dargah/.test(d)) return "Mosque";
  if (/fort/.test(d)) return "Historic Fort";
  if (/palace/.test(d)) return "Palace";
  if (/museum|gallery/.test(d)) return "Museum";
  if (/park|garden|sanctuary|reserve/.test(d)) return "Nature & Park";
  if (/monument|memorial/.test(d)) return "Monument";
  if (/lake|river|waterfall|hill/.test(d)) return "Nature";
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

interface WikiSummaryPayload {
  title?: string;
  extract?: string;
  description?: string;
  type?: string;
  pageimage?: string;
  thumbnail?: { source?: string; width?: number; height?: number };
  originalimage?: { source?: string; width?: number; height?: number };
  coordinates?: { lat?: number; lon?: number };
  content_urls?: { desktop?: { page?: string } };
}

interface CommonsImage {
  fileTitle: string;
  photo: CityBookPhoto;
  width: number;
  height: number;
  mime: string;
}

/** Files that are diagrams, icons or maps rather than real photographs. */
const PHOTO_BLOCKLIST =
  /logo|locator|\bmap\b|flag|icon|coat[ _]of[ _]arms|emblem|seal|stamp|diagram|commons|wiki|edit|symbol|barnstar|medal|award|signature|graph|chart|plot|question|portal|arrow|sound|audio|video|disambig|banner|protest/i;

const SUBJECT_STOP_WORDS = new Set([
  "the",
  "and",
  "of",
  "in",
  "at",
  "on",
  "for",
  "to",
  "from",
  "with",
  "by",
  "city",
  "india",
  "tamil",
  "nadu",
  "district",
  "town",
  "village",
  "state",
  "national",
  "tourist",
  "attraction",
  "place",
  "saint",
]);

/** Meaningful words from the place/article/city, used to reject unrelated files from an article's media list. */
function subjectTokens(...parts: string[]): Set<string> {
  const tokens = new Set<string>();
  for (const part of parts) {
    const normalized = part.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    for (const token of normalized.split(/[^a-z0-9]+/)) {
      if (token.length >= 4 && !SUBJECT_STOP_WORDS.has(token)) tokens.add(token);
    }
  }
  return tokens;
}

function isRelevantFile(fileTitle: string, tokens: Set<string>): boolean {
  if (tokens.size === 0) return true;
  return fileTitle
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((token) => tokens.has(token));
}

function fileKey(raw: string): string {
  return raw.replace(/^File:/i, "").replace(/_/g, " ").trim().toLowerCase();
}

function normalizeFileTitle(raw: string): string {
  const cleaned = raw.replace(/^File:/i, "").replace(/_/g, " ").trim();
  return cleaned ? `File:${cleaned}` : "";
}

function plainText(raw: string | undefined): string {
  if (!raw) return "";
  return stripHtml(raw)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Work out the Commons file behind a Wikipedia article's lead image. */
function extractCommonsFileTitle(summary: WikiSummaryPayload): string | null {
  if (typeof summary.pageimage === "string" && summary.pageimage.trim()) {
    return normalizeFileTitle(summary.pageimage);
  }
  for (const raw of [summary.originalimage?.source, summary.thumbnail?.source]) {
    if (!raw) continue;
    try {
      const pathname = decodeURIComponent(new URL(raw).pathname);
      if (pathname.includes("/thumb/")) {
        const parts = (pathname.split("/thumb/")[1] ?? "").split("/");
        if (parts.length >= 3 && /\.(jpe?g|png|webp)$/i.test(parts[2])) return normalizeFileTitle(parts[2]);
      }
      const base = pathname.split("/").pop();
      if (base && /\.(jpe?g|png|webp)$/i.test(base)) return normalizeFileTitle(base);
    } catch {
      /* ignore malformed URLs */
    }
  }
  return null;
}

async function fetchWikiSummary(wikiTitle: string): Promise<WikiSummaryPayload | null> {
  try {
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiTitle)}`,
      { headers: { "User-Agent": USER_AGENT }, next: { revalidate: 86400 } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as WikiSummaryPayload;
    if (data.type === "disambiguation") return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Look up real photos + attribution by exact Commons file title.
 * This avoids Commons full-text search (which is frequently rate-limited) and is deterministic.
 */
async function fetchCommonsImages(fileTitles: string[], width: number): Promise<CommonsImage[]> {
  const unique = Array.from(new Set(fileTitles.map(normalizeFileTitle).filter(Boolean)));
  const results: CommonsImage[] = [];
  for (let i = 0; i < unique.length; i += 8) {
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
        headers: { "User-Agent": USER_AGENT },
        next: { revalidate: 86400 },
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
        results.push({
          fileTitle: page.title ? normalizeFileTitle(page.title) : batch[0],
          width: info.width ?? 0,
          height: info.height ?? 0,
          mime: info.mime,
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
  return results;
}

/** Photos used on a Wikipedia article (lead image first, then relevant article illustrations). */
async function fetchArticleImages(
  wikiTitle: string,
  subject: string,
  city: string,
): Promise<{ pageImage: string | null; files: string[] }> {
  try {
    const api = new URL("https://en.wikipedia.org/w/api.php");
    api.searchParams.set("action", "query");
    api.searchParams.set("format", "json");
    api.searchParams.set("titles", wikiTitle);
    api.searchParams.set("redirects", "1");
    api.searchParams.set("prop", "images|pageimages");
    api.searchParams.set("imlimit", "40");
    api.searchParams.set("piprop", "name");

    const res = await fetch(api.toString(), {
      headers: { "User-Agent": USER_AGENT },
      next: { revalidate: 86400 },
    });
    if (!res.ok) return { pageImage: null, files: [] };

    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            pageimage?: string;
            images?: Array<{ title?: string }>;
          }
        >;
      };
    };
    const page = Object.values(data.query?.pages ?? {})[0];
    if (!page) return { pageImage: null, files: [] };

    const pageImage =
      typeof page.pageimage === "string" && page.pageimage.trim() ? normalizeFileTitle(page.pageimage) : null;
    const pageImageKey = pageImage ? fileKey(pageImage) : null;
    const relevant = subjectTokens(wikiTitle, subject, city);
    const seen = new Set<string>();
    const preferredMatches: string[] = [];
    const fallbackMatches: string[] = [];
    for (const img of page.images ?? []) {
      const title = typeof img.title === "string" ? normalizeFileTitle(img.title) : "";
      if (!title || !/\.(jpe?g|png|webp)$/i.test(title)) continue;
      const key = fileKey(title);
      if (key === pageImageKey || seen.has(key) || PHOTO_BLOCKLIST.test(title)) continue;
      seen.add(key);
      if (isRelevantFile(title, relevant)) preferredMatches.push(title);
      else fallbackMatches.push(title);
    }
    return { pageImage, files: [...preferredMatches, ...fallbackMatches.slice(0, 6)] };
  } catch {
    return { pageImage: null, files: [] };
  }
}

function rankGallery(
  images: CommonsImage[],
  preferredKey: string | null,
  orderedCandidates: string[],
  limit: number,
): CityBookPhoto[] {
  const order = new Map(orderedCandidates.map((title, index) => [fileKey(title), index]));
  const usable = images.filter((img) => {
    if (img.width < 500 || img.height < 320) return false;
    const ratio = img.width / Math.max(1, img.height);
    return ratio >= 0.62 && ratio <= 2.2;
  });
  usable.sort((a, b) => {
    const aPref = preferredKey !== null && fileKey(a.fileTitle) === preferredKey ? 0 : 1;
    const bPref = preferredKey !== null && fileKey(b.fileTitle) === preferredKey ? 0 : 1;
    if (aPref !== bPref) return aPref - bPref;
    return (order.get(fileKey(a.fileTitle)) ?? 999) - (order.get(fileKey(b.fileTitle)) ?? 999);
  });

  const seen = new Set<string>();
  const photos: CityBookPhoto[] = [];
  for (const img of usable) {
    const dedupe = `${img.photo.sourceUrl}|${img.photo.url}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    photos.push(img.photo);
    if (photos.length >= limit) break;
  }
  return photos;
}

async function fetchWikiPhotos(
  summary: WikiSummaryPayload | null,
  article: { pageImage: string | null; files: string[] } | null,
  limit = 4,
): Promise<CityBookPhoto[]> {
  const preferred = article?.pageImage ?? (summary ? extractCommonsFileTitle(summary) : null);
  const preferredKey = preferred ? fileKey(preferred) : null;
  const candidates = Array.from(
    new Set([preferred, ...(article?.files ?? [])].filter((x): x is string => Boolean(x))),
  ).slice(0, 10);

  let photos: CityBookPhoto[] = [];
  if (candidates.length > 0) {
    const images = await fetchCommonsImages(candidates, 1200);
    photos = rankGallery(images, preferredKey, candidates, limit);
  }

  if (photos.length === 0 && summary) {
    const fallbackFile = extractCommonsFileTitle(summary);
    if (fallbackFile && !candidates.some((c) => fileKey(c) === fileKey(fallbackFile))) {
      const images = await fetchCommonsImages([fallbackFile], 1200);
      photos = rankGallery(images, fileKey(fallbackFile), [fallbackFile], limit);
    }
    if (photos.length === 0) {
      const directUrl = summary.thumbnail?.source ?? summary.originalimage?.source;
      if (directUrl) {
        photos = [
          {
            url: directUrl,
            author: "Wikipedia contributors",
            license: "See source article",
            sourceUrl: summary.content_urls?.desktop?.page ?? "https://en.wikipedia.org",
          },
        ];
      }
    }
  }
  return photos;
}

async function resolveWikipediaTitle(name: string, city: string): Promise<string | null> {
  try {
    const api = new URL("https://en.wikipedia.org/w/api.php");
    api.searchParams.set("action", "query");
    api.searchParams.set("format", "json");
    api.searchParams.set("list", "search");
    api.searchParams.set("srlimit", "1");
    api.searchParams.set("srsearch", `${name} ${city}`);
    const res = await fetch(api.toString(), {
      headers: { "User-Agent": USER_AGENT },
      next: { revalidate: 86400 },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { query?: { search?: Array<{ title?: string }> } };
    return data.query?.search?.[0]?.title?.trim() ?? null;
  } catch {
    return null;
  }
}

async function fetchCityCoverPhoto(
  city: string,
  state: string,
  fallbackLandmarkTitle?: string | null,
): Promise<CityBookPhoto | null> {
  const titles = Array.from(
    new Set(
      [
        city,
        state ? `${city}, ${state}` : null,
        fallbackLandmarkTitle ?? null,
      ].filter((x): x is string => Boolean(x)),
    ),
  );
  for (const title of titles) {
    const summary = await fetchWikiSummary(title);
    if (!summary) continue;
    const fileTitle = extractCommonsFileTitle(summary);
    if (fileTitle && !PHOTO_BLOCKLIST.test(fileTitle)) {
      const images = await fetchCommonsImages([fileTitle], 1400);
      if (images[0]) return images[0].photo;
    }
    const article = await fetchArticleImages(title, title, city);
    const cleanFiles = [article.pageImage, ...article.files].filter(
      (f): f is string => typeof f === "string" && f.length > 0 && !PHOTO_BLOCKLIST.test(f),
    );
    if (cleanFiles.length > 0) {
      const images = await fetchCommonsImages(cleanFiles.slice(0, 4), 1400);
      if (images[0]) return images[0].photo;
    }
    const directUrl = summary.thumbnail?.source ?? summary.originalimage?.source;
    if (directUrl && !PHOTO_BLOCKLIST.test(directUrl)) {
      return {
        url: directUrl,
        author: "Wikipedia contributors",
        license: "See source article",
        sourceUrl: summary.content_urls?.desktop?.page ?? "https://en.wikipedia.org",
      };
    }
  }
  return null;
}

async function fetchGeoapifySights(
  city: string,
  state: string,
  lat: number | null,
  lng: number | null,
): Promise<CityBookIndexEntry[]> {
  const key = getGeoapifyKey();
  if (!key) return [];
  try {
    let centerLat = lat;
    let centerLng = lng;
    if (centerLat === null || centerLng === null) {
      const geoUrl = new URL(`${GEOAPIFY_BASE}/v1/geocode/search`);
      geoUrl.searchParams.set("text", state ? `${city}, ${state}, India` : `${city}, India`);
      geoUrl.searchParams.set("filter", "countrycode:in");
      geoUrl.searchParams.set("limit", "1");
      geoUrl.searchParams.set("apiKey", key);
      const geoRes = await fetch(geoUrl.toString(), { next: { revalidate: 3600 } });
      if (geoRes.ok) {
        const geoJson = (await geoRes.json()) as { features?: Array<{ properties?: { lat?: number; lon?: number } }> };
        const first = geoJson.features?.[0]?.properties;
        if (typeof first?.lat === "number" && typeof first?.lon === "number") {
          centerLat = first.lat;
          centerLng = first.lon;
        }
      }
    }
    if (centerLat === null || centerLng === null) return [];

    const placesUrl = new URL(`${GEOAPIFY_BASE}/v2/places`);
    placesUrl.searchParams.set(
      "categories",
      "tourism.sights,tourism.attraction,heritage,religion,entertainment.museum,natural.beach,leisure.park",
    );
    placesUrl.searchParams.set("filter", `circle:${centerLng},${centerLat},25000`);
    placesUrl.searchParams.set("bias", `proximity:${centerLng},${centerLat}`);
    placesUrl.searchParams.set("limit", "45");
    placesUrl.searchParams.set("apiKey", key);

    const res = await fetch(placesUrl.toString(), { next: { revalidate: 3600 } });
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
          datasource?: { raw?: { opening_hours?: string; wikipedia?: string } };
        };
      }>;
    };

    const rows: CityBookIndexEntry[] = [];
    for (const f of json.features ?? []) {
      const p = f.properties;
      if (!p?.name || p.name.trim().length < 3) continue;
      if (typeof p.lat !== "number" || typeof p.lon !== "number") continue;
      const cats = Array.isArray(p.categories) ? p.categories : [];
      const mapped = mapGeoCategory(cats);
      const rawWiki = p.datasource?.raw?.wikipedia;
      const wikiTitle =
        typeof rawWiki === "string" && rawWiki.startsWith("en:")
          ? rawWiki.slice(3).trim()
          : null;
      const openingHours =
        typeof p.datasource?.raw?.opening_hours === "string"
          ? p.datasource.raw.opening_hours.trim().slice(0, 120)
          : null;

      rows.push({
        id: p.place_id ?? `geo-${normKey(p.name)}`,
        name: p.name.trim(),
        wikiTitle,
        category: mapped.category,
        categoryLabel: mapped.label,
        lat: p.lat,
        lng: p.lon,
        address: (p.formatted ?? p.address_line2 ?? null)?.slice(0, 180) ?? null,
        openingHours,
      });
    }
    return rows;
  } catch {
    return [];
  }
}

const INDEX_BANNED =
  /list of|tourism in|history of|transport in|geography of|culture of|economy of|demographics|election|constituency|airport|railway station|metro station|district|state|university|college|school|hospital|stadium|cemetery|games week|festival|super rock|christmas tree|casino|shopping mall|terminal|prison/i;

function toIndexHits(titles: string[], city: string): Array<{ name: string; wikiTitle: string }> {
  return titles
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && t.toLowerCase() !== city.toLowerCase() && !INDEX_BANNED.test(t))
    .map((t) => ({
      name: t
        .replace(/,\s*(India|Tamil Nadu|Rajasthan|Goa|Kerala|Karnataka|Maharashtra|Telangana|Andhra Pradesh|West Bengal|Gujarat|Uttar Pradesh|Madhya Pradesh|Punjab|Himachal Pradesh|Uttarakhand|Ladakh|Odisha|Assam|Bihar)$/i, "")
        .replace(/,\s*[^,]+$/, (suffix) =>
          suffix.slice(2).trim().toLowerCase() === city.toLowerCase() ? "" : suffix,
        )
        .trim(),
      wikiTitle: t,
    }));
}

/**
 * Famous places for a city, in order of trust:
 * 1. Wikipedia's "Tourist attractions in <City>" category (accurate and works worldwide).
 * 2. If that category is sparse (small towns), a Wikipedia full-text search for attractions.
 */
async function fetchWikipediaIndex(city: string): Promise<Array<{ name: string; wikiTitle: string }>> {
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
        next: { revalidate: 86400 },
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

  const searchHits = async (): Promise<string[]> => {
    try {
      const api = new URL("https://en.wikipedia.org/w/api.php");
      api.searchParams.set("action", "query");
      api.searchParams.set("format", "json");
      api.searchParams.set("list", "search");
      api.searchParams.set("srlimit", "30");
      api.searchParams.set("srsearch", `${city} tourist attractions landmarks monuments`);

      const res = await fetch(api.toString(), {
        headers: { "User-Agent": USER_AGENT },
        next: { revalidate: 86400 },
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        query?: { search?: Array<{ title?: string }> };
      };
      return (data.query?.search ?? []).map((item) => item.title ?? "");
    } catch {
      return [];
    }
  };

  const [rawCat, rawSearch] = await Promise.all([categoryMembers(), searchHits()]);
  const categoryHits = toIndexHits(rawCat, city);
  const searchList = toIndexHits(rawSearch, city);
  const seen = new Set(categoryHits.map((h) => h.wikiTitle.toLowerCase()));
  return [...categoryHits, ...searchList.filter((h) => !seen.has(h.wikiTitle.toLowerCase()))];
}

async function geocodePlaceViaGeoapify(
  name: string,
  city: string,
  state: string,
): Promise<{ lat: number; lng: number; address: string | null } | null> {
  const key = getGeoapifyKey();
  if (!key) return null;
  try {
    const url = new URL(`${GEOAPIFY_BASE}/v1/geocode/search`);
    url.searchParams.set("text", [name, city, state, "India"].filter(Boolean).join(", "));
    url.searchParams.set("filter", "countrycode:in");
    url.searchParams.set("limit", "1");
    url.searchParams.set("apiKey", key);
    const res = await fetch(url.toString(), { next: { revalidate: 86400 } });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      features?: Array<{ properties?: { lat?: number; lon?: number; formatted?: string } }>;
    };
    const p = json.features?.[0]?.properties;
    if (typeof p?.lat === "number" && typeof p?.lon === "number") {
      return {
        lat: p.lat,
        lng: p.lon,
        address: typeof p.formatted === "string" ? p.formatted.slice(0, 180) : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("mode") ?? "index";
  const city = req.nextUrl.searchParams.get("city")?.trim() || "Chennai";
  const state = req.nextUrl.searchParams.get("state")?.trim() || (normKey(city) === "chennai" ? "Tamil Nadu" : "");

  if (mode === "index") {
    const latRaw = req.nextUrl.searchParams.get("lat");
    const lngRaw = req.nextUrl.searchParams.get("lng");
    const lat = latRaw && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
    const lng = lngRaw && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;

    const [geoEntries, wikiHits] = await Promise.all([
      fetchGeoapifySights(city, state, lat, lng),
      fetchWikipediaIndex(city),
    ]);
    const coverLandmark = wikiHits[0]?.wikiTitle ?? (normKey(city) === "chennai" ? "Marina Beach" : null);
    const coverPhoto = await fetchCityCoverPhoto(city, state, coverLandmark);

    const seen = new Set<string>();
    const entries: CityBookIndexEntry[] = [];
    const geoByKey = new Map<string, CityBookIndexEntry>();
    for (const g of geoEntries) {
      geoByKey.set(normKey(g.name), g);
    }

    const pushUnique = (entry: CityBookIndexEntry) => {
      const k = normKey(entry.name);
      if (!k || seen.has(k) || entries.length >= 50) return;
      seen.add(k);
      entries.push(entry);
    };

    // Start with verified-title Chennai landmarks first when viewing Chennai.
    if (normKey(city) === "chennai") {
      for (const starter of CHENNAI_STARTER_TITLES) {
        const geoMatch = geoByKey.get(normKey(starter.name));
        pushUnique({
          id: geoMatch?.id ?? `wiki-${normKey(starter.wikiTitle)}`,
          name: starter.name,
          wikiTitle: starter.wikiTitle,
          category: starter.category,
          categoryLabel: starter.categoryLabel,
          lat: geoMatch?.lat ?? null,
          lng: geoMatch?.lng ?? null,
          address: geoMatch?.address ?? null,
          openingHours: geoMatch?.openingHours ?? null,
        });
      }
    }

    // Add Wikipedia discovery hits (cross-referencing Geoapify coords when names match).
    for (const hit of wikiHits) {
      const geoMatch = geoByKey.get(normKey(hit.name));
      pushUnique({
        id: geoMatch?.id ?? `wiki-${normKey(hit.wikiTitle)}`,
        name: hit.name,
        wikiTitle: hit.wikiTitle,
        category: geoMatch?.category ?? null,
        categoryLabel: geoMatch?.categoryLabel ?? null,
        lat: geoMatch?.lat ?? null,
        lng: geoMatch?.lng ?? null,
        address: geoMatch?.address ?? null,
        openingHours: geoMatch?.openingHours ?? null,
      });
    }

    // Supplement with remaining Geoapify famous sights.
    for (const g of geoEntries) {
      pushUnique(g);
    }

    const payload: CityBookIndexResponse = {
      city,
      state,
      coverPhoto,
      entries,
      sources: {
        wikipedia: wikiHits.length > 0 || normKey(city) === "chennai",
        geoapify: geoEntries.length > 0,
      },
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
    });
  }

  // Lazy single-page loader: fetches Wikipedia summary + Commons photo w/ attribution + Geoapify fallback.
  const name = req.nextUrl.searchParams.get("name")?.trim() ?? "";
  const wikiTitle = req.nextUrl.searchParams.get("wikiTitle")?.trim() || name;
  const categoryLabelParam = req.nextUrl.searchParams.get("categoryLabel")?.trim() || null;
  const addressParam = req.nextUrl.searchParams.get("address")?.trim() || null;
  const openingHoursParam = req.nextUrl.searchParams.get("openingHours")?.trim() || null;
  const latParam = req.nextUrl.searchParams.get("lat");
  const lngParam = req.nextUrl.searchParams.get("lng");

  if (!name) {
    return NextResponse.json({ message: "Place name is required." }, { status: 400 });
  }

  let lat = latParam !== null && latParam !== "" && Number.isFinite(Number(latParam)) ? Number(latParam) : null;
  let lng = lngParam !== null && lngParam !== "" && Number.isFinite(Number(lngParam)) ? Number(lngParam) : null;
  let address = addressParam;
  let description: string | null = null;
  let wikiUrl: string | null = null;
  let wikiDescLabel: string | null = null;
  let bestTime: string | null = null;

  // Resolve the article + its media list. If the supplied title is not a real article,
  // fall back to Wikipedia search (never to invented content).
  let articleTitle = wikiTitle;
  let [sum, article] = await Promise.all([
    fetchWikiSummary(articleTitle),
    fetchArticleImages(articleTitle, name, city),
  ]);
  if (!sum) {
    const altTitle = await resolveWikipediaTitle(name, city);
    if (altTitle && altTitle.toLowerCase() !== articleTitle.toLowerCase()) {
      articleTitle = altTitle;
      [sum, article] = await Promise.all([
        fetchWikiSummary(articleTitle),
        fetchArticleImages(articleTitle, name, city),
      ]);
    }
  }

  if (sum) {
    if (typeof sum.extract === "string" && sum.extract.trim()) {
      description = sum.extract.trim();
      if (description.length > 340) {
        description = `${description.slice(0, 337).replace(/\s+\S*$/, "")}…`;
      }
      bestTime = extractBestTime(sum.extract);
    }
    wikiDescLabel = typeof sum.description === "string" ? mapWikiCategory(sum.description) : null;
    wikiUrl = sum.content_urls?.desktop?.page ?? null;
    if (lat === null && typeof sum.coordinates?.lat === "number") lat = sum.coordinates.lat;
    if (lng === null && typeof sum.coordinates?.lon === "number") lng = sum.coordinates.lon;
  }

  const [photos, geoFallback] = await Promise.all([
    fetchWikiPhotos(sum, article, 4),
    lat === null || lng === null ? geocodePlaceViaGeoapify(name, city, state) : Promise.resolve(null),
  ]);

  if (geoFallback) {
    lat = geoFallback.lat;
    lng = geoFallback.lng;
    if (!address) address = geoFallback.address;
  }

  const mapUrl =
    lat !== null && lng !== null
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`
      : null;

  const page: CityBookPageData = {
    name,
    description,
    categoryLabel: categoryLabelParam ?? wikiDescLabel,
    bestTime,
    openingHours: openingHoursParam,
    address,
    lat,
    lng,
    photo: photos[0] ?? null,
    photos,
    wikiUrl,
    mapUrl,
    sourceLabel:
      [
        wikiUrl ? "Wikipedia" : null,
        photos.length > 0 ? "Wikimedia Commons" : null,
        geoFallback || addressParam ? "Geoapify" : null,
      ]
        .filter(Boolean)
        .join(" · ") || null,
  };

  return NextResponse.json(page, {
    headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
