"use client";

import Link from "next/link";
import { Check, CloudOff, House, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { LogoMark } from "@/components/brand";
import { useOnline } from "@/lib/hooks/provider";

export default function OfflinePage() {
  const online = useOnline();

  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center px-5 py-14">
      <div className="w-full max-w-lg text-center">
        <div className="relative mx-auto mb-6 flex w-fit items-center justify-center">
          <span aria-hidden className="absolute -left-16 top-0 size-9 -rotate-12 rounded-lg border-2 border-line bg-sky shadow-hard-xs" />
          <span aria-hidden className="absolute -right-14 -bottom-3 size-8 rotate-6 rounded-full border-2 border-line bg-sun shadow-hard-xs" />
          <span className="flex size-20 items-center justify-center rounded-2xl border-2 border-line bg-card shadow-hard">
            <LogoMark className="size-14" />
          </span>
        </div>
        <p className="eyebrow text-primary">Offline · no signal</p>
        <h1 className="mt-2 font-display text-5xl uppercase leading-[0.9] tracking-wide sm:text-6xl">
          {online ? "You’re back online" : "You’ve wandered off the grid"}
        </h1>
        <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-muted-foreground">
          {online
            ? "The connection is back. Reload to pick up where you left off."
            : "This page needs a connection the first time you open it. Your trip’s Today tab still works offline once you’ve visited it while online — Quorum saves a copy of today’s plan to this device automatically."}
        </p>

        <div className="mx-auto mt-6 grid max-w-md gap-2.5 text-left">
          <div className="flex items-start gap-3 rounded-xl border-2 border-line bg-card px-4 py-3 shadow-hard-xs">
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border-2 border-line bg-lime text-lime-foreground">
              <Check className="size-3.5" strokeWidth={3} aria-hidden />
            </span>
            <p className="text-sm leading-relaxed">
              <strong className="font-bold">Today’s plan is saved on this device.</strong> Open the Today tab of a trip you’ve visited while online to see the schedule, addresses, booking references and your personal energy notes without a signal.
            </p>
          </div>
          <div className="flex items-start gap-3 rounded-xl border-2 border-line bg-card px-4 py-3 shadow-hard-xs">
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border-2 border-line bg-muted text-muted-foreground">
              <CloudOff className="size-3.5" aria-hidden />
            </span>
            <p className="text-sm leading-relaxed">
              <strong className="font-bold">Changes wait for a signal.</strong> Voting, adding expenses and editing the plan need a connection. Map tiles and live weather aren’t stored for offline use.
            </p>
          </div>
        </div>

        {online ? (
          <p role="status" className="mt-5 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-success">
            <Wifi className="size-3.5" aria-hidden /> Connected — you can reload now
          </p>
        ) : (
          <p role="status" className="mt-5 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <WifiOff className="size-3.5" aria-hidden /> Waiting for a connection…
          </p>
        )}

        <div className="mt-7 flex flex-wrap justify-center gap-2.5">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-line bg-primary px-5 text-sm font-bold text-primary-foreground shadow-hard transition-transform hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <RefreshCw className="size-4" aria-hidden /> Reload
          </button>
          <Link
            href="/trips"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-line bg-card px-5 text-sm font-bold text-card-foreground shadow-hard transition-transform hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <House className="size-4" aria-hidden /> My trips
          </Link>
        </div>
      </div>
    </main>
  );
}
