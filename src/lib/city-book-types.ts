import type { Category } from "@/lib/data/types";

export interface CityBookPhoto {
  url: string;
  author: string;
  license: string;
  sourceUrl: string;
}

export interface CityBookIndexEntry {
  id: string;
  name: string;
  wikiTitle: string | null;
  wikidataId?: string | null;
  category: Category | null;
  categoryLabel: string | null;
  lat: number | null;
  lng: number | null;
  address: string | null;
  openingHours: string | null;
  /** Strictly `"in_city"` (inside boundary / 15 km) or `"nearby"` (outside boundary, <= 50 km). */
  zone?: "in_city" | "nearby";
  distanceKm?: number;
}

export interface CityBookIndexResponse {
  city: string;
  state: string;
  coverPhoto: CityBookPhoto | null;
  entries: CityBookIndexEntry[];
  inCityEntries?: CityBookIndexEntry[];
  nearbyEntries?: CityBookIndexEntry[];
  boundary?: {
    hasBoundary: boolean;
    boundaryMode: "place" | "rect" | "circle";
    lat: number;
    lng: number;
    fallbackRadiusKm: number;
  };
  sources: {
    wikipedia: boolean;
    geoapify: boolean;
  };
}

export interface CityBookPageData {
  name: string;
  description: string | null;
  categoryLabel: string | null;
  bestTime: string | null;
  openingHours: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  /** Primary plate (first item of `photos`, kept for backwards compatibility). */
  photo: CityBookPhoto | null;
  /** Up to four verified Wikimedia Commons photographs for this place. */
  photos: CityBookPhoto[];
  wikiUrl: string | null;
  mapUrl: string | null;
  sourceLabel: string | null;
}
