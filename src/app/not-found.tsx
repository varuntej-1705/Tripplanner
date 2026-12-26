import Link from "next/link";
import { Compass, MapPinOff, MoveLeft } from "lucide-react";
import { LogoMark } from "@/components/brand";

export default function NotFound() {
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center px-5 py-14">
      <div className="w-full max-w-xl text-center">
        <div className="relative mx-auto mb-6 flex w-fit items-center justify-center">
          <span aria-hidden className="absolute -left-16 -top-5 size-10 rotate-12 rounded-lg border-2 border-line bg-lime shadow-hard-xs" />
          <span aria-hidden className="absolute -right-14 -bottom-4 size-8 -rotate-6 rounded-full border-2 border-line bg-sky shadow-hard-xs" />
          <span aria-hidden className="absolute -right-20 top-0 hidden font-mono text-[10px] font-bold uppercase tracking-widest text-muted-foreground sm:block">
            Wrong turn
          </span>
          <LogoMark className="size-20 -rotate-6" />
        </div>
        <p className="eyebrow text-primary">Error 404 · off the map</p>
        <h1 className="mt-2 font-display text-5xl uppercase leading-[0.9] tracking-wide sm:text-6xl">
          This stop isn’t on the itinerary
        </h1>
        <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-muted-foreground">
          The page you’re looking for may have been moved, cancelled, or never scheduled in the first place. No hard feelings — even the best routes take a detour.
        </p>

        <div className="mx-auto mt-7 grid max-w-md grid-cols-2 gap-3 text-left">
          <div className="rounded-xl border-2 border-line bg-card px-4 py-3 shadow-hard-xs">
            <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <Compass className="size-3.5" aria-hidden /> Likely fix
            </p>
            <p className="mt-1 text-sm font-bold leading-snug">Head back to your trips list.</p>
          </div>
          <div className="rounded-xl border-2 border-line bg-card px-4 py-3 shadow-hard-xs">
            <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <MapPinOff className="size-3.5" aria-hidden /> Invite link?
            </p>
            <p className="mt-1 text-sm font-bold leading-snug">Ask the organiser for a fresh one.</p>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap justify-center gap-2.5">
          <Link
            href="/trips"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-line bg-primary px-5 text-sm font-bold text-primary-foreground shadow-hard transition-transform hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <MoveLeft className="size-4" aria-hidden /> Back to my trips
          </Link>
          <Link
            href="/"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-line bg-card px-5 text-sm font-bold text-card-foreground shadow-hard transition-transform hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            What is Quorum?
          </Link>
        </div>
      </div>
    </main>
  );
}
