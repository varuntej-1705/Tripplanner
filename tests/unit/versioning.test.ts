import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_RELEASES,
  compareSemver,
  isNewerVersion,
  majorReleaseToShow,
  mergeReleases,
  parseSemver,
} from "@/lib/version";

const root = process.cwd();

describe("App versioning & release notes", () => {
  it("parses and compares semantic versions accurately", () => {
    expect(parseSemver("1.0.0")).toEqual([1, 0, 0]);
    expect(parseSemver("v1.2.3")).toEqual([1, 2, 3]);
    expect(parseSemver("1.0")).toBeNull();

    expect(compareSemver("1.1.0", "1.0.0")).toBeGreaterThan(0);
    expect(compareSemver("1.1.1", "1.1.0")).toBeGreaterThan(0);
    expect(compareSemver("2.0.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0", "1.0.0")).toBe(0);

    expect(isNewerVersion("1.1.0", "1.0.0")).toBe(true);
    expect(isNewerVersion("1.0.0", "1.1.0")).toBe(false);
    expect(isNewerVersion("1.0.0", "1.0.0")).toBe(false);
  });

  it("merges remote releases newest-first and overrides matching versions", () => {
    const merged = mergeReleases(
      [
        {
          version: "2.0.0",
          date: "2027-01-05",
          title: "Feature drop",
          changes: ["Faster map"],
          isMajor: true,
          isRequired: false,
        },
        {
          version: "1.0.0",
          date: "2026-12-26",
          title: "Updated 1.0.0 notes",
          changes: ["Refined copy"],
          isMajor: true,
          isRequired: false,
        },
      ],
      BUILTIN_RELEASES,
    );

    expect(merged.length).toBeGreaterThanOrEqual(6);
    expect(merged[0]?.version).toBe("2.0.0");
    expect(merged.find((r) => r.version === "1.0.0")?.title).toBe("Updated 1.0.0 notes");
    expect(BUILTIN_RELEASES).toHaveLength(6);
    expect(BUILTIN_RELEASES[0]?.version).toBe("1.5.0");
  });

  it("shows a major release popup only once after upgrading", () => {
    const releases = mergeReleases([
      {
        version: "2.0.0",
        date: "2027-01-05",
        title: "Major refresh",
        changes: ["New flow"],
        isMajor: true,
        isRequired: false,
      },
      {
        version: "2.0.1",
        date: "2027-01-06",
        title: "Tiny fix",
        changes: ["Bug fix"],
        isMajor: false,
        isRequired: false,
      },
    ]);

    expect(majorReleaseToShow(releases, "2.0.0", null)).toBeNull();
    expect(majorReleaseToShow(releases, "2.0.0", "1.5.0")?.version).toBe("2.0.0");
    expect(majorReleaseToShow(releases, "2.0.0", "2.0.0")).toBeNull();
    expect(majorReleaseToShow(releases, "2.0.1", "2.0.0")).toBeNull();
    expect(majorReleaseToShow(releases, "1.5.0", "1.5.0")).toBeNull();
  });

  it("keeps package.json and twa-manifest.json synced at 1.0.0+", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
      version: string;
    };
    const twa = JSON.parse(readFileSync(path.join(root, "twa-manifest.json"), "utf8")) as {
      appVersionName: string;
      appVersionCode: number;
      packageId: string;
    };
    expect(parseSemver(pkg.version)).not.toBeNull();
    expect(twa.appVersionName).toBe(pkg.version);
    expect(twa.appVersionCode).toBeGreaterThanOrEqual(1);
    expect(twa.packageId).toBe("app.vercel.tripplanner_one_wheat.twa");
  });

  it("does not force skipWaiting() automatically inside SW install handler", () => {
    const sw = readFileSync(path.join(root, "public/sw.js"), "utf8");
    const installBlock = sw.slice(
      sw.indexOf('addEventListener("install"'),
      sw.indexOf('addEventListener("activate"'),
    );
    expect(installBlock).not.toContain("skipWaiting(");
    expect(sw).toContain('event.data.type === "SKIP_WAITING"');
  });

  it("ships valid assetlinks.json and read-only RLS migration 0017", () => {
    const links = JSON.parse(
      readFileSync(path.join(root, "public/.well-known/assetlinks.json"), "utf8"),
    ) as Array<{ target: { package_name: string } }>;
    expect(Array.isArray(links)).toBe(true);
    expect(links[0]?.target.package_name).toBe("app.vercel.tripplanner_one_wheat.twa");

    const sql = readFileSync(
      path.join(root, "supabase/migrations/0017-app-releases.sql"),
      "utf8",
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.app_releases");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.app_releases FROM anon, authenticated");
    expect(sql).toContain("GRANT SELECT ON public.app_releases TO anon, authenticated");
  });

  it("ignores Android signing keys in .gitignore", () => {
    const gitignore = readFileSync(path.join(root, ".gitignore"), "utf8");
    expect(gitignore).toContain("*.keystore");
    expect(gitignore).toContain("*.jks");
  });
});
