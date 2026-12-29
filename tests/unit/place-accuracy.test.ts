import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CITY_FALLBACK_RADIUS_KM,
  NEARBY_MAX_KM,
  cityNamesEquivalent,
  classifyPlaceAgainstCity,
  dedupePlaces,
  haversineKm,
  isCityBookWorthy,
  isNonTouristBusiness,
  isUsableCityBBox,
  statesEquivalent,
  type CityGeoScope,
} from "@/lib/place-accuracy";
import {
  flagSavedPlacesOutsideCity,
  guardAndSplitPlaces,
} from "@/lib/server/city-place-guard";

const root = process.cwd();

const SIX_CITIES: Array<{
  city: string;
  state: string;
  lat: number;
  lng: number;
  /** Real in-city landmark coords */
  inside: { name: string; lat: number; lng: number; wikiTitle: string };
  /** Real nearby spot outside city centre/box but <= 50 km away */
  nearby: { name: string; lat: number; lng: number };
  /** Real far-away spot from another city (> 50 km away, must NEVER pass) */
  wrongCity: { name: string; lat: number; lng: number };
}> = [
  {
    city: "Chennai",
    state: "Tamil Nadu",
    lat: 13.0827,
    lng: 80.2707,
    inside: { name: "Marina Beach", lat: 13.05, lng: 80.2824, wikiTitle: "Marina Beach" },
    nearby: { name: "Kovalam Beach", lat: 12.7897, lng: 80.2535 }, // ~33 km south
    wrongCity: { name: "Meenakshi Temple", lat: 9.9195, lng: 78.1193 }, // Madurai
  },
  {
    city: "Madurai",
    state: "Tamil Nadu",
    lat: 9.9252,
    lng: 78.1198,
    inside: { name: "Meenakshi Amman Temple", lat: 9.9195, lng: 78.1193, wikiTitle: "Meenakshi Temple" },
    nearby: { name: "Alagar Kovil", lat: 10.0743, lng: 78.2127 }, // ~19 km NE
    wrongCity: { name: "Marina Beach", lat: 13.05, lng: 80.2824 }, // Chennai
  },
  {
    city: "Jaipur",
    state: "Rajasthan",
    lat: 26.9124,
    lng: 75.7873,
    inside: { name: "Hawa Mahal", lat: 26.9239, lng: 75.8267, wikiTitle: "Hawa Mahal" },
    nearby: { name: "Sanganer / Samode Palace", lat: 27.2063, lng: 75.7924 }, // ~33 km N
    wrongCity: { name: "Mysore Palace", lat: 12.3052, lng: 76.6552 }, // Mysuru
  },
  {
    city: "Mysuru",
    state: "Karnataka",
    lat: 12.2958,
    lng: 76.6394,
    inside: { name: "Mysore Palace", lat: 12.3052, lng: 76.6552, wikiTitle: "Mysore Palace" },
    nearby: { name: "Brindavan Gardens", lat: 12.4212, lng: 76.5729 }, // ~16 km NW
    wrongCity: { name: "Hawa Mahal", lat: 26.9239, lng: 75.8267 }, // Jaipur
  },
  {
    city: "Puducherry",
    state: "Puducherry",
    lat: 11.9416,
    lng: 79.8083,
    inside: { name: "Promenade Beach", lat: 11.9338, lng: 79.8355, wikiTitle: "Promenade Beach" },
    nearby: { name: "Pichavaram / Marakkanam", lat: 12.1924, lng: 79.9462 }, // ~32 km N
    wrongCity: { name: "Shanti Stupa", lat: 34.1731, lng: 77.5646 }, // Leh
  },
  {
    city: "Leh",
    state: "Ladakh",
    lat: 34.1526,
    lng: 77.5771,
    inside: { name: "Shanti Stupa", lat: 34.1731, lng: 77.5646, wikiTitle: "Shanti Stupa, Ladakh" },
    nearby: { name: "Hemis Monastery", lat: 33.9125, lng: 77.7086 }, // ~29 km SE
    wrongCity: { name: "Promenade Beach", lat: 11.9338, lng: 79.8355 }, // Puducherry
  },
];

