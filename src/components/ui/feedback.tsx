import * as React from "react";
import { AlertTriangle, Info, Loader2, PartyPopper, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span role={label ? "status" : undefined} className="inline-flex items-center gap-2">
      <Loader2 className={cn("size-4 animate-spin", className)} aria-hidden />
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  tone = "default",
}: {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  tone?: "default" | "dashed";
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl px-5 py-10 text-center",
        tone === "dashed" && "border-2 border-dashed border-line/45 bg-muted/30",
        className,
      )}
    >
      {icon ? (
        <div
          aria-hidden
          className="flex size-14 -rotate-3 items-center justify-center rounded-2xl border-2 border-line bg-lime text-lime-foreground shadow-hard-sm [&_svg]:size-6"
        >
          {icon}
        </div>
      ) : null}
      <div className="max-w-sm space-y-1.5">
        <h3 className="font-display text-xl uppercase leading-tight tracking-wide">{title}</h3>
        {description ? <div className="text-sm leading-relaxed text-muted-foreground">{description}</div> : null}
      </div>
      {action ? <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

const alertTones = {
  info: { box: "bg-sky text-sky-foreground", Icon: Info },
  warning: { box: "bg-sun text-sun-foreground", Icon: AlertTriangle },
  error: { box: "bg-destructive text-destructive-foreground", Icon: XCircle },
  success: { box: "bg-lime text-lime-foreground", Icon: PartyPopper },
} as const;

export function InlineAlert({
  tone = "info",
  title,
  children,
  action,
  className,
  role,
}: {
  tone?: keyof typeof alertTones;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  role?: "alert" | "status";
}) {
  const { box, Icon } = alertTones[tone];
  return (
    <div
      role={role ?? (tone === "error" ? "alert" : "status")}
      className={cn(
        "flex items-start gap-3 rounded-xl border-2 border-line px-3.5 py-3 text-sm shadow-hard-xs",
        box,
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 space-y-0.5">
        {title ? <p className="font-bold leading-snug">{title}</p> : null}
        {children ? <div className="leading-relaxed opacity-95 [&_a]:underline [&_a]:underline-offset-2">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "Something went sideways",
  description = "That didn't load. Check your connection and try again.",
  onRetry,
  retryLabel = "Try again",
  className,
}: {
  title?: string;
  description?: React.ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-destructive/70 bg-destructive/5 px-5 py-10 text-center",
        className,
      )}
    >
      <div aria-hidden className="flex size-14 rotate-3 items-center justify-center rounded-2xl border-2 border-line bg-destructive text-destructive-foreground shadow-hard-sm">
        <XCircle className="size-6" />
      </div>
      <div className="max-w-sm space-y-1.5">
        <h3 className="font-display text-xl uppercase tracking-wide">{title}</h3>
        <div className="text-sm leading-relaxed text-muted-foreground">{description}</div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 inline-flex h-10 items-center justify-center rounded-xl border-2 border-line bg-card px-4 text-sm font-semibold shadow-hard-sm transition-transform hover:-translate-y-px active:translate-y-0.5 active:shadow-none"
        >
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}
