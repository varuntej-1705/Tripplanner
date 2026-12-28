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
  category: Category | null;
  categoryLabel: string | null;
  lat: number | null;
  lng: number | null;
  address: string | null;
  openingHours: string | null;
}

export interface CityBookIndexResponse {
  city: string;
  state: string;
  coverPhoto: CityBookPhoto | null;
  entries: CityBookIndexEntry[];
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
