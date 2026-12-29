import type { BBox, BoundaryMode } from "@/lib/places-types";

export type PlaceZone = "in_city" | "nearby";
export type GeoRing = Array<[number, number]>; // [lng, lat]
export type CityPolygon = GeoRing[]; // [outer, ...holes]
export type CityMultiPolygon = CityPolygon[];

export interface CityGeoScope {
  name: string;
  state: string;
  lat: number;
  lng: number;
  placeId: string | null;
  bbox: BBox | null;
  boundaryMode: BoundaryMode;
  polygons: CityMultiPolygon | null;
  hasBoundary: boolean;
  fallbackRadiusKm: number;
}

export interface LocationClassification {
  zone: PlaceZone | "outside";
  /** 0 when inside the boundary / fallback radius; straight-line distance from boundary edge (or centre if no boundary) when outside. */
  distanceKm: number;
  /** Straight-line distance from the resolved city centre. */
  distanceFromCenterKm: number;
}

export const PLACE_CACHE_VERSION = "v2";
export const CITY_FALLBACK_RADIUS_KM = 15;
export const NEARBY_MAX_KM = 50;
/** Max diagonal span for trusting a Geoapify bounding box alone when no polygon is available. */
export const MAX_TRUSTED_BBOX_DIAGONAL_KM = 110;

const EARTH_RADIUS_KM = 6371.0088;

const CITY_ALIASES: Record<string, string[]> = {
  chennai: ["madras"],
  madras: ["chennai"],
  bengaluru: ["bangalore"],
  bangalore: ["bengaluru"],
  mysuru: ["mysore"],
  mysore: ["mysuru"],
  puducherry: ["pondicherry", "pondy"],
  pondicherry: ["puducherry"],
  mumbai: ["bombay"],
  bombay: ["mumbai"],
  kolkata: ["calcutta"],
  calcutta: ["kolkata"],
  kochi: ["cochin"],
  cochin: ["kochi"],
  thiruvananthapuram: ["trivandrum"],
  trivandrum: ["thiruvananthapuram"],
  varanasi: ["banaras", "benares"],
  prayagraj: ["allahabad"],
  allahabad: ["prayagraj"],
  panaji: ["panjim"],
  panjim: ["panaji"],
  kozhikode: ["calicut"],
  mangaluru: ["mangalore"],
  belagavi: ["belgaum"],
  hubballi: ["hubli"],
  shivamogga: ["shimoga"],
  "chhatrapati sambhajinagar": ["aurangabad"],
  aurangabad: ["chhatrapati sambhajinagar"],
};

const STATE_ALIASES: Record<string, string[]> = {
  puducherry: ["pondicherry"],
  pondicherry: ["puducherry"],
  odisha: ["orissa"],
  uttarakhand: ["uttaranchal"],
  ladakh: ["jammu and kashmir", "jammu & kashmir"],
  "delhi": ["nct of delhi", "national capital territory of delhi", "new delhi"],
  "nct of delhi": ["delhi", "new delhi"],
  "dadra and nagar haveli and daman and diu": ["daman and diu", "dadra and nagar haveli"],
};

export function normalizeGeoText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function statesEquivalent(candidate: string | undefined, expected: string): boolean {
  if (!candidate || !expected) return false;
  const a = normalizeGeoText(candidate);
  const b = normalizeGeoText(expected);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const aliasesA = STATE_ALIASES[a] ?? [];
  const aliasesB = STATE_ALIASES[b] ?? [];
  return aliasesA.includes(b) || aliasesB.includes(a);
}

