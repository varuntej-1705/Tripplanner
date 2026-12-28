import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { supabaseEnv } from "@/lib/supabase/env";
import {
  BUILTIN_RELEASES,
  mergeReleases,
  pickLatestRelease,
  type AppRelease,
  type VersionCheckResponse,
} from "@/lib/version";

export const dynamic = "force-dynamic";

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(process.cwd(), "package.json"), "utf8"),
    ) as { version?: string };
    return typeof pkg.version === "string" && pkg.version.trim() ? pkg.version.trim() : "1.0.0";
  } catch {
    return "1.0.0";
  }
}

function normalizeReleaseRow(row: Record<string, unknown>): AppRelease | null {
  const version = typeof row.version === "string" ? row.version.trim() : "";
  const title = typeof row.title === "string" ? row.title.trim() : "";
  const date = typeof row.date === "string" ? row.date.slice(0, 10) : "";
  if (!version || !title) return null;
  const changes = Array.isArray(row.changes)
    ? row.changes.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
  return {
    version,
    date: date || new Date().toISOString().slice(0, 10),
    title,
    changes,
    isMajor: Boolean(row.is_major),
    isRequired: Boolean(row.is_required),
  };
}

/**
 * Returns the deployed app version from `package.json` plus release history
 * from Supabase `public.app_releases` (read-only public RLS), falling back
 * gracefully to `BUILTIN_RELEASES` before migration 0017 is applied.
 */
export async function GET() {
  const deployedVersion = readPackageVersion();
  const env = supabaseEnv();
  let remote: AppRelease[] = [];
  let source: "supabase" | "builtin" = "builtin";

  if (env) {
    try {
      const supabase = createClient(env.url, env.key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await supabase
        .from("app_releases")
        .select("version, date, title, changes, is_major, is_required")
        .order("date", { ascending: false })
        .order("version", { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data) && data.length > 0) {
        remote = data
          .map((row) => normalizeReleaseRow(row as Record<string, unknown>))
          .filter((row): row is AppRelease => row !== null);
        if (remote.length > 0) {
          source = "supabase";
        }
      }
    } catch {
      /* Fall back cleanly to BUILTIN_RELEASES if Supabase is unavailable. */
    }
  }

  const releases = mergeReleases(remote, BUILTIN_RELEASES);
  const latest = pickLatestRelease(releases);
  const payload: VersionCheckResponse = {
    version: deployedVersion,
    releases,
    latest,
    source,
  };

  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    },
  });
}
