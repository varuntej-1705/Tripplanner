import { NextRequest, NextResponse } from "next/server";

export interface PlacePhotoResult {
  url: string;
  author: string;
  license: string;
  sourceUrl: string;
  title: string;
}

function stripHtml(raw: string | undefined): string {
  if (!raw) return "";
  return raw.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Lightweight, key-free Wikimedia Commons lookup for real destination & place photos
 * with proper author + license attribution. Returns `{ photo: null }` gracefully when unavailable.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim();
  const city = req.nextUrl.searchParams.get("city")?.trim() ?? "";
  if (!q) {
    return NextResponse.json({ photo: null });
  }

  const queries = city && !q.toLowerCase().includes(city.toLowerCase()) ? [`${q} ${city}`, q, city] : [q];

  for (const term of queries) {
    try {
      const api = new URL("https://commons.wikimedia.org/w/api.php");
      api.searchParams.set("action", "query");
      api.searchParams.set("format", "json");
      api.searchParams.set("generator", "search");
      api.searchParams.set("gsrnamespace", "6"); // File: namespace
      api.searchParams.set("gsrlimit", "5");
      api.searchParams.set("gsrsearch", `${term} filetype:bitmap`);
      api.searchParams.set("prop", "imageinfo");
      api.searchParams.set("iiprop", "url|size|extmetadata|mime");
      api.searchParams.set("iiurlwidth", "960");

      const res = await fetch(api.toString(), {
        headers: { "User-Agent": "QuorumTripPlanner/1.0 (https://tripplanner-one-wheat.vercel.app)" },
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

      const pages = Object.values(data.query?.pages ?? {});
      const best = pages.find((p) => {
        const info = p.imageinfo?.[0];
        if (!info || !info.thumburl) return false;
        if (!info.mime || !/^image\/(jpeg|png|webp)$/i.test(info.mime)) return false;
        if ((info.width ?? 0) < 400 || (info.height ?? 0) < 280) return false;
        return !/logo|map|flag|icon|coat of arms|emblem/i.test(p.title ?? "");
      });

      if (best?.imageinfo?.[0]?.thumburl) {
        const info = best.imageinfo[0];
        const photo: PlacePhotoResult = {
          url: info.thumburl!,
          author: stripHtml(info.extmetadata?.Artist?.value).slice(0, 60) || "Wikimedia contributor",
          license: stripHtml(info.extmetadata?.LicenseShortName?.value).slice(0, 40) || "CC",
          sourceUrl: info.descriptionurl ?? "https://commons.wikimedia.org",
          title: (best.title ?? q).replace(/^File:/i, "").replace(/\.[^.]+$/, ""),
        };
        return NextResponse.json(
          { photo },
          { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } },
        );
      }
    } catch {
      continue;
    }
  }

  return NextResponse.json(
    { photo: null },
    { headers: { "Cache-Control": "public, s-maxage=3600" } },
  );
}
