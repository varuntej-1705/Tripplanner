import { NextResponse } from "next/server";
import { z } from "zod";

/**
 * Routing proxy for OpenRouteService. The API key is read from the server-only
 * env var and never reaches the browser. If no key is configured the client
 * falls back to clearly-labelled straight-line estimates.
 *
 * POST /api/routes  { coordinates: [[lng, lat], [lng, lat]], mode: "foot" | "car" | "bike" }
 */

const bodySchema = z.object({
  mode: z.enum(["foot", "car", "bike"]),
  coordinates: z
    .array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]))
    .min(2)
    .max(10),
});

const PROFILES: Record<"foot" | "car" | "bike", string> = {
  foot: "foot-walking",
  car: "driving-car",
  bike: "cycling-regular",
};

interface CachedRoute {
  mode: "foot" | "car" | "bike";
  distanceM: number;
  durationS: number;
  geometry: { type: "LineString"; coordinates: [number, number][] };
  source: "ors";
}

const cache = new Map<string, CachedRoute>();
const CACHE_LIMIT = 250;

function cacheKey(mode: string, coords: [number, number][]): string {
  return `${mode}:${coords.map(([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(";")}`;
}

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json", message: "Send a JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_request", message: parsed.error.issues[0]?.message ?? "Invalid route request." },
      { status: 400 },
    );
  }

  const { coordinates, mode } = parsed.data;
  const apiKey = process.env.ORS_API_KEY;
  if (!apiKey || /your-ors/i.test(apiKey)) {
    return NextResponse.json(
      { error: "not_configured", message: "Routing isn’t configured on this server; the app will use straight-line estimates." },
      { status: 503 },
    );
  }

  const key = cacheKey(mode, coordinates);
  const cached = cache.get(key);
  if (cached) return NextResponse.json(cached, { headers: { "Cache-Control": "private, max-age=3600" } });

  try {
    const upstream = await fetch(`https://api.openrouteservice.org/v2/directions/${PROFILES[mode]}/geojson`, {
      method: "POST",
      headers: {
        Authorization: apiKey,
        "Content-Type": "application/json",
        Accept: "application/json, application/geo+json",
      },
      body: JSON.stringify({ coordinates, instructions: false }),
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });

    if (!upstream.ok) {
      const status = upstream.status === 429 ? 429 : 502;
      return NextResponse.json(
        {
          error: upstream.status === 429 ? "rate_limited" : "routing_failed",
          message: upstream.status === 429 ? "The routing service is busy right now." : "The routing service couldn’t find a route.",
        },
        { status },
      );
    }

    const data = (await upstream.json()) as {
      features?: Array<{
        properties?: { summary?: { distance?: number; duration?: number } };
        geometry?: { type?: string; coordinates?: [number, number][] };
      }>;
    };
    const feature = data.features?.[0];
    const summary = feature?.properties?.summary;
    const coords = feature?.geometry?.coordinates;
    if (!summary || typeof summary.distance !== "number" || typeof summary.duration !== "number" || !Array.isArray(coords) || coords.length < 2) {
      return NextResponse.json({ error: "routing_failed", message: "The routing service returned an unexpected response." }, { status: 502 });
    }

    const route: CachedRoute = {
      mode,
      distanceM: Math.round(summary.distance),
      durationS: Math.round(summary.duration),
      geometry: { type: "LineString", coordinates: coords },
      source: "ors",
    };
    if (cache.size >= CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, route);
    return NextResponse.json(route, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json(
      {
        error: timedOut ? "timeout" : "routing_failed",
        message: timedOut ? "The routing service took too long to answer." : "Couldn’t reach the routing service.",
      },
      { status: timedOut ? 504 : 502 },
    );
  }
}
