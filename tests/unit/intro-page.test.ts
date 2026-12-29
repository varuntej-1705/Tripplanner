import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

describe("Pre-login journey intro page", () => {
  it("always sends signed-out visitors to /intro and signed-in users to Landing", () => {
    const home = readFileSync(path.join(root, "src/app/page.tsx"), "utf8");
    expect(home).toContain("resolveSignedInTodayPath");
    expect(home).not.toContain("INTRO_SEEN_COOKIE");
    expect(home).toContain("return <Landing />");
    expect(home).toContain('redirect("/intro")');

    const introRoute = readFileSync(path.join(root, "src/app/intro/page.tsx"), "utf8");
    expect(introRoute).toContain("IntroJourney");
    expect(introRoute).toContain('params.about === "1"');
    expect(introRoute).toContain('redirect("/")');
  });

  it("includes About Quorum link in Settings and account menu", () => {
    const settings = readFileSync(path.join(root, "src/components/trip/settings-view.tsx"), "utf8");
    expect(settings).toContain('href="/intro?about=1"');
    expect(settings).toContain("About Quorum");

    const header = readFileSync(path.join(root, "src/components/app-header.tsx"), "utf8");
    expect(header).toContain('"/intro?about=1"');
    expect(header).toContain("About Quorum");
  });

  it("contains all required sections, tagline, CTAs, Skip button, reduced-motion, and real screenshots", () => {
    const journey = readFileSync(path.join(root, "src/components/intro/intro-journey.tsx"), "utf8");
    expect(journey).toContain("Plan together.");
    expect(journey).toContain("Travel your way.");
    expect(journey).toContain("Settle fairly.");
    expect(journey).toContain("Start a trip");
    expect(journey).toContain("Join with code");
    expect(journey).toContain("Skip");
    expect(journey).toContain("useReducedMotion");
    expect(journey).toContain("City Book");
    expect(journey).toContain("Plan B");
    expect(journey).toContain("Split & Regroup");
    expect(journey).toContain("Location sharing is optional");
    expect(journey).toContain("Never asks for UPI PINs");

    const rail = readFileSync(path.join(root, "src/components/intro/route-rail.tsx"), "utf8");
    expect(rail).toContain("ScenicRailTrack");
    expect(rail).toContain("useScroll");
    expect(rail).toContain("rail-track-idle");
    expect(rail).toContain("rail-track-active");
    expect(rail).toContain("data-rail-anchor");
    expect(rail).not.toContain("strokeDashoffset");
    expect(rail).not.toContain("getTotalLength");

    expect(journey).toContain("ScenicRailTrack");
    expect(journey).toContain('id="stop-00"');
    expect(journey).toContain('id="stop-how"');
    expect(journey).toContain('id="stop-privacy"');
    expect(journey).toContain("Chennai");
    expect(journey).toContain("Munnar");
    expect(journey).not.toMatch(/\b(Jaipur|Udaipur|Ladakh|Goa|Rajasthan)\b/i);

    for (const img of [
      "public/intro/shot-live-preview.webp",
      "public/intro/shot-create-trip.webp",
      "public/intro/shot-citybook-spread.webp",
      "public/intro/shot-citybook-cover.webp",
      "public/intro/shot-citybook-mobile.webp",
    ]) {
      expect(existsSync(path.join(root, img))).toBe(true);
    }
  });

  it("never introduces fake reviews, user counts, or star ratings", () => {
    const journey = readFileSync(path.join(root, "src/components/intro/intro-journey.tsx"), "utf8");
    expect(journey).not.toMatch(/\b(10,000\+|50,000\+|4\.9\s*stars?|testimonial|rated\s+4|happy\s+users)\b/i);
  });
});
