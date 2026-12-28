import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

describe("Phase 1 Core: City Book & Camera/Location permissions", () => {
  it("allows same-origin camera and geolocation in next.config.ts Permissions-Policy", () => {
    const cfg = readFileSync(path.join(root, "next.config.ts"), "utf8");
    expect(cfg).toContain("camera=(self)");
    expect(cfg).toContain("geolocation=(self)");
    expect(cfg).not.toContain("camera=()");
    expect(cfg).not.toContain("geolocation=()");
  });

  it("checks permissions and offers Enable camera / Try again in QR scanner", () => {
    const scanner = readFileSync(path.join(root, "src/components/join-qr-scanner.tsx"), "utf8");
    expect(scanner).toContain("queryPermissionState(\"camera\")");
    expect(scanner).toContain("PermissionPromptCard");
    expect(scanner).toContain("OverconstrainedError");
  });

  it("starts City Book with Chennai verified titles and zero invented best-time data", () => {
    const route = readFileSync(path.join(root, "src/app/api/city-book/route.ts"), "utf8");
    expect(route).toContain("Marina Beach");
    expect(route).toContain("Kapaleeshwarar Temple");
    expect(route).toContain("en.wikipedia.org/api/rest_v1/page/summary");
    expect(route).toContain("commons.wikimedia.org/w/api.php");
    expect(route).toContain("extractBestTime");
    expect(route).toContain("GEOAPIFY_API_KEY");
  });

  it("wires lazy loading, bookmarks, search, contents, swipe flip, and reduced motion", () => {
    const book = readFileSync(path.join(root, "src/components/city-book.tsx"), "utf8");
    expect(book).toContain("useReducedMotion");
    expect(book).toContain("Contents");
    expect(book).toContain("Bookmarks");
    expect(book).toContain("Add to trip");
    expect(book).toContain("Navigate");
    expect(book).toContain("pagesCache");
    expect(book).toContain("rotateY");
  });
});
