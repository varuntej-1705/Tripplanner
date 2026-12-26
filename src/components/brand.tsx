import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn("size-9 shrink-0", className)} aria-hidden focusable="false">
      <circle cx="19" cy="18.5" r="14.5" fill="var(--primary)" stroke="var(--foreground)" strokeWidth="2.2" />
      <path d="M19 9.5a9 9 0 0 1 8.4 12.2" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="2" strokeLinecap="round" />
      <path d="M13.2 19.2l4.2 4.3 8.3-9.4" fill="none" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M27.5 26.5l8.5 9.5" stroke="var(--foreground)" strokeWidth="6" strokeLinecap="round" />
      <path d="M27.5 26.5l8.5 9.5" stroke="var(--sky)" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M31.5 34.2l4.8-1.2M35 31.4l1.2 4.8" stroke="var(--foreground)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className={compact ? "size-7" : "size-9"} />
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            "font-display uppercase leading-[0.9] tracking-[0.04em]",
            compact ? "text-xl" : "text-2xl",
          )}
        >
          Quorum
        </span>
        {!compact ? (
          <span className="mt-1 font-mono text-[9px] font-medium uppercase tracking-[0.22em] text-muted-foreground">
            Trip collective
          </span>
        ) : null}
      </span>
    </span>
  );
}

/** Rubber-stamp style label. Slight rotation; optional slam animation. */
export function Stamp({
  children,
  className,
  tone = "persimmon",
  animate = false,
}: {
  children: React.ReactNode;
  className?: string;
  tone?: "persimmon" | "cobalt" | "lime" | "ink" | "destructive" | "muted";
  animate?: boolean;
}) {
  const tones: Record<string, string> = {
    persimmon: "text-primary",
    cobalt: "text-secondary",
    lime: "text-lime-foreground",
    ink: "text-foreground",
    destructive: "text-destructive",
    muted: "text-muted-foreground",
  };
  return (
    <span
      className={cn(
        "stamp -rotate-3 text-[11px]",
        tones[tone],
        animate && "animate-stamp",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Diagonal patterned ribbon that marks sample data wherever sample data appears. */
export function SampleRibbon({ className, label = "Sample data" }: { className?: string; label?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-sun px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-sun-foreground shadow-hard-xs",
        className,
      )}
      title="This is clearly labelled sample data stored in your browser. Nothing here is real."
    >
      <span aria-hidden className="stripes inline-block size-3 rounded-sm border border-line bg-card" />
      {label}
    </span>
  );
}

/** Section heading in the signage voice: eyebrow + display title. */
export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
  className,
  as: Heading = "h2",
}: {
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  as?: "h1" | "h2" | "h3";
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-3", className)}>
      <div className="min-w-0 space-y-1">
        {eyebrow ? <p className="eyebrow text-muted-foreground">{eyebrow}</p> : null}
        <Heading className="font-display text-2xl uppercase leading-[0.95] tracking-wide sm:text-3xl">{title}</Heading>
        {description ? <div className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</div> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}
