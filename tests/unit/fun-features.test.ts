import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

describe("City Book full-page layout & Phase 4 Fun features", () => {
  it("renders City Book as a realistic StPageFlip clothbound book with wishlist and reduced motion", () => {
    const book = readFileSync(path.join(root, "src/components/city-book.tsx"), "utf8");
    expect(book).toContain("HTMLFlipBook");
    expect(book).toContain("wishlist");
    expect(book).toContain("useReducedMotion");
    expect(book).toContain("data-state=\"open\"");
    expect(book).toContain("Contents");
    expect(book).toContain("Add to trip");
    expect(book).toContain("Navigate");
  });

  it("includes Scratch to Reveal with accessible fallback and Add to trip", () => {
    const scratch = readFileSync(path.join(root, "src/components/trip/fun/scratch-to-reveal.tsx"), "utf8");
    expect(scratch).toContain("destination-out");
    expect(scratch).toContain("Reveal now");
    expect(scratch).toContain("Add to trip");
    expect(scratch).toContain("useReducedMotion");
  });

  it("includes 3D Flyover using MapLibre worker, OpenFreeMap, and reduced motion", () => {
    const fly = readFileSync(path.join(root, "src/components/trip/fun/flyover-dialog.tsx"), "utf8");
    expect(fly).toContain("maplibre-gl-worker.js");
    expect(fly).toContain("openfreemap");
    expect(fly).toContain("pitch: 58");
    expect(fly).toContain("useReducedMotion");
    expect(fly).toContain("/api/place-photo");
  });

  it("includes downloadable Trip Comic generator wired to getRecapPhotoUrl(photo.id)", () => {
    const comic = readFileSync(path.join(root, "src/components/trip/fun/trip-comic-card.tsx"), "utf8");
    expect(comic).toContain("getRecapPhotoUrl(p.id)");
    expect(comic).toContain("Download PNG");
    expect(comic).toContain("Share");
    expect(comic).toContain("4-panel");
  });
});