export function cityNamesEquivalent(candidate: string | undefined, expected: string): boolean {
  if (!candidate || !expected) return false;
  const a = normalizeGeoText(candidate);
  const b = normalizeGeoText(expected);
  if (!a || !b) return false;
  if (a === b) return true;
  const aliasesA = CITY_ALIASES[a] ?? [];
  const aliasesB = CITY_ALIASES[b] ?? [];
  if (aliasesA.includes(b) || aliasesB.includes(a)) return true;
  // Allow strict prefix/suffix like "Leh Town" vs "Leh" or "Jaipur Municipal" vs "Jaipur"
  const tokensA = a.split(" ");
  const tokensB = b.split(" ");
  return (tokensA.length === 1 && tokensB[0] === tokensA[0]) || (tokensB.length === 1 && tokensA[0] === tokensB[0]);
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function roundKm(km: number): number {
  if (!Number.isFinite(km) || km <= 0) return 0;
  return Math.round(km * 10) / 10;
}

export function bboxDiagonalKm(bbox: BBox): number {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  return haversineKm(minLat, minLng, maxLat, maxLng);
}

export function isUsableCityBBox(bbox: BBox | null): bbox is BBox {
  if (!bbox) return false;
  const diag = bboxDiagonalKm(bbox);
  return Number.isFinite(diag) && diag > 0.2 && diag <= MAX_TRUSTED_BBOX_DIAGONAL_KM;
}

export function pointInBBox(lng: number, lat: number, bbox: BBox): boolean {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  return lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat;
}

export function distanceToBBoxKm(lat: number, lng: number, bbox: BBox): number {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  const clampedLng = Math.max(minLng, Math.min(maxLng, lng));
  const clampedLat = Math.max(minLat, Math.min(maxLat, lat));
  if (clampedLng === lng && clampedLat === lat) return 0;
  return haversineKm(lat, lng, clampedLat, clampedLng);
}

/** Ray-casting point-in-ring test. Ring vertices are `[lng, lat]`. */
export function pointInRing(lng: number, lat: number, ring: GeoRing): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0];
    const yi = ring[i]![1];
    const xj = ring[j]![0];
    const yj = ring[j]![1];
    const intersects = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-18) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function pointInCityPolygons(lng: number, lat: number, polygons: CityMultiPolygon): boolean {
  for (const poly of polygons) {
    const outer = poly[0];
    if (!outer || !pointInRing(lng, lat, outer)) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h += 1) {
      if (pointInRing(lng, lat, poly[h]!)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/** Distance in km from point `(lat, lng)` to line segment `a->b` (`[lng, lat]`). */
function pointToSegmentKm(
  lat: number,
  lng: number,
  a: [number, number],
  b: [number, number],
): number {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const kx = 111.32 * cosLat;
  const ky = 110.574;

  const ax = (a[0] - lng) * kx;
  const ay = (a[1] - lat) * ky;
  const bx = (b[0] - lng) * kx;
  const by = (b[1] - lat) * ky;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(ax, ay);

  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

export function distanceToCityPolygonsKm(lat: number, lng: number, polygons: CityMultiPolygon): number {
  let minKm = Number.POSITIVE_INFINITY;
  for (const poly of polygons) {
    const outer = poly[0];
    if (!outer || outer.length < 2) continue;
    for (let i = 0; i < outer.length - 1; i += 1) {
      const d = pointToSegmentKm(lat, lng, outer[i]!, outer[i + 1]!);
      if (d < minKm) minKm = d;
    }
    const last = outer[outer.length - 1]!;
    const first = outer[0]!;
    if (last[0] !== first[0] || last[1] !== first[1]) {
      const d = pointToSegmentKm(lat, lng, last, first);
      if (d < minKm) minKm = d;
    }
  }
  return minKm;
}

/**
 * Single authoritative accuracy classifier used by every screen (Places,
 * Top places, City Book, map pins, suggestions, Scratch to Reveal, and saved-trip checks).
 *
 * Rules:
 * - "in_city": coordinates inside the Geoapify city boundary polygon (or bbox if small & no polygon),
 *   or within 15 km of the city centre when no boundary exists.
 * - "nearby": outside the boundary/15 km zone, but within 50 km by straight line.
 * - "outside": everything else (must be excluded from results; flagged on saved trips).
 */
export function classifyPlaceAgainstCity(
  lat: number,
  lng: number,
  scope: CityGeoScope,
): LocationClassification {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { zone: "outside", distanceKm: Number.POSITIVE_INFINITY, distanceFromCenterKm: Number.POSITIVE_INFINITY };
  }

  const distanceFromCenterKm = haversineKm(scope.lat, scope.lng, lat, lng);

  // 1. Exact Geoapify boundary polygon(s).
  if (scope.polygons && scope.polygons.length > 0) {
    if (pointInCityPolygons(lng, lat, scope.polygons)) {
      return { zone: "in_city", distanceKm: 0, distanceFromCenterKm: roundKm(distanceFromCenterKm) };
    }
    const edgeDist = distanceToCityPolygonsKm(lat, lng, scope.polygons);
    if (edgeDist <= NEARBY_MAX_KM) {
      return { zone: "nearby", distanceKm: roundKm(edgeDist), distanceFromCenterKm: roundKm(distanceFromCenterKm) };
    }
    return { zone: "outside", distanceKm: roundKm(edgeDist), distanceFromCenterKm: roundKm(distanceFromCenterKm) };
  }

  // 2. Trusted city bounding box (only when no polygon exists and bbox isn't a huge state/district).
  if (isUsableCityBBox(scope.bbox)) {
    if (pointInBBox(lng, lat, scope.bbox)) {
      return { zone: "in_city", distanceKm: 0, distanceFromCenterKm: roundKm(distanceFromCenterKm) };
    }
    const bboxDist = distanceToBBoxKm(lat, lng, scope.bbox);
    if (bboxDist <= NEARBY_MAX_KM) {
      return { zone: "nearby", distanceKm: roundKm(bboxDist), distanceFromCenterKm: roundKm(distanceFromCenterKm) };
    }
    return { zone: "outside", distanceKm: roundKm(bboxDist), distanceFromCenterKm: roundKm(distanceFromCenterKm) };
  }

  // 3. No boundary available → 15 km radius from city centre for "In the city", 50 km for "Nearby".
  if (distanceFromCenterKm <= CITY_FALLBACK_RADIUS_KM) {
    return { zone: "in_city", distanceKm: 0, distanceFromCenterKm: roundKm(distanceFromCenterKm) };
  }
  if (distanceFromCenterKm <= NEARBY_MAX_KM) {
    return {
      zone: "nearby",
      distanceKm: roundKm(distanceFromCenterKm),
      distanceFromCenterKm: roundKm(distanceFromCenterKm),
    };
  }
  return {
    zone: "outside",
    distanceKm: roundKm(distanceFromCenterKm),
    distanceFromCenterKm: roundKm(distanceFromCenterKm),
  };
}

/** Rejects non-tourist businesses and administrative entries from City Book & Top places. */
const NON_TOURIST_CATEGORIES = new Set([
  "office",
  "commercial.supermarket",
  "commercial.convenience",
  "commercial.chemist",
  "commercial.electronics",
  "commercial.hardware_and_tools",
  "commercial.vehicle",
  "commercial.car_rental",
  "commercial.houseware_and_interior",
  "commercial.clothing",
  "commercial.jewelry",
  "commercial.pet",
  "service.financial",
  "service.vehicle",
  "service.cleaning",
  "service.beauty",
  "service.hairdresser",
  "healthcare",
  "education",
  "childcare",
  "building.residential",
  "building.office",
  "building.industrial",
  "parking",
  "public_transport",
]);

const NON_TOURIST_CATEGORY_PREFIX_RE =
  /^(office|service|healthcare|education|childcare|parking|production|industrial|building\.residential|building\.office|building\.industrial|building\.service|building\.warehouse|commercial\.(supermarket|convenience|chemist|electronics|hardware|vehicle|car|pet|books|clothing|shoes|mobile|furniture|stationery|gas)|rental|amenity\.(bank|atm|fuel|hospital|clinic|pharmacy|school|college|university|police|post_office|dentist))/i;

const NON_TOURIST_NAME_RE =
  /\b(private limited|pvt\.?\s*ltd|llp|holdings|enterprises|traders|distributors|logistics|realty|realtors|builders|developers|apartments?|residency\s+flats|flats|pg\s+for|paying guest|bank|atm|sbi|hdfc|icici|axis bank|canara bank|indian bank|insurance|lic\b|clinic|hospital|diagnostic|pathology|nursing home|dental|pharmacy|medicals?|opticals?|super\s?market|hyper\s?market|kirana|provision store|departmental store|coaching|tuition|academy|polytechnic|high school|primary school|matriculation|cbse|college of|institute of technology|university|showroom|motors|automobiles|service cent(re|er)|tyres|petrol|diesel|fuel station|indian oil|bharat petroleum|hpcl|salon|parlou?r|barber|spa\b|gym\b|fitness|laundry|dry clean|xerox|courier|printing|hardware|plumbing|electricals|paints|tiles|cement|agency|consultancy|solutions|technologies|infotech|software|cyber cafe|warehouse|godown|bus stop|bus stand|auto stand|metro station|railway station|toll plaza|police station|post office|court\b|tahsildar|collectorate|municipal office|ward office)\b/i;

const WIKI_BANNED_TITLE_RE =
  /^(list of|tourism in|history of|transport in|geography of|culture of|economy of|demographics|election|constituency|outline of|timeline of|category:|template:)|(\bairport\b|\brailway station\b|\bmetro station\b|\bsuburb\b|\bdistrict\b|\bconstituency\b|\buniversity\b|\bcollege\b|\bschool\b|\bhospital\b|\bcemetery\b|\bprison\b|\belection\b|\bfestival\b|\bgames week\b|\bshopping mall\b|\bterminal\b|\bit park\b|\btech park\b|\bsoftware park\b)/i;

const POSITIVE_TOURIST_CATEGORY_RE =
  /(tourism|heritage|museum|gallery|planetarium|zoo|aquarium|theme_park|water_park|amusement|viewpoint|monument|memorial|castle|fort|palace|ruins|archaeological|beach|waterfall|lake|mountain|peak|hill|island|national_park|nature_reserve|botanical_garden|leisure\.park|garden|place_of_worship|temple|church|basilica|cathedral|mosque|dargah|gurudwara|monastery|gompa|stupa|shrine|lighthouse|stepwell|baoli|observatory|historic)/i;

export function isNonTouristBusiness(
  name: string,
  rawCategories: string[] = [],
  wikiTitle?: string | null,
): boolean {
  const clean = name.trim();
  if (clean.length < 3) return true;
  if (NON_TOURIST_NAME_RE.test(clean)) return true;
  if (wikiTitle && WIKI_BANNED_TITLE_RE.test(wikiTitle.trim())) return true;
  if (rawCategories.length > 0) {
    const hasPositive = rawCategories.some((c) => POSITIVE_TOURIST_CATEGORY_RE.test(c));
    const hasBlocked = rawCategories.some(
      (c) => NON_TOURIST_CATEGORIES.has(c.toLowerCase()) || NON_TOURIST_CATEGORY_PREFIX_RE.test(c),
    );
    if (hasBlocked && !hasPositive) return true;
  }
  return false;
}

export function isCityBookWorthy(
  name: string,
  rawCategories: string[] = [],
  wikiTitle?: string | null,
): boolean {
  if (isNonTouristBusiness(name, rawCategories, wikiTitle)) return false;
  if (/\b(hotel|resort|lodge|inn|guest house|homestay|hostel|oyo|fabhotel|treebo|restaurant|cafe|bakery|bar|pub|lounge|brewery|dhaba|biryani|sweet stall|sweets|tiffin|mess)\b/i.test(name)) {
    return false;
  }
  if (rawCategories.length > 0) {
    const hasPositive = rawCategories.some((c) => POSITIVE_TOURIST_CATEGORY_RE.test(c));
    const onlyStayOrFood = rawCategories.every((c) => /^(accommodation|catering|commercial)/i.test(c));
    if (onlyStayOrFood && !hasPositive) return false;
  }
  return true;
}

export function dedupePlaceKey(name: string, cityName?: string): string {
  let cleaned = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  if (cityName) {
    const c = normalizeGeoText(cityName);
    if (c) cleaned = cleaned.replace(new RegExp(`,\\s*${c}\\b.*$`, "i"), "");
  }
  cleaned = cleaned
    .replace(/,\s*(india|tamil nadu|rajasthan|goa|kerala|karnataka|maharashtra|telangana|andhra pradesh|west bengal|gujarat|uttar pradesh|madhya pradesh|punjab|himachal pradesh|uttarakhand|ladakh|puducherry|pondicherry|odisha|assam|bihar|delhi).*$/i, "")
    .replace(/\b(the|shri|sri|st\.?)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return cleaned;
}

export interface DedupeCandidate {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  wikidataId?: string | null;
  wikiTitle?: string | null;
  score?: number;
}

/**
 * Removes duplicates by ID, Wikidata/Wikipedia ID, or normalized name within 1.5 km
 * (keeping whichever entry has the highest quality score).
 */
export function dedupePlaces<T extends DedupeCandidate>(items: T[], cityName?: string): T[] {
  const sorted = [...items].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const seenIds = new Set<string>();
  const seenWiki = new Set<string>();
  const kept: T[] = [];
  const keptByName = new Map<string, Array<{ lat: number | null; lng: number | null }>>();
  const keptCoords: Array<{ nameKey: string; lat: number; lng: number }> = [];

  for (const item of sorted) {
    if (seenIds.has(item.id)) continue;
    const wikiKey = item.wikidataId
      ? `wd:${item.wikidataId.toUpperCase()}`
      : item.wikiTitle
        ? `wp:${normalizeGeoText(item.wikiTitle)}`
        : null;
    if (wikiKey && seenWiki.has(wikiKey)) continue;

    const nameKey = dedupePlaceKey(item.name, cityName);
    if (nameKey) {
      const prevLocs = keptByName.get(nameKey) ?? [];
      const isDup = prevLocs.some((loc) => {
        if (item.lat === null || item.lng === null || loc.lat === null || loc.lng === null) {
          return true;
        }
        return haversineKm(loc.lat, loc.lng, item.lat, item.lng) <= 1.5;
      });
      if (isDup) continue;

      // Also catch close near-duplicates where one name contains the other within 250 m
      // (e.g. "Hawa Mahal" vs "Hawa Mahal Palace").
      if (item.lat !== null && item.lng !== null && nameKey.length >= 6) {
        const isContainedNearDup = keptCoords.some(
          (k) =>
            k.nameKey.length >= 6 &&
            (k.nameKey.includes(nameKey) || nameKey.includes(k.nameKey)) &&
            haversineKm(k.lat, k.lng, item.lat!, item.lng!) <= 0.25,
        );
        if (isContainedNearDup) continue;
      }

      prevLocs.push({ lat: item.lat, lng: item.lng });
      keptByName.set(nameKey, prevLocs);
      if (item.lat !== null && item.lng !== null) {
        keptCoords.push({ nameKey, lat: item.lat, lng: item.lng });
      }
    }

    seenIds.add(item.id);
    if (wikiKey) seenWiki.add(wikiKey);
    kept.push(item);
  }

  return kept;
}
