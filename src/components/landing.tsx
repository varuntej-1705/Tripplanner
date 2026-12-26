"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CalendarDays,
  Check,
  CloudRain,
  Coins,
  EyeOff,
  Gauge,
  Handshake,
  Lightbulb,
  Lock,
  Map as MapIcon,
  ReceiptText,
  Route,
  Scale,
  ShieldCheck,
  Sparkles,
  Ticket,
  Users,
  Vote,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { AppHeader } from "@/components/app-header";
import { SampleRibbon, Stamp, Wordmark } from "@/components/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/controls";
import { backendKind } from "@/lib/data";

const FEATURES = [
  {
    icon: Users,
    title: "Trip rooms with roles",
    body: "One room per trip, invite links with expiry and use limits, and three clear roles: owner, planner, member. Everyone sees the same plan.",
    tint: "bg-sky text-sky-foreground",
  },
  {
    icon: CalendarDays,
    title: "A live shared itinerary",
    body: "Day-by-day plan from arrival to farewell. Drag to reorder, pin fixed bookings, flag indoor stops, and mark yourself in or out of any stop.",
    tint: "bg-lime text-lime-foreground",
  },
  {
    icon: Lightbulb,
    title: "Ideas the group actually votes on",
    body: "Anyone can pitch a place. Upvotes and downvotes rank the board; top ideas get scheduled in one tap.",
    tint: "bg-sun text-sun-foreground",
  },
  {
    icon: MapIcon,
    title: "Map, routes and travel times",
    body: "Every day on one map with numbered stops and per-day routes. Real walking and driving times when a route key is set, honest estimates when it isn’t.",
    tint: "bg-secondary text-secondary-foreground",
  },
  {
    icon: ReceiptText,
    title: "Expenses split the fair way",
    body: "Split equally, by exact amounts, or by shares — to the cent, in any currency. See who owes whom with at most one fewer payment than people.",
    tint: "bg-primary text-primary-foreground",
  },
  {
    icon: CloudRain,
    title: "Plan B when plans break",
    body: "Rain, closures, delays, or a day that’s simply too much. Plan B builds a revised day, shows its reasoning and evidence, and waits for the group’s vote.",
    tint: "bg-sky text-sky-foreground",
  },
  {
    icon: Scale,
    title: "A fairness meter",
    body: "Every scheduled stop is credited to whoever suggested it. Left-out members get a boost in idea sorting and Plan B ranking — never hidden vote changes.",
    tint: "bg-lime text-lime-foreground",
  },
  {
    icon: EyeOff,
    title: "Private budgets that stay private",
    body: "Set your own trip budget and get private alerts. Nobody else can see it — not other members, not the owner, and it never leaks into votes, Plan B or exports.",
    tint: "bg-foreground text-background",
  },
  {
    icon: Gauge,
    title: "Energy balance warnings",
    body: "Walking minutes, day length, start and end times and heat are weighed against each member’s pace, so the day fits the people, not just the map.",
    tint: "bg-sun text-sun-foreground",
  },
  {
    icon: Ticket,
    title: "Booking vault and offline Today",
    body: "Tickets, confirmations and PDFs in one vault, with private bookings only you can see. Today’s plan is saved on your device for when the signal drops.",
    tint: "bg-secondary text-secondary-foreground",
  },
  {
    icon: Sparkles,
    title: "An end-of-trip recap",
    body: "The route you actually took, the photos, the story, and where the money went — in a shareable, printable keepsake.",
    tint: "bg-primary text-primary-foreground",
  },
] as const;

const STEPS = [
  {
    n: "01",
    title: "It notices the problem",
    body: "A rainy window in the forecast for outdoor stops, a closed museum, a delayed train, or an energy load that’s over someone’s pace.",
    icon: CloudRain,
  },
  {
    n: "02",
    title: "It builds a better day",
    body: "Swap to an indoor idea the group rates highly (boosted ideas first), move a stop to a drier day, delay the start, or lighten the load — keeping fixed bookings fixed.",
    icon: Route,
  },
  {
    n: "03",
    title: "The group decides",
    body: "The proposal lists every change with its evidence. It only becomes the plan when enough members approve — a strict majority by default, up to 90% if you choose.",
    icon: Vote,
  },
];

