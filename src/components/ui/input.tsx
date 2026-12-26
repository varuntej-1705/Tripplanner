import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-11 w-full min-w-0 rounded-xl border border-line/80 bg-muted/55 px-3.5 py-2 text-base text-foreground transition-[border-color,background-color,box-shadow] duration-150 placeholder:text-muted-foreground/70 focus-visible:border-primary focus-visible:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-sm",
        "file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-1 file:font-mono file:text-xs file:font-semibold file:text-primary-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex min-h-24 w-full rounded-xl border border-line/80 bg-muted/55 px-3.5 py-2.5 text-base text-foreground transition-[border-color,background-color,box-shadow] duration-150 placeholder:text-muted-foreground/70 focus-visible:border-primary focus-visible:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      className={cn(
        "flex items-center gap-1.5 text-[13px] font-medium leading-tight text-foreground/90 select-none peer-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function FieldError({ id, children }: { id?: string; children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="flex items-start gap-1.5 text-[13px] font-medium text-destructive">
      <span aria-hidden className="mt-[3px] inline-block size-1.5 shrink-0 rounded-full bg-destructive" />
      <span>{children}</span>
    </p>
  );
}

export function FieldHint({ id, children }: { id?: string; children?: React.ReactNode }) {
  return (
    <p id={id} className="text-[13px] leading-snug text-muted-foreground">
      {children}
    </p>
  );
}
