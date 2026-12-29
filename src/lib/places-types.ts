import type { Category } from "@/lib/data/types";

export type PlaceCategoryFilter =
  | "all"
  | "sights"
  | "food"
  | "nature"
  | "entertainment"
  | "shopping"
  | "worship"
  | "stay";

export const PLACE_CATEGORY_OPTIONS: Array<{
  value: PlaceCategoryFilter;
  label: string;
  geoapifyCategories: string;
}> = [
  {
    value: "all",
    label: "All places",
    geoapifyCategories:
      "tourism,entertainment,heritage,religion,natural,national_park,leisure.park,catering,commercial.shopping_mall,commercial.marketplace,accommodation",
  },
  {
    value: "sights",
    label: "Sights & heritage",
    geoapifyCategories: "tourism.sights,tourism.attraction,heritage",
  },
  {
    value: "worship",
    label: "Temples & worship",
    geoapifyCategories: "religion,tourism.sights.place_of_worship",
  },
  {
    value: "nature",
    label: "Nature & parks",
    geoapifyCategories: "natural,national_park,leisure.park",
  },
  {
    value: "food",
    label: "Food & cafés",
    geoapifyCategories: "catering",
  },
  {
    value: "entertainment",
    label: "Museums & fun",
    geoapifyCategories: "entertainment",
  },
  {
    value: "shopping",
    label: "Markets & malls",
    geoapifyCategories: "commercial.shopping_mall,commercial.marketplace",
  },
  {
    value: "stay",
    label: "Stays",
    geoapifyCategories: "accommodation",
  },
];

export type BoundaryMode = "place" | "rect" | "circle";

/** `[minLon, minLat, maxLon, maxLat]` */
export type BBox = [number, number, number, number];

export interface CityBoundary {
  name: string;
  state: string;
  lat: number;
  lng: number;
  placeId: string | null;
  bbox: BBox | null;
  boundaryMode: BoundaryMode;
  /** True when a real Geoapify polygon or trusted city bbox is available (else 15 km radius fallback is used). */
  hasBoundary?: boolean;
  /** 15 km when `hasBoundary` is false. */
  fallbackRadiusKm?: number;
}

export interface DiscoveredPlace {
  id: string;
  name: string;
  category: Category;
  rawCategories: string[];
  address: string | null;
  subtitle: string | null;
  lat: number;
  lng: number;
  indoor: boolean;
  website: string | null;
  /** Classified against the selected city boundary. */
  zone?: "in_city" | "nearby";
  /** Straight-line km outside the city boundary (0 when inside). */
  distanceKm?: number;
  /** Optional linked Wikidata/Wikipedia identifiers from OSM/Geoapify raw metadata. */
  wikidataId?: string | null;
  wikiTitle?: string | null;
}

export interface PlacesPageInfo {
  limit: number;
  offset: number;
  count: number;
  inCityCount?: number;
  nearbyCount?: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export interface PlacesPageResponse {
  places: DiscoveredPlace[];
  inCityPlaces?: DiscoveredPlace[];
  nearbyPlaces?: DiscoveredPlace[];
  page: PlacesPageInfo;
  boundary: CityBoundary;
  attribution: {
    geoapify: string;
    osm: string;
  };
}

export interface FlaggedSavedPlace {
  id: string;
  name: string;
  reason: string;
  distanceKm: number;
}

export interface CityResolveResponse {
  city: CityBoundary;
  attribution: {
    geoapify: string;
    osm: string;
  };
}

export interface CitySearchResponse {
  cities: CityBoundary[];
  attribution: {
    geoapify: string;
    osm: string;
  };
}

export const ATTRIBUTION_GEOAPIFY = {
  label: "Powered by Geoapify",
  href: "https://www.geoapify.com/",
};

export const ATTRIBUTION_OSM = {
  label: "© OpenStreetMap contributors",
  href: "https://www.openstreetmap.org/copyright",
};

export const ATTRIBUTION_OPENFREEMAP = {
  label: "OpenFreeMap",
  href: "https://openfreemap.org/",
};
