"use client";

import * as React from "react";
import {
  BedDouble,
  Bike,
  Bus,
  Car,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Coffee,
  FerrisWheel,
  Footprints,
  Landmark,
  Mountain,
  PartyPopper,
  Plane,
  ReceiptText,
  Ship,
  Soup,
  Sparkles,
  Square,
  StickyNote,
  Sun,
  SunMedium,
  ThermometerSun,
  Ticket,
  TrainFront,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { Avatar } from "@/components/ui/controls";
import { bandForLoad, BAND_LABELS, type EnergyBand } from "@/lib/domain/energy";
import type { BookingKind, Category, EnergyProfile, ExpenseCategory, ItemKind, TravelLeg } from "@/lib/data/types";
import { cn } from "@/lib/utils";

/* ── Icons ───────────────────────────────────────────────────────────────── */

export function WeatherIcon({ code, className }: { code: number; className?: string }) {
  const cls = cn("size-4", className);
  if (code === 0) return <Sun className={cls} aria-hidden />;
  if (code === 1) return <SunMedium className={cls} aria-hidden />;
  if (code === 2) return <CloudSun className={cls} aria-hidden />;
  if (code === 3) return <Cloud className={cls} aria-hidden />;
  if (code === 45 || code === 48) return <CloudFog className={cls} aria-hidden />;
  if (code >= 51 && code <= 57) return <CloudDrizzle className={cls} aria-hidden />;
  if (code >= 61 && code <= 67) return <CloudRain className={cls} aria-hidden />;
  if (code >= 71 && code <= 77) return <CloudSnow className={cls} aria-hidden />;
  if (code >= 80 && code <= 82) return <CloudRain className={cls} aria-hidden />;
  if (code >= 85 && code <= 86) return <CloudSnow className={cls} aria-hidden />;
  if (code >= 95) return <CloudLightning className={cls} aria-hidden />;
  return <CloudSun className={cls} aria-hidden />;
}

const ITEM_KIND_ICONS: Record<ItemKind, LucideIcon> = {
  activity: Sparkles,
  food: Utensils,
  transport: Bus,
  stay: BedDouble,
  note: StickyNote,
};

export function ItemKindIcon({ kind, className }: { kind: ItemKind; className?: string }) {
  const Icon = ITEM_KIND_ICONS[kind] ?? Sparkles;
  return <Icon className={cn("size-4", className)} aria-hidden />;
}

const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  sight: Landmark,
  food: Soup,
  stay: BedDouble,
  transport: TrainFront,
  activity: FerrisWheel,
  nightlife: PartyPopper,
  nature: Mountain,
  other: Square,
};

export function CategoryIcon({ category, className }: { category: Category; className?: string }) {
  const Icon = CATEGORY_ICONS[category] ?? Square;
  return <Icon className={cn("size-4", className)} aria-hidden />;
}

const BOOKING_ICONS: Record<BookingKind, LucideIcon> = {
  flight: Plane,
  train: TrainFront,
  bus: Bus,
  ferry: Ship,
  stay: BedDouble,
  car: Car,
  restaurant: Utensils,
  ticket: Ticket,
  other: ReceiptText,
};

export function BookingIcon({ kind, className }: { kind: BookingKind; className?: string }) {
  const Icon = BOOKING_ICONS[kind] ?? Ticket;
  return <Icon className={cn("size-4", className)} aria-hidden />;
}

export const EXPENSE_CATEGORY_ICONS: Record<ExpenseCategory, LucideIcon> = {
  food: Utensils,
  transport: Bus,
  stay: BedDouble,
  activity: Ticket,
  shopping: ReceiptText,
  other: Coffee,
};

export const TRAVEL_MODE_ICONS: Record<TravelLeg["mode"], LucideIcon> = {
  foot: Footprints,
  car: Car,
  bike: Bike,
};

export const TRAVEL_MODE_LABELS: Record<TravelLeg["mode"], string> = {
  foot: "Walk",
  car: "Taxi / drive",
  bike: "Bike",
};

/* ── Energy meter ────────────────────────────────────────────────────────── */

