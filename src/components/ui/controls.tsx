"use client";

import * as React from "react";
import {
  Avatar as AvatarPrimitive,
  Checkbox as CheckboxPrimitive,
  Progress as ProgressPrimitive,
  RadioGroup as RadioGroupPrimitive,
  Separator as SeparatorPrimitive,
  Switch as SwitchPrimitive,
} from "radix-ui";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

/* ── Avatar ─────────────────────────────────────────────────────────────── */

const AVATAR_TONES: Record<string, string> = {
  persimmon: "bg-primary text-primary-foreground",
  cobalt: "bg-secondary text-secondary-foreground",
  lime: "bg-lime text-lime-foreground",
  sky: "bg-sky text-sky-foreground",
  sun: "bg-sun text-sun-foreground",
  ink: "bg-foreground text-background",
};

export function Avatar({
  name,
  tone = "persimmon",
  src,
  className,
  size = "default",
}: {
  name: string;
  tone?: string | null;
  src?: string | null;
  className?: string;
  size?: "xs" | "sm" | "default" | "lg" | "xl";
}) {
  const tones = Object.keys(AVATAR_TONES);
  const resolved = tone && AVATAR_TONES[tone] ? tone : tones[name.length % tones.length];
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const sizeClasses = {
    xs: "size-6 text-[10px] border-[1.5px]",
    sm: "size-8 text-[11px]",
    default: "size-10 text-xs",
    lg: "size-12 text-sm",
    xl: "size-16 text-base",
  }[size];
  return (
    <AvatarPrimitive.Root
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full border-2 border-line font-mono font-semibold tracking-tight",
        AVATAR_TONES[resolved],
        sizeClasses,
        className,
      )}
      title={name}
    >
      {src ? <AvatarPrimitive.Image src={src} alt="" className="size-full object-cover" /> : null}
      <AvatarPrimitive.Fallback delayMs={src ? 300 : 0} className="leading-none">
        {initials || "?"}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

/* ── Checkbox ───────────────────────────────────────────────────────────── */

export function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer size-5 shrink-0 rounded-md border-2 border-line bg-card shadow-hard-xs transition-[background-color,box-shadow,transform] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-lime data-[state=checked]:text-lime-foreground data-[state=indeterminate]:bg-lime data-[state=indeterminate]:text-lime-foreground",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
        {props.checked === "indeterminate" ? <Minus className="size-3.5" strokeWidth={3} /> : <Check className="size-3.5" strokeWidth={3.5} />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

/* ── Switch ─────────────────────────────────────────────────────────────── */

export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-line bg-muted shadow-hard-xs transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-lime",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-4 translate-x-0.5 rounded-full border-[1.5px] border-line bg-card transition-transform duration-150 data-[state=checked]:translate-x-[22px] data-[state=checked]:bg-foreground" />
    </SwitchPrimitive.Root>
  );
}

/* ── Radio group ────────────────────────────────────────────────────────── */

export const RadioGroup = RadioGroupPrimitive.Root;

export function RadioGroupItem({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      className={cn(
        "aspect-square size-5 shrink-0 rounded-full border-2 border-line bg-card shadow-hard-xs transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-lime",
        className,
      )}
      {...props}
    >
      <RadioGroupPrimitive.Indicator className="flex size-full items-center justify-center">
        <span className="size-2 rounded-full bg-foreground" />
      </RadioGroupPrimitive.Indicator>
    </RadioGroupPrimitive.Item>
  );
}

/* ── Progress ───────────────────────────────────────────────────────────── */

export function Progress({
  value,
  className,
  indicatorClassName,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & { indicatorClassName?: string }) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={value}
      className={cn("relative h-3 w-full overflow-hidden rounded-full border-2 border-line bg-card", className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className={cn("h-full rounded-full bg-primary transition-[width] duration-500 ease-out", indicatorClassName)}
        style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }}
      />
    </ProgressPrimitive.Root>
  );
}

/* ── Separator ──────────────────────────────────────────────────────────── */

export function Separator({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<typeof SeparatorPrimitive.Root>) {
  return (
    <SeparatorPrimitive.Root
      orientation={orientation}
      className={cn(
        "shrink-0 bg-line/15",
        orientation === "horizontal" ? "h-0.5 w-full" : "h-full w-0.5",
        className,
      )}
      {...props}
    />
  );
}
