import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

// Load GEOAPIFY_API_KEY from .env.local without printing it
const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^(GEOAPIFY_API_KEY)=(.*)$/);
    if (match) {
      process.env[match[1]!] = match[2]!.trim().replace(/^["']|["']$/g, "");
    }
  }
}

import { GET as placesGET } from "../src/app/api/places/route";
import { GET as bookGET } from "../src/app/api/city-book/route";
import { classifyPlaceAgainstCity, isCityBookWorthy, isNonTouristBusiness, dedupePlaceKey } from "../src/lib/place-accuracy";
import { resolveCityGeoScope, getGeoapifyApiKey } from "../src/lib/server/city-place-guard";

const CITIES = [
  { city: "Chennai", state: "Tamil Nadu" },
  { city: "Madurai", state: "Tamil Nadu" },
  { city: "Jaipur", state: "Rajasthan" },
  { city: "Mysuru", state: "Karnataka" },
  { city: "Puducherry", state: "Puducherry" },
  { city: "Leh", state: "Ladakh" },
];

async function main() {
  const apiKey = getGeoapifyApiKey();
  if (!apiKey) {
    console.error("NO_KEY: GEOAPIFY_API_KEY not found in environment.");
    process.exit(2);
  }

  let failed = 0;
  console.log("=== LIVE 6-CITY ACCURACY REPORT ===");

  for (const target of CITIES) {
    const scope = await resolveCityGeoScope(target.city, target.state, apiKey);
    if (!scope) {
      console.error(`FAIL ${target.city}, ${target.state}: could not resolve city scope`);
      failed += 1;
      continue;
    }

    // 1. Top places (/api/places?category=sights)
    const pReq = new Request(
      `http://localhost/api/places?mode=places&city=${encodeURIComponent(target.city)}&state=${encodeURIComponent(target.state)}&category=sights&limit=30&offset=0`,
    );
    const pRes = await placesGET(pReq);
    const pJson = (await pRes.json()) as {
      inCityPlaces?: Array<{ id: string; name: string; lat: number; lng: number; rawCategories: string[]; zone?: string; distanceKm?: number }>;
      nearbyPlaces?: Array<{ id: string; name: string; lat: number; lng: number; rawCategories: string[]; zone?: string; distanceKm?: number }>;
      places?: Array<{ id: string; name: string; lat: number; lng: number; rawCategories: string[]; zone?: string; distanceKm?: number }>;
      message?: string;
    };

    if (!pRes.ok) {
      console.error(`FAIL ${target.city} /api/places:`, pRes.status, pJson.message);
      failed += 1;
      continue;
    }

    const pIn = pJson.inCityPlaces ?? [];
    const pNear = pJson.nearbyPlaces ?? [];
    const pViolations: string[] = [];

    for (const p of pIn) {
      const cls = classifyPlaceAgainstCity(p.lat, p.lng, scope);
      if (cls.zone !== "in_city") pViolations.push(`places.inCity leak: ${p.name} (${cls.zone}, ${cls.distanceKm} km)`);
      if (isNonTouristBusiness(p.name, p.rawCategories)) pViolations.push(`places.nonTourist: ${p.name}`);
    }
    for (const p of pNear) {
      const cls = classifyPlaceAgainstCity(p.lat, p.lng, scope);
      if (cls.zone !== "nearby" || cls.distanceKm > 50) pViolations.push(`places.nearby leak: ${p.name} (${cls.zone}, ${cls.distanceKm} km)`);
    }

    // 2. City Book (/api/city-book?mode=index)
    const bReq = new NextRequest(
      `http://localhost/api/city-book?mode=index&city=${encodeURIComponent(target.city)}&state=${encodeURIComponent(target.state)}`,
    );
    const bRes = await bookGET(bReq);
    const bJson = (await bRes.json()) as {
      inCityEntries?: Array<{ id: string; name: string; lat: number | null; lng: number | null; zone?: string; distanceKm?: number; wikiTitle: string | null }>;
      nearbyEntries?: Array<{ id: string; name: string; lat: number | null; lng: number | null; zone?: string; distanceKm?: number; wikiTitle: string | null }>;
      coverPhoto?: { url: string } | null;
    };

    const bIn = bJson.inCityEntries ?? [];
    const bNear = bJson.nearbyEntries ?? [];
    const bViolations: string[] = [];
    const seenNames = new Set<string>();

    for (const e of bIn) {
      if (e.lat === null || e.lng === null) {
        bViolations.push(`book.inCity missing coords: ${e.name}`);
        continue;
      }
      const cls = classifyPlaceAgainstCity(e.lat, e.lng, scope);
      if (cls.zone !== "in_city") bViolations.push(`book.inCity leak: ${e.name} (${cls.zone}, ${cls.distanceKm} km)`);
      if (!isCityBookWorthy(e.name, [], e.wikiTitle)) bViolations.push(`book.nonTourist: ${e.name}`);
      const dk = dedupePlaceKey(e.name, scope.name);
      if (dk && seenNames.has(dk)) bViolations.push(`book.dup: ${e.name}`);
      if (dk) seenNames.add(dk);
    }
    for (const e of bNear) {
      if (e.lat === null || e.lng === null) {
        bViolations.push(`book.nearby missing coords: ${e.name}`);
        continue;
      }
      const cls = classifyPlaceAgainstCity(e.lat, e.lng, scope);
      if (cls.zone !== "nearby" || cls.distanceKm > 50) bViolations.push(`book.nearby leak: ${e.name} (${cls.zone}, ${cls.distanceKm} km)`);
      if (!isCityBookWorthy(e.name, [], e.wikiTitle)) bViolations.push(`book.nearby.nonTourist: ${e.name}`);
    }

    const totalV = pViolations.length + bViolations.length;
    if (totalV > 0) failed += 1;

    console.log(
      `${totalV === 0 ? "PASS" : "FAIL"} ${target.city}, ${target.state} [mode=${scope.boundaryMode}, hasBoundary=${scope.hasBoundary}, polys=${scope.polygons?.length ?? 0}] | ` +
        `Places(Top): inCity=${pIn.length}, nearby=${pNear.length} | ` +
        `CityBook: inCity=${bIn.length}, nearby=${bNear.length}, cover=${bJson.coverPhoto ? "yes" : "no"}`,
    );
    if (totalV > 0) {
      for (const v of [...pViolations, ...bViolations]) console.error("   !", v);
    }
  }

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
