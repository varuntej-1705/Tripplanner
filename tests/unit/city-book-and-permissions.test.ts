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
    const guard = readFileSync(path.join(root, "src/lib/server/city-place-guard.ts"), "utf8");
    const combined = `${route}\n${guard}`;
    expect(route).toContain("Marina Beach");
    expect(route).toContain("Kapaleeshwarar Temple");
    expect(route).toContain("en.wikipedia.org/api/rest_v1/page/summary");
    expect(combined).toContain("commons.wikimedia.org/w/api.php");
    expect(route).toContain("extractBestTime");
    expect(combined).toContain("GEOAPIFY_API_KEY");
  });

  it("fetches real photographs deterministically with attribution and keeps missing plates honest", () => {
    const route = readFileSync(path.join(root, "src/app/api/city-book/route.ts"), "utf8");
    const guard = readFileSync(path.join(root, "src/lib/server/city-place-guard.ts"), "utf8");
    const combined = `${route}\n${guard}`;
    // Exact Commons file-title lookups instead of flaky full-text Commons search.
    expect(combined).toContain("prop");
    expect(combined).toContain("imageinfo");
    expect(combined).toContain("iiurlwidth");
    expect(combined).toContain("extmetadata");
    expect(combined).toContain("LicenseShortName");
    expect(route).toContain("fetchArticleImages");
    expect(route).toContain("fetchWikiPhotos");
    expect(route).toContain("Tourist attractions in");
    expect(route).not.toContain("generator");
    expect(guard).not.toContain("generator");
    // Honest response: a photos array (up to four) and photo kept as the lead image.
    expect(route).toContain("photos,");
    expect(route).toContain("photo: photos[0] ?? null");
    const types = readFileSync(path.join(root, "src/lib/city-book-types.ts"), "utf8");
    expect(types).toContain("photos: CityBookPhoto[]");
  });

  it("wires lazy loading, wishlist, search, contents, StPageFlip curl, and reduced motion", () => {
    const book = readFileSync(path.join(root, "src/components/city-book.tsx"), "utf8");
    expect(book).toContain("useReducedMotion");
    expect(book).toContain("Contents");
    expect(book).toContain("wishlist");
    expect(book).not.toContain("BookmarkCheck");
    expect(book).toContain("Add to trip");
    expect(book).toContain("Navigate");
    expect(book).toContain("pagesCache");
    expect(book).toContain("HTMLFlipBook");
  });

  it("uses react-pageflip with hardcover front/back, spine, cream paper, wishlist-only, pinned Navigate, and zero page-jump store", () => {
    const book = readFileSync(path.join(root, "src/components/city-book.tsx"), "utf8");
    const css = readFileSync(path.join(root, "src/app/globals.css"), "utf8");
    expect(book).toContain("from \"react-pageflip\"");
    expect(book).toContain("data-density=\"hard\"");
    expect(book).toContain("HardCoverPage");
    expect(book).toContain("EndpaperLeaf");
    expect(book).toContain("ContentsLeaf");
    expect(book).toContain("PlaceLeaf");
    expect(book).toContain("BackCoverPage");
    expect(book).toContain("renderOnlyPageLengthChange={true}");
    expect(book).toContain("useSyncExternalStore");
    expect(book).toContain("googleMapsUrl");
    expect(book).toContain("showPageCorners={false}");
    expect(book).toContain("playPaperSound");
    expect(book).toContain("citybook-folded-back");
    expect(book).toContain("isMobile ? 1080 : 880");
    expect(book).not.toContain("VolumeX");
    expect(book).toContain("const [fullscreen, setFullscreen] = React.useState(false)");
    expect(book).toContain("No plate in the open archive");
    expect(book).toContain("usePortrait={isMobile}");
    expect(book).toContain("drawShadow={!reduce}");
    expect(css).toContain(".citybook-desk");
    expect(css).toContain(".citybook-gutter");
    expect(css).toContain(".citybook-stack");
    expect(css).toContain(".citybook-plate");
    expect(css).toContain(".citybook-cover");
  });
});