function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.55, delay, ease: [0.2, 0.9, 0.25, 1.05] }}
    >
      {children}
    </motion.div>
  );
}

function TicketCollage() {
  const reduce = useReducedMotion();
  const float = (amp: number, duration: number, rotate: number) =>
    reduce
      ? {}
      : {
          animate: { y: [0, -amp, 0], rotate: [rotate, rotate + 1.2, rotate] },
          transition: { duration, repeat: Infinity, ease: "easeInOut" as const },
        };
  return (
    <div className="relative mx-auto w-full max-w-md lg:max-w-none" aria-hidden>
      {/* Day ticket stub */}
      <motion.div
        className="relative z-10 -rotate-2 rounded-3xl border-2 border-line bg-card p-5 shadow-hard-lg sm:p-6"
        {...float(7, 7, -2)}
      >
        <div className="flex items-start justify-between gap-3 border-b-2 border-dashed border-line/40 pb-3">
          <div>
            <p className="eyebrow text-muted-foreground">Admit · Group trip</p>
            <p className="mt-1 font-display text-3xl uppercase leading-none tracking-wide sm:text-4xl">Day 02 · Belém</p>
          </div>
          <span className="rounded-xl border-2 border-line bg-primary px-2.5 py-1 font-mono text-xs font-bold uppercase tracking-widest text-primary-foreground shadow-hard-xs">
            Today
          </span>
        </div>
        <ol className="mt-4 space-y-3">
          {[
            ["09:30", "Pastéis de Belém", "food", "bg-sun"],
            ["11:00", "Jerónimos Monastery", "activity", "bg-lime"],
            ["14:30", "MAAT", "activity", "bg-sky"],
            ["20:00", "Cervejaria Ramiro", "food", "bg-primary"],
          ].map(([time, title, kind, tint], i) => (
            <li key={title} className="flex items-center gap-3">
              <span className="w-11 shrink-0 font-mono text-xs font-semibold">{time}</span>
              <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg border-2 border-line font-mono text-xs font-bold text-foreground shadow-hard-xs ${tint}`}>
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold leading-tight">{title}</span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{kind}</span>
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-5 flex items-center justify-between gap-3 border-t-2 border-dashed border-line/40 pt-3">
          <div className="flex -space-x-2">
            {[
              ["Maya Okafor", "persimmon"],
              ["Sam Lindqvist", "cobalt"],
              ["Priya Raman", "lime"],
              ["Tomás Ferreira", "sky"],
              ["Jules Martin", "sun"],
            ].map(([name, tone]) => (
              <Avatar key={name} name={name} tone={tone} size="sm" className="ring-2 ring-card" />
            ))}
          </div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">5 travellers · 4 days</p>
        </div>
      </motion.div>

      {/* Plan B approval */}
      <motion.div
        className="absolute -right-2 -top-10 z-20 w-52 rotate-3 rounded-2xl border-2 border-line bg-lime p-3.5 text-lime-foreground shadow-hard sm:-right-6 sm:w-60"
        {...float(5, 6, 3)}
      >
        <div className="flex items-center gap-2">
          <CloudRain className="size-5" aria-hidden />
          <p className="eyebrow">Plan B · Rain</p>
        </div>
        <p className="mt-1.5 text-sm font-bold leading-snug">Swap 2 outdoor stops for indoor ideas.</p>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="stamp rotate-[-4deg] border-lime-foreground text-[10px] text-lime-foreground">Approved 3–1</span>
          <span className="font-mono text-[10px] font-semibold">needs 3 of 5</span>
        </div>
      </motion.div>

      {/* Settle-up card */}
      <motion.div
        className="absolute -bottom-16 -left-1 z-20 w-60 -rotate-3 rounded-2xl border-2 border-line bg-secondary p-3.5 text-secondary-foreground shadow-hard sm:-left-6 sm:w-64"
        {...float(6, 8, -3)}
      >
        <div className="flex items-center justify-between">
          <p className="eyebrow">Settle up · 3 payments</p>
          <Coins className="size-4" aria-hidden />
        </div>
        <div className="mt-2 space-y-1.5 font-mono text-xs font-semibold">
          <p className="flex justify-between gap-2"><span>Jules → Maya</span><span>€34.10</span></p>
          <p className="flex justify-between gap-2"><span>Priya → Sam</span><span>€18.50</span></p>
          <p className="flex justify-between gap-2"><span>Tomás → Maya</span><span>€9.00</span></p>
        </div>
        <p className="mt-2 flex items-center gap-1 text-[11px] font-medium opacity-90">
          <BadgeCheck className="size-3.5" aria-hidden /> Every cent accounted for
        </p>
      </motion.div>
    </div>
  );
}

export function Landing() {
  const sample = backendKind() === "sample";
  const demoHref = sample ? "/trips/trip-lisbon-demo" : "/trips";
  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <AppHeader className="border-b-0 bg-transparent backdrop-blur-none supports-[backdrop-filter]:bg-transparent">
        <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
          <Link href="/trips">My trips</Link>
        </Button>
        <Button asChild size="sm" className="hidden sm:inline-flex">
          <Link href="/trips/new">Start a trip</Link>
        </Button>
      </AppHeader>

      <main id="main">
        {/* ── Hero ─────────────────────────────────────────────────────── */}
        <section className="relative">
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
            <div className="halftone-soft absolute -left-24 top-10 size-80 rounded-full opacity-60" />
            <div className="absolute -right-32 top-24 size-[28rem] rotate-12 rounded-[4rem] border-2 border-line/10 bg-lime/40" />
            <div className="absolute bottom-10 left-1/3 h-40 w-40 -rotate-12 rounded-3xl border-2 border-line/10 bg-sky/40" />
          </div>
          <div className="mx-auto grid w-full max-w-6xl gap-12 px-4 pb-24 pt-6 sm:px-6 lg:grid-cols-[1.08fr_0.92fr] lg:items-center lg:gap-10 lg:pb-32 lg:pt-14">
            <div>
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45 }}
                className="flex flex-wrap items-center gap-2"
              >
                <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-card px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider shadow-hard-xs">
                  <Handshake className="size-3.5 text-primary" aria-hidden /> Group trip planner
                </span>
                {sample ? <SampleRibbon label="Sample mode · no sign-up" /> : null}
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 22 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.05, ease: [0.2, 0.9, 0.25, 1.05] }}
                className="mt-5 font-display text-[clamp(3.1rem,9vw,6.4rem)] uppercase leading-[0.86] tracking-[0.01em] text-balance"
              >
                Plan together.
                <br />
                <span className="relative inline-block">
                  <span className="relative z-10">Split fairly.</span>
                  <span aria-hidden className="absolute inset-x-[-0.04em] bottom-[0.08em] -z-0 h-[0.28em] -rotate-1 bg-lime" />
                </span>
                <br />
                <span className="text-primary">Bend, don’t break.</span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.15 }}
                className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg"
              >
                Quorum is where your group’s trip lives: one shared day-by-day plan, ideas everyone votes on, expenses split to the cent, private budgets that stay private — and a{" "}
                <strong className="font-bold text-foreground">Plan B engine</strong> that rebuilds the day when the weather, a closure or a late train has other ideas. It never changes the plan without the group’s say-so.
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.25 }}
                className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center"
              >
                <Button asChild size="lg" className="text-base">
                  <Link href={demoHref}>
                    {sample ? "Open the sample trip" : "Go to my trips"} <ArrowRight aria-hidden />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="text-base">
                  <Link href="/trips/new">Start a trip</Link>
                </Button>
              </motion.div>
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.4 }}
                className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground"
              >
                <span className="inline-flex items-center gap-1.5"><Check className="size-3.5 text-success" aria-hidden /> No account needed in sample mode</span>
                <span className="inline-flex items-center gap-1.5"><Check className="size-3.5 text-success" aria-hidden /> Works offline on the day</span>
              </motion.p>
            </div>

            <motion.div
              initial={{ opacity: 0, scale: 0.94, rotate: 1.5 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              transition={{ duration: 0.7, delay: 0.2, ease: [0.2, 0.9, 0.25, 1.05] }}
              className="relative mt-8 px-2 pb-20 pt-12 sm:px-8 lg:mt-0 lg:px-4 lg:pb-24"
            >
              <div aria-hidden className="absolute inset-x-6 inset-y-6 -z-10 rounded-[2.5rem] border-2 border-line bg-lime/70 shadow-hard-lg sm:inset-x-12" />
              <TicketCollage />
            </motion.div>
          </div>
        </section>

        {/* ── Marquee ──────────────────────────────────────────────────── */}
        <div className="overflow-hidden border-y-2 border-line bg-foreground py-3 text-background" aria-hidden>
          <div className="marquee-track flex w-max items-center gap-8 whitespace-nowrap font-display text-xl uppercase tracking-wider sm:text-2xl">
            {Array.from({ length: 2 }).map((_, dup) => (
              <React.Fragment key={dup}>
                {["Vote on ideas", "Split to the cent", "Private budgets", "Plan B for rain", "Fairness meter", "Energy balance", "Offline today", "Booking vault", "Trip recap", "Minimal settle-up"].map((word) => (
                  <span key={word} className="inline-flex items-center gap-8">
                    {word}
                    <span className="inline-block size-2.5 rotate-45 bg-primary" />
                  </span>
                ))}
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* ── Features ─────────────────────────────────────────────────── */}
        <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <Reveal className="max-w-3xl">
            <p className="eyebrow text-primary">Everything the group chat gets wrong</p>
            <h2 className="mt-2 font-display text-4xl uppercase leading-[0.92] tracking-wide sm:text-5xl">
              Eleven ways Quorum holds the group together
            </h2>
            <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
              Not a bundle of travel widgets — one shared plan where every decision, euro and detour stays connected to the people it affects.
            </p>
          </Reveal>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f, i) => {
              const Icon = f.icon;
              const wide = i === 0 || i === 5;
              return (
                <Reveal key={f.title} delay={Math.min(i, 5) * 0.04} className={wide ? "sm:col-span-2 lg:col-span-1" : ""}>
                  <article className="group flex h-full flex-col rounded-2xl border-2 border-line bg-card p-5 shadow-hard transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard-lg sm:p-6">
                    <div className="flex items-start justify-between gap-3">
                      <span className={`flex size-12 -rotate-2 items-center justify-center rounded-2xl border-2 border-line shadow-hard-xs transition-transform group-hover:rotate-3 ${f.tint}`}>
                        <Icon className="size-5" aria-hidden />
                      </span>
                      <span className="font-mono text-xs font-semibold text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                    </div>
                    <h3 className="mt-4 text-lg font-extrabold leading-tight tracking-tight">{f.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
                  </article>
                </Reveal>
              );
            })}
          </div>
        </section>

        {/* ── Plan B ───────────────────────────────────────────────────── */}
        <section className="relative border-y-2 border-line bg-foreground py-20 text-background lg:py-28">
          <div aria-hidden className="halftone absolute inset-0 opacity-[0.07]" />
          <div className="relative mx-auto w-full max-w-6xl px-4 sm:px-6">
            <Reveal className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div className="max-w-2xl">
                <p className="eyebrow text-lime">Plan B engine</p>
                <h2 className="mt-2 font-display text-4xl uppercase leading-[0.92] tracking-wide sm:text-5xl">
                  When plans go wrong, the group bends — together
                </h2>
              </div>
              <p className="max-w-sm text-sm leading-relaxed text-background/75">
                No black-box AI. A transparent, rule-based engine shows its evidence and lets the group decide. Fixed bookings and timed tickets stay put.
              </p>
            </Reveal>

            <div className="mt-12 grid gap-5 md:grid-cols-3">
              {STEPS.map((s, i) => {
                const Icon = s.icon;
                return (
                  <Reveal key={s.n} delay={i * 0.08}>
                    <div className="relative flex h-full flex-col rounded-2xl border-2 border-background/25 bg-background/[0.06] p-6">
                      <div className="flex items-center justify-between">
                        <span className="flex size-12 items-center justify-center rounded-2xl border-2 border-line bg-lime text-lime-foreground shadow-hard-sm">
                          <Icon className="size-5" aria-hidden />
                        </span>
                        <span className="font-display text-5xl leading-none text-background/20">{s.n}</span>
                      </div>
                      <h3 className="mt-5 text-xl font-extrabold tracking-tight">{s.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-background/75">{s.body}</p>
                    </div>
                  </Reveal>
                );
              })}
            </div>

            <Reveal delay={0.1} className="mt-8">
              <div className="grid gap-0 overflow-hidden rounded-3xl border-2 border-background/30 md:grid-cols-[1.15fr_0.85fr]">
                <div className="bg-background p-6 text-foreground sm:p-8">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="sky"><CloudRain aria-hidden /> Rain · Day 3</Badge>
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Sample proposal · needs 3 of 5 approvals</span>
                  </div>
                  <h3 className="mt-3 font-display text-2xl uppercase leading-tight tracking-wide sm:text-3xl">
                    Swap soggy viewpoints for indoor ideas, keep dinner and fado
                  </h3>
                  <ul className="mt-4 space-y-2.5 text-sm">
                    {[
                      "Cancel Miradouro da Graça — 78% chance of rain 12:00–18:00 (sample forecast).",
                      "Cancel São Vicente de Fora terrace — exposed, 78% chance of rain in its window.",
                      "Add Museu Nacional do Azulejo — the group’s highest-rated indoor idea (score +5), boosted for Jules.",
                      "Keep Fado dinner in Mouraria — fixed booking at 20:00 stays untouched.",
                    ].map((line) => (
                      <li key={line} className="flex gap-2.5">
                        <span aria-hidden className="mt-1.5 inline-block size-2 shrink-0 rotate-45 bg-primary" />
                        <span className="leading-relaxed text-muted-foreground">{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex flex-col justify-between gap-6 bg-lime p-6 text-lime-foreground sm:p-8">
                  <div>
                    <p className="eyebrow">The group’s call</p>
                    <div className="mt-3 flex items-center gap-2">
                      <Avatar name="Maya Okafor" tone="persimmon" size="sm" />
                      <Avatar name="Tomás Ferreira" tone="sky" size="sm" />
                      <span className="flex size-8 items-center justify-center rounded-full border-2 border-dashed border-lime-foreground/70 font-mono text-[11px] font-bold">1</span>
                      <span className="ml-1 font-mono text-xs font-semibold">2 approve · 1 reject</span>
                    </div>
                    <div className="mt-4 h-3 overflow-hidden rounded-full border-2 border-line bg-card">
                      <div className="h-full w-[60%] rounded-full bg-primary" />
                    </div>
                    <p className="mt-2 text-xs font-semibold">1 more approval and it applies</p>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="stamp rotate-[-5deg] border-lime-foreground text-xs">Vote first. Apply after.</span>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ── Money & privacy ──────────────────────────────────────────── */}
        <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <div className="grid gap-5 lg:grid-cols-2">
            <Reveal>
              <article className="flex h-full flex-col rounded-3xl border-2 border-line bg-card p-6 shadow-hard-lg sm:p-8">
                <span className="flex size-12 -rotate-2 items-center justify-center rounded-2xl border-2 border-line bg-secondary text-secondary-foreground shadow-hard-xs">
                  <Coins className="size-5" aria-hidden />
                </span>
                <h2 className="mt-5 font-display text-3xl uppercase leading-none tracking-wide sm:text-4xl">Fair splits, settled in fewer payments</h2>
                <p className="mt-3 leading-relaxed text-muted-foreground">
                  Every expense is tied to who actually joined in — so the four who went to the castle don’t split it with the one who skipped it. Leftover cents rotate deterministically, so nobody quietly pays the rounding every time.
                </p>
                <ul className="mt-5 grid gap-2.5 text-sm">
                  {[
                    ["Equal, exact or weighted shares", "Pick who joined in, enter receipts to the cent, or weight by what each person had."],
                    ["Greedy settle-up", "Five people, never more than four payments. Settlements you record update balances immediately."],
                    ["Clear ledger for the group", "Everyone sees totals and who owes whom. That’s what makes settling up easy."],
                  ].map(([t, d]) => (
                    <li key={t} className="flex gap-3 rounded-xl border-2 border-line/15 bg-muted/40 p-3">
                      <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                      <span><strong className="font-bold">{t}.</strong> <span className="text-muted-foreground">{d}</span></span>
                    </li>
                  ))}
                </ul>
              </article>
            </Reveal>
            <Reveal delay={0.08}>
              <article className="relative flex h-full flex-col overflow-hidden rounded-3xl border-2 border-line bg-foreground p-6 text-background shadow-hard-lg sm:p-8">
                <div aria-hidden className="halftone absolute inset-0 opacity-[0.08]" />
                <div className="relative flex h-full flex-col">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex size-12 rotate-2 items-center justify-center rounded-2xl border-2 border-line bg-sun text-sun-foreground shadow-hard-sm">
                      <Lock className="size-5" aria-hidden />
                    </span>
                    <Stamp tone="lime" className="text-xs">Private by design</Stamp>
                  </div>
                  <h2 className="mt-5 font-display text-3xl uppercase leading-none tracking-wide sm:text-4xl">Your budget is yours alone</h2>
                  <p className="mt-3 leading-relaxed text-background/75">
                    Tell Quorum what you can spend and it quietly tracks your share of the trip against it, alerting you before you overshoot. Here’s what that means in practice:
                  </p>
                  <ul className="mt-5 space-y-2.5 text-sm">
                    {[
                      "Stored in a separate, non-public part of the database, readable only by you.",
                      "Never included in what other members’ apps load — owners and planners included.",
                      "Never used in Plan B suggestions, fairness, voting, activity feeds or exports.",
                      "Trip totals stay shared so the group can settle up; only your limit is private.",
                    ].map((line) => (
                      <li key={line} className="flex gap-2.5">
                        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-lime" aria-hidden />
                        <span className="leading-relaxed text-background/85">{line}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-6 rounded-2xl border-2 border-background/25 bg-background/[0.06] p-4">
                    <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider">
                      <span>Your budget · only you see this</span>
                      <span className="text-lime">68%</span>
                    </div>
                    <div className="mt-2.5 h-3 overflow-hidden rounded-full border-2 border-background/40 bg-background/10">
                      <div className="h-full w-[68%] rounded-full bg-sun" />
                    </div>
                    <p className="mt-2 text-xs text-background/70">€286 of €420 used · €134 left for the last two days</p>
                  </div>
                </div>
              </article>
            </Reveal>
          </div>
        </section>

        {/* ── Closing CTA ──────────────────────────────────────────────── */}
        <section className="border-t-2 border-line bg-primary text-primary-foreground">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:py-20">
            <div>
              <p className="eyebrow opacity-80">Next trip, less chaos</p>
              <h2 className="mt-2 max-w-2xl font-display text-4xl uppercase leading-[0.9] tracking-wide sm:text-6xl">
                The group chat plans. Quorum makes it a plan.
              </h2>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg" variant="outline" className="text-base">
                <Link href={demoHref}>Open the sample trip <ArrowUpRight aria-hidden /></Link>
              </Button>
              <Button asChild size="lg" className="border-line bg-foreground text-background text-base shadow-hard">
                <Link href="/trips/new">Start a trip <ArrowRight aria-hidden /></Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t-2 border-line bg-background">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <Wordmark compact />
          </div>
          <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
            Plan together. Split fairly. Bend, don’t break. Map data © OpenStreetMap contributors via OpenFreeMap · Weather by Open-Meteo · Routes by OpenRouteService.
          </p>
        </div>
      </footer>
    </div>
  );
}