describe("Place accuracy rules (boundary, 15 km fallback, 50 km nearby, dedupe, non-tourist filter)", () => {
  it("enforces city boundary polygon, holes, 50 km nearby limit, and 15 km fallback for all six cities", () => {
    for (const c of SIX_CITIES) {
      // No polygon/bbox → 15 km fallback radius
      const fallbackScope: CityGeoScope = {
        name: c.city,
        state: c.state,
        lat: c.lat,
        lng: c.lng,
        placeId: null,
        bbox: null,
        boundaryMode: "circle",
        polygons: null,
        hasBoundary: false,
        fallbackRadiusKm: CITY_FALLBACK_RADIUS_KM,
      };

      const res = guardAndSplitPlaces(
        [
          { id: "in-1", name: c.inside.name, lat: c.inside.lat, lng: c.inside.lng, wikiTitle: c.inside.wikiTitle },
          { id: "in-dup", name: c.inside.name, lat: c.inside.lat + 0.002, lng: c.inside.lng + 0.002 },
          { id: "near-1", name: c.nearby.name, lat: c.nearby.lat, lng: c.nearby.lng },
          { id: "bad-city", name: c.wrongCity.name, lat: c.wrongCity.lat, lng: c.wrongCity.lng },
          { id: "biz-1", name: "HDFC Bank ATM", lat: c.lat, lng: c.lng, rawCategories: ["service.financial"] },
          { id: "hotel-1", name: "Grand Heritage Hotel", lat: c.lat, lng: c.lng, rawCategories: ["accommodation.hotel"] },
        ],
        fallbackScope,
        { cityBook: true },
      );

      expect(res.inCity.length).toBe(1);
      expect(res.inCity[0]!.name).toBe(c.inside.name);
      expect(res.inCity[0]!.distanceKm).toBe(0);

      expect(res.nearby.length).toBe(1);
      expect(res.nearby[0]!.name).toBe(c.nearby.name);
      expect(res.nearby[0]!.distanceKm).toBeGreaterThan(CITY_FALLBACK_RADIUS_KM);
      expect(res.nearby[0]!.distanceKm).toBeLessThanOrEqual(NEARBY_MAX_KM);

      expect(res.droppedOutside).toBe(1);
      expect(res.droppedNonTourist).toBe(2);

      // Flagging wrong saved trip places keeps them flagged with distance
      const flagged = flagSavedPlacesOutsideCity(
        [
          { id: "ok", name: c.inside.name, lat: c.inside.lat, lng: c.inside.lng },
          { id: "bad", name: c.wrongCity.name, lat: c.wrongCity.lat, lng: c.wrongCity.lng },
        ],
        fallbackScope,
      );
      expect(flagged.map((f) => f.id)).toEqual(["bad"]);
      expect(flagged[0]!.distanceKm).toBeGreaterThan(50);
    }
  });

  it("uses exact polygon point-in-polygon with holes when boundary exists", () => {
    const scope: CityGeoScope = {
      name: "DemoCity",
      state: "Tamil Nadu",
      lat: 13.0,
      lng: 80.0,
      placeId: "pid-1",
      bbox: [79.9, 12.9, 80.1, 13.1],
      boundaryMode: "place",
      hasBoundary: true,
      fallbackRadiusKm: 15,
      polygons: [
        [
          [
            [79.9, 12.9],
            [80.1, 12.9],
            [80.1, 13.1],
            [79.9, 13.1],
            [79.9, 12.9],
          ],
          // Hole right in the middle
          [
            [79.98, 12.98],
            [80.02, 12.98],
            [80.02, 13.02],
            [79.98, 13.02],
            [79.98, 12.98],
          ],
        ],
      ],
    };

    expect(classifyPlaceAgainstCity(13.05, 80.05, scope).zone).toBe("in_city");
    expect(classifyPlaceAgainstCity(13.0, 80.0, scope).zone).toBe("nearby"); // inside hole → outside boundary, < 50 km
    expect(classifyPlaceAgainstCity(13.3, 80.0, scope).zone).toBe("nearby"); // ~22 km north of edge
    expect(classifyPlaceAgainstCity(14.0, 80.0, scope).zone).toBe("outside"); // > 90 km north
  });

  it("rejects huge district/state bboxes so 15 km fallback protects accuracy", () => {
    expect(isUsableCityBBox([76.0, 33.0, 79.5, 35.5])).toBe(false); // Leh district spanning hundreds of km
    expect(isUsableCityBBox([77.52, 34.11, 77.64, 34.21])).toBe(true); // Leh town bbox
  });

  it("handles Indian city and state aliases cleanly", () => {
    expect(cityNamesEquivalent("Pondicherry", "Puducherry")).toBe(true);
    expect(cityNamesEquivalent("Mysore", "Mysuru")).toBe(true);
    expect(cityNamesEquivalent("Madras", "Chennai")).toBe(true);
    expect(cityNamesEquivalent("Chennai", "Madurai")).toBe(false);
    expect(statesEquivalent("Pondicherry", "Puducherry")).toBe(true);
    expect(statesEquivalent("Tamil Nadu", "Rajasthan")).toBe(false);
  });

  it("filters non-tourist businesses and deduplicates by Wikidata ID and nearby name", () => {
    expect(isNonTouristBusiness("State Bank of India")).toBe(true);
    expect(isNonTouristBusiness("Apollo Hospital")).toBe(true);
    expect(isNonTouristBusiness("Kapaleeshwarar Temple", ["religion.place_of_worship"])).toBe(false);
    expect(isCityBookWorthy("Saravana Bhavan Restaurant", ["catering.restaurant"])).toBe(false);
    expect(isCityBookWorthy("Marina Beach", ["natural.beach"])).toBe(true);

    const deduped = dedupePlaces(
      [
        { id: "a", name: "Hawa Mahal", lat: 26.9239, lng: 75.8267, wikidataId: "Q123", score: 10 },
        { id: "b", name: "Hawa Mahal Palace", lat: 26.924, lng: 75.8268, wikidataId: "Q123", score: 30 },
        { id: "c", name: "Hawa Mahal", lat: 26.9245, lng: 75.827, score: 5 },
      ],
      "Jaipur",
    );
    expect(deduped).toHaveLength(1);
    expect(deduped[0]!.id).toBe("b");
    expect(haversineKm(13.0827, 80.2707, 13.0827, 80.2707)).toBe(0);
  });

  it("wires the shared server guard, no-store cache headers, and removes name-only Commons search across all APIs", () => {
    const placesRoute = readFileSync(path.join(root, "src/app/api/places/route.ts"), "utf8");
    const bookRoute = readFileSync(path.join(root, "src/app/api/city-book/route.ts"), "utf8");
    const photoRoute = readFileSync(path.join(root, "src/app/api/place-photo/route.ts"), "utf8");

    for (const src of [placesRoute, bookRoute, photoRoute]) {
      expect(src).toContain("@/lib/server/city-place-guard");
      expect(src).toContain("no-store");
    }
    expect(placesRoute).toContain("guardAndSplitPlaces");
    expect(placesRoute).toContain("flagSavedPlacesOutsideCity");
    expect(bookRoute).toContain("guardAndSplitPlaces");
    expect(bookRoute).toContain("matchVerifiedWikiMeta");
    expect(photoRoute).toContain("matchVerifiedWikiMeta");
    expect(photoRoute).not.toContain("generator");
  });
});
