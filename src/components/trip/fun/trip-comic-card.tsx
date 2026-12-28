"use client";

import * as React from "react";
import { Download, Share2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cityThemeFor } from "@/lib/city-theme";
import { formatDateRange } from "@/lib/domain/time";
import { useBackend } from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

interface PanelDraft {
  caption: string;
  imageUrl: string | null;
  authorName: string;
  authorInitials: string;
  badgeColor: string;
}

const ACCENT_HEX: Record<string, string> = {
  persimmon: "#15803d",
  cobalt: "#7c3aed",
  lime: "#4ade80",
  sky: "#f472b6",
  sun: "#f59e0b",
  ink: "#18181b",
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

async function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Generates a downloadable comic strip PNG from shared trip photos, captions,
 * and member avatars — works with 0 photos too (creates a cast-based comic).
 */
export function TripComicCard() {
  const backend = useBackend();
  const { bundle, roster, profileOf } = useTrip();
  const { trip, recapPhotos, items } = bundle;
  const city = trip.destinationName.split(",")[0]?.trim() || trip.destinationName;
  const theme = React.useMemo(() => cityThemeFor(trip.destinationName), [trip.destinationName]);

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [layout, setLayout] = React.useState<"grid" | "strip">("grid");
  const [rendering, setRendering] = React.useState(false);
  const [photoUrls, setPhotoUrls] = React.useState<Record<string, string>>({});

  // Resolve real signed URLs for shared recap photos
  React.useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const next: Record<string, string> = {};
      for (const p of recapPhotos.slice(0, 4)) {
        try {
          const url = await backend.getRecapPhotoUrl(p.id);
          if (url) next[p.id] = url;
        } catch {
          /* skip inaccessible photo */
        }
      }
      if (!cancelled) setPhotoUrls(next);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [backend, recapPhotos]);

  const initialCaptions = React.useMemo(() => {
    const confirmed = items.filter((i) => i.status === "confirmed").slice(0, 4);
    return [0, 1, 2, 3].map((idx) => {
      const photo = recapPhotos[idx];
      if (photo?.caption?.trim()) return photo.caption.trim();
      const stop = confirmed[idx];
      if (stop?.title) return `Stop #${idx + 1}: ${stop.title}!`;
      const member = roster[idx % Math.max(1, roster.length)]?.profile;
      if (member) return `${member.displayName.split(" ")[0]} joined the crew in ${city}!`;
      return `Scene ${idx + 1} in ${city}`;
    });
  }, [recapPhotos, items, roster, city]);

  const [captions, setCaptions] = React.useState<string[]>(initialCaptions);

  const panels: PanelDraft[] = React.useMemo(() => {
    return [0, 1, 2, 3].map((idx) => {
      const photo = recapPhotos[idx];
      const memberId = photo?.uploadedBy ?? roster[idx % Math.max(1, roster.length)]?.profile.id;
      const author = memberId ? profileOf(memberId) : null;
      return {
        caption: captions[idx] ?? initialCaptions[idx] ?? `Scene ${idx + 1}`,
        imageUrl: photo ? photoUrls[photo.id] ?? null : null,
        authorName: author?.displayName.split(" ")[0] ?? "Crew",
        authorInitials: initialsOf(author?.displayName ?? "Crew"),
        badgeColor: ACCENT_HEX[author?.accent ?? "persimmon"] ?? "#15803d",
      };
    });
  }, [recapPhotos, photoUrls, roster, profileOf, captions, initialCaptions]);

  const renderComic = React.useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setRendering(true);
    try {
      const W = 1080;
      const H = layout === "grid" ? 1320 : 1820;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Archival comic paper background
      ctx.fillStyle = "#faf5e8";
      ctx.fillRect(0, 0, W, H);

      // Subtle halftone dots across paper margin
      ctx.fillStyle = "rgba(23,23,29,0.06)";
      for (let y = 18; y < H; y += 26) {
        for (let x = 18; x < W; x += 26) {
          ctx.beginPath();
          ctx.arc(x, y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Bold comic masthead
      const pad = 42;
      const headH = 148;
      drawRoundedRect(ctx, pad, pad, W - pad * 2, headH, 16);
      ctx.fillStyle = theme.accentHex;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = "#141418";
      ctx.stroke();

      ctx.fillStyle = "#141418";
      ctx.font = "900 58px Georgia, serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(trip.name.slice(0, 26), pad + 34, pad + 62);

      ctx.font = "700 22px ui-monospace, monospace";
      ctx.fillText(
        `${city.toUpperCase()}  ·  ${formatDateRange(trip.startDate, trip.endDate).toUpperCase()}  ·  ISSUE #01`,
        pad + 34,
        pad + 114,
      );

      // Load real photos (or null if none yet)
      const images = await Promise.all(
        panels.map((p) => (p.imageUrl ? loadImageSafe(p.imageUrl) : Promise.resolve(null))),
      );

      const startY = pad + headH + 28;
      const footH = 74;
      const areaH = H - startY - footH - pad;
      const gutter = 24;

      const boxes =
        layout === "grid"
          ? [0, 1, 2, 3].map((i) => {
              const col = i % 2;
              const row = Math.floor(i / 2);
              const bw = (W - pad * 2 - gutter) / 2;
              const bh = (areaH - gutter) / 2;
              return { x: pad + col * (bw + gutter), y: startY + row * (bh + gutter), w: bw, h: bh };
            })
          : [0, 1, 2, 3].map((i) => {
              const bw = W - pad * 2;
              const bh = (areaH - gutter * 3) / 4;
              return { x: pad, y: startY + i * (bh + gutter), w: bw, h: bh };
            });

      boxes.forEach((box, idx) => {
        const panel = panels[idx]!;
        const img = images[idx];

        ctx.save();
        drawRoundedRect(ctx, box.x, box.y, box.w, box.h, 14);
        ctx.fillStyle = idx % 2 === 0 ? "#ffffff" : "#fef9ec";
        ctx.fill();
        ctx.clip();

        if (img) {
          // Cover crop
          const ir = img.width / img.height;
          const br = box.w / box.h;
          let dw = box.w;
          let dh = box.h;
          let dx = box.x;
          let dy = box.y;
          if (ir > br) {
            dw = box.h * ir;
            dx = box.x - (dw - box.w) / 2;
          } else {
            dh = box.w / ir;
            dy = box.y - (dh - box.h) / 2;
          }
          ctx.drawImage(img, dx, dy, dw, dh);
        } else {
          // Clean illustrated avatar-panel backdrop
          const g = ctx.createLinearGradient(box.x, box.y, box.x + box.w, box.y + box.h);
          g.addColorStop(0, idx % 2 === 0 ? theme.accentHex : theme.secondaryHex);
          g.addColorStop(1, "#1e1e26");
          ctx.fillStyle = g;
          ctx.fillRect(box.x, box.y, box.w, box.h);

          // Cameo avatar circle
          const cx = box.x + box.w / 2;
          const cy = box.y + box.h / 2 - 22;
          ctx.beginPath();
          ctx.arc(cx, cy, layout === "grid" ? 56 : 46, 0, Math.PI * 2);
          ctx.fillStyle = panel.badgeColor;
          ctx.fill();
          ctx.lineWidth = 5;
          ctx.strokeStyle = "#141418";
          ctx.stroke();

          ctx.fillStyle = "#ffffff";
          ctx.font = layout === "grid" ? "800 38px system-ui, sans-serif" : "800 30px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(panel.authorInitials, cx, cy);
        }

        // Member corner badge
        const badgeX = box.x + 16;
        const badgeY = box.y + 16;
        drawRoundedRect(ctx, badgeX, badgeY, 136, 36, 18);
        ctx.fillStyle = "#141418";
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 16px ui-monospace, monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(`#${idx + 1} ${panel.authorName.slice(0, 10)}`, badgeX + 14, badgeY + 18);

        // Comic speech / caption box at bottom of panel
        const capH = layout === "grid" ? 96 : 80;
        const capY = box.y + box.h - capH - 14;
        drawRoundedRect(ctx, box.x + 14, capY, box.w - 28, capH, 10);
        ctx.fillStyle = "rgba(255, 250, 232, 0.96)";
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#141418";
        ctx.stroke();

        ctx.fillStyle = "#141418";
        ctx.font = layout === "grid" ? "700 22px system-ui, sans-serif" : "700 24px system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        const lines = wrapText(ctx, panel.caption, box.w - 64, 2);
        lines.forEach((ln, li) => {
          ctx.fillText(ln, box.x + 30, capY + 18 + li * 28);
        });

        ctx.restore();

        // Heavy comic ink panel border
        drawRoundedRect(ctx, box.x, box.y, box.w, box.h, 14);
        ctx.lineWidth = 6;
        ctx.strokeStyle = "#141418";
        ctx.stroke();
      });

      // Footer stamp
      ctx.fillStyle = "#141418";
      ctx.font = "700 20px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        `QUORUM TRIP COMIC  ·  ${city.toUpperCase()}  ·  ${roster.length} TRAVELLERS`,
        W / 2,
        H - pad - 18,
      );
    } finally {
      setRendering(false);
    }
  }, [layout, panels, theme.accentHex, theme.secondaryHex, trip.name, trip.startDate, trip.endDate, city, roster.length]);

  React.useEffect(() => {
    const t = window.setTimeout(() => void renderComic(), 120);
    return () => window.clearTimeout(t);
  }, [renderComic]);

  const toPngBlob = async (): Promise<Blob | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
  };

  const handleDownload = async () => {
    const blob = await toPngBlob();
    if (!blob) {
      toast.error("Couldn’t create the comic image.");
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${city.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-trip-comic.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast.success("Comic saved as PNG!");
  };

  const handleShare = async () => {
    const blob = await toPngBlob();
    if (!blob) return;
    const file = new File([blob], "trip-comic.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ title: `${trip.name} Comic`, files: [file] });
        return;
      } catch {
        /* fallback to download */
      }
    }
    await handleDownload();
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-sky text-sky-foreground">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <div>
            <h2 className="font-sans text-lg font-bold tracking-tight text-foreground">
              Trip comic
            </h2>
            <p className="text-xs text-muted-foreground">
              Turns your shared photos and crew avatars into a downloadable comic page.
            </p>
          </div>
        </div>

        <div className="flex rounded-xl border border-line/70 bg-muted/50 p-1">
          {(
            [
              { key: "grid", label: "4-panel" },
              { key: "strip", label: "Story strip" },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setLayout(item.key)}
              className={cn(
                "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                layout === item.key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live comic preview */}
      <div className="mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-line/70 bg-muted/40 shadow-hard-sm">
        <canvas ref={canvasRef} className="block h-auto w-full" aria-label="Trip comic preview" />
      </div>

      {/* Editable panel captions */}
      <div className="grid gap-2 sm:grid-cols-2">
        {[0, 1, 2, 3].map((idx) => (
          <Input
            key={idx}
            value={captions[idx] ?? ""}
            maxLength={80}
            aria-label={`Panel ${idx + 1} caption`}
            placeholder={`Panel ${idx + 1} caption`}
            onChange={(e) => {
              const val = e.target.value;
              setCaptions((prev) => {
                const next = [...prev];
                next[idx] = val;
                return next;
              });
            }}
            className="h-9 text-xs"
          />
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={rendering} onClick={() => void handleDownload()} className="flex-1 sm:flex-none">
          <Download className="size-4" aria-hidden /> Download PNG
        </Button>
        <Button type="button" variant="outline" disabled={rendering} onClick={() => void handleShare()}>
          <Share2 className="size-4" aria-hidden /> Share
        </Button>
      </div>
    </Card>
  );
}