export const ENERGY_BAND_CLASSES: Record<EnergyBand, { bg: string; text: string; label: string }> = {
  easy: { bg: "bg-lime", text: "text-lime-foreground", label: "Easy" },
  balanced: { bg: "bg-sky", text: "text-sky-foreground", label: "Balanced" },
  stretchy: { bg: "bg-sun", text: "text-sun-foreground", label: "Stretchy" },
  tiring: { bg: "bg-primary", text: "text-primary-foreground", label: "Tiring" },
};

export function EnergyMeter({
  load,
  profile = "moderate",
  className,
  showScale = true,
}: {
  load: number;
  profile?: EnergyProfile;
  className?: string;
  showScale?: boolean;
}) {
  const band = bandForLoad(load, profile);
  const tone = ENERGY_BAND_CLASSES[band];
  return (
    <div className={cn("space-y-2", className)}>
      <div
        role="meter"
        aria-label="Energy load"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={load}
        aria-valuetext={`${load} out of 100 — ${BAND_LABELS[band]}`}
        className="relative h-5 w-full overflow-hidden rounded-full border-2 border-line bg-card"
      >
        <div className="absolute inset-0 flex">
          <div className="h-full w-[35%] border-r-2 border-line/25 bg-lime/45" />
          <div className="h-full w-[25%] border-r-2 border-line/25 bg-sky/45" />
          <div className="h-full w-[20%] border-r-2 border-line/25 bg-sun/55" />
          <div className="h-full flex-1 bg-primary/45" />
        </div>
        <div
          className={cn("absolute inset-y-0 left-0 rounded-r-full border-r-2 border-line transition-[width] duration-500", tone.bg)}
          style={{ width: `${Math.max(4, Math.min(100, load))}%` }}
        />
        <span
          aria-hidden
          className="absolute top-0 h-full w-0.5 -translate-x-1/2 bg-foreground"
          style={{ left: `${Math.max(2, Math.min(98, load))}%` }}
        />
      </div>
      {showScale ? (
        <div className="flex justify-between font-mono text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span>0 · Easy</span>
          <span>Balanced</span>
          <span>Stretchy</span>
          <span>Tiring · 100</span>
        </div>
      ) : null}
    </div>
  );
}

export function EnergyBadge({ load, profile = "moderate", className }: { load: number; profile?: EnergyProfile; className?: string }) {
  const band = bandForLoad(load, profile);
  const tone = ENERGY_BAND_CLASSES[band];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border-2 border-line px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider shadow-hard-xs",
        tone.bg,
        tone.text,
        className,
      )}
      title={`Energy load ${load}/100 — ${BAND_LABELS[band]}`}
    >
      <ThermometerSun className="size-3" aria-hidden />
      {BAND_LABELS[band]} · {load}
    </span>
  );
}

/* ── Small building blocks ───────────────────────────────────────────────── */

export function MemberStack({
  users,
  size = "xs",
  max = 5,
  className,
}: {
  users: Array<{ displayName: string; accent?: string | null }>;
  size?: "xs" | "sm" | "default";
  max?: number;
  className?: string;
}) {
  const shown = users.slice(0, max);
  const rest = users.length - shown.length;
  return (
    <span className={cn("inline-flex items-center -space-x-1.5", className)}>
      {shown.map((u, i) => (
        <Avatar key={u.displayName + i} name={u.displayName} tone={u.accent} size={size} className="ring-2 ring-card" />
      ))}
      {rest > 0 ? (
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-full border-2 border-line bg-muted font-mono font-bold text-foreground ring-2 ring-card",
            size === "xs" ? "size-6 text-[9px]" : size === "sm" ? "size-8 text-[10px]" : "size-10 text-xs",
          )}
        >
          +{rest}
        </span>
      ) : null}
    </span>
  );
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
  size = "default",
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: React.ReactNode; icon?: LucideIcon; disabled?: boolean }>;
  ariaLabel: string;
  className?: string;
  size?: "sm" | "default";
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border-2 border-line bg-card p-1 shadow-hard-xs scrollbar-none",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const Icon = opt.icon;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={cn(
              "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border-2 px-3 font-mono font-semibold uppercase tracking-wider transition-colors focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45",
              size === "sm" ? "h-8 text-[11px]" : "h-9 text-xs",
              active
                ? "border-line bg-foreground text-background shadow-hard-xs"
                : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {Icon ? <Icon className="size-3.5" aria-hidden /> : null}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
