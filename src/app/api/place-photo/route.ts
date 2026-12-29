import { NextRequest, NextResponse } from "next/server";
import {
  fetchExactCommonsPhotos,
  getGeoapifyApiKey,
  matchVerifiedWikiMeta,
  resolveCityGeoScope,
} from "@/lib/server/city-place-guard";

export const dynamic = "force-dynamic";

export interface PlacePhotoResult {
  url: string;
  author: string;
  license: string;
  sourceUrl: string;
  title: string;
}

/**
 * Rule 5: Match photos strictly by Wikidata/Wikipedia ID and coordinates —
 * NEVER by name alone. When coordinates/ID are absent or disagree, returns
 * `{ photo: null }` honestly instead of showing a wrong place's photo.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  const city = req.nextUrl.searchParams.get("city")?.trim() ?? "";
  const state = req.nextUrl.searchParams.get("state")?.trim() ?? "";
  const wikidataId = req.nextUrl.searchParams.get("wikidata")?.trim() || null;
  const wikiTitle = req.nextUrl.searchParams.get("wikiTitle")?.trim() || null;
  const latRaw = req.nextUrl.searchParams.get("lat");
  const lngRaw = req.nextUrl.searchParams.get("lng");
  const lat = latRaw && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
  const lng = lngRaw && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;

  if (!q && !wikidataId && !wikiTitle) {
    return NextResponse.json({ photo: null }, { headers: { "Cache-Control": "no-store" } });
  }

  // Never match by name alone.
  if (!wikidataId && !wikiTitle && (lat === null || lng === null)) {
    return NextResponse.json({ photo: null }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const apiKey = getGeoapifyApiKey();
    const scope = apiKey && city ? await resolveCityGeoScope(city, state, apiKey) : null;

    const verified = await matchVerifiedWikiMeta({
      name: q || wikiTitle || "",
      lat,
      lng,
      wikidataId,
      wikiTitle,
      scope,
    });

    if (!verified) {
      return NextResponse.json({ photo: null }, { headers: { "Cache-Control": "no-store" } });
    }

    const candidates = [verified.commonsFileP18, verified.pageImage, ...verified.images].filter(
      (f): f is string => Boolean(f),
    );
    const photos = await fetchExactCommonsPhotos(candidates, 960, 1);
    const best = photos[0];
    if (!best) {
      return NextResponse.json({ photo: null }, { headers: { "Cache-Control": "no-store" } });
    }

    const photo: PlacePhotoResult = {
      url: best.url,
      author: best.author,
      license: best.license,
      sourceUrl: best.sourceUrl,
      title: verified.title,
    };

    return NextResponse.json({ photo }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ photo: null }, { headers: { "Cache-Control": "no-store" } });
  }
}
