"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, House, RefreshCw, RotateCcw } from "lucide-react";
import { LogoMark } from "@/components/brand";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => {
    // Surface the real error in the console for debugging; the UI stays calm and plain-spoken.
    console.error("Quorum hit an unexpected error:", error);
  }, [error]);

  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center px-5 py-14">
      <div className="w-full max-w-xl text-center">
        <div className="relative mx-auto mb-6 flex w-fit items-center justify-center">
          <span aria-hidden className="absolute -left-16 top-0 size-9 -rotate-12 rounded-lg border-2 border-line bg-sun shadow-hard-xs" />
          <span aria-hidden className="absolute -right-14 -bottom-3 size-8 rotate-6 rounded-full border-2 border-line bg-primary shadow-hard-xs" />
          <LogoMark className="size-20 rotate-3" />
        </div>
        <p className="eyebrow text-destructive">Something went sideways</p>
        <h1 className="mt-2 font-display text-5xl uppercase leading-[0.9] tracking-wide sm:text-6xl">
          Even the best plans hit a snag
        </h1>
        <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-muted-foreground">
          This part of the app didn’t load properly. Your trip data is safe. Try again — and if it keeps happening, head back to your trips or reload the page.
        </p>

        {error.digest ? (
          <p className="mx-auto mt-4 w-fit rounded-lg border-2 border-dashed border-line/30 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Reference · {error.digest}
          </p>
        ) : null}

        <div className="mt-8 flex flex-wrap justify-center gap-2.5">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-line bg-primary px-5 text-sm font-bold text-primary-foreground shadow-hard transition-transform hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <RefreshCw className="size-4" aria-hidden /> Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-line bg-card px-5 text-sm font-bold text-card-foreground shadow-hard transition-transform hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <RotateCcw className="size-4" aria-hidden /> Reload page
          </button>
          <Link
            href="/trips"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-line bg-card px-5 text-sm font-bold text-card-foreground shadow-hard transition-transform hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <House className="size-4" aria-hidden /> My trips
          </Link>
        </div>

        <p className="mx-auto mt-7 flex max-w-md items-start justify-center gap-2 text-left text-xs leading-relaxed text-muted-foreground">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            If you’re offline, reconnect first. Pages you visited before may still load from your browser’s cache, and today’s saved plan stays available in the Today tab.
          </span>
        </p>
      </div>
    </main>
  );
}
