"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  KeyRound,
  Plus,
  ReceiptText,
  ScanLine,
  Users,
} from "lucide-react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { AppHeader } from "@/components/app-header";
import { LogoMark, Wordmark } from "@/components/brand";
import { JoinQrScannerDialog } from "@/components/join-qr-scanner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InlineAlert, Spinner } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/input";
import { backendKind } from "@/lib/data";
import type { JoinByCodeResult } from "@/lib/data/types";
import { useAction, useBackend, useMe } from "@/lib/hooks/provider";
import { isValidJoinCode, normalizeJoinCode } from "@/lib/join-code";

const SHOWCASE_TRIPS = [
  {
    key: "chennai",
    city: "Chennai",
    title: "Weekend in Chennai",
    days: "4 days",
    chips: ["Marina Beach", "Shared map", "Fair splits"],
    gradient: "from-[#0f766e] via-[#15803d] to-[#8bcf8b]",
    members: ["A", "R", "M", "K"],
    extra: "+3",
    code: "CHNA-4928",
  },
  {
    key: "mysuru",
    city: "Mysuru",
    title: "Palace run to Mysuru",
    days: "3 days",
    chips: ["Mysore Palace", "UPI settle", "Group chat"],
    gradient: "from-[#0d9488] via-[#14b8a6] to-[#fb7185]",
    members: ["V", "S", "N", "P"],
    extra: "+4",
    code: "MYSR-7312",
  },
  {
    key: "munnar",
    city: "Munnar",
    title: "Munnar & Kochi",
    days: "5 days",
    chips: ["Tea trails", "Weather Plan B", "Passport"],
    gradient: "from-[#047857] via-[#10b981] to-[#a3e635]",
    members: ["D", "K", "T", "R"],
    extra: "+2",
    code: "MNNR-2046",
  },
  {
    key: "puducherry",
    city: "Puducherry",
    title: "Coast of Puducherry",
    days: "3 days",
    chips: ["Promenade Beach", "Offline Today", "112 ready"],
    gradient: "from-[#0369a1] via-[#38bdf8] to-[#818cf8]",
    members: ["S", "A", "M", "V"],
    extra: "+5",
    code: "PDCH-8593",
  },
  {
    key: "madurai",
    city: "Madurai",
    title: "Temples of Madurai",
    days: "3 days",
    chips: ["Meenakshi Temple", "Swipe ideas", "Spin wheel"],
    gradient: "from-[#b45309] via-[#f59e0b] to-[#f472b6]",
    members: ["P", "R", "A", "J"],
    extra: "+2",
    code: "MDUR-6417",
  },
] as const;

function TiltCard3D({
  children,
  className,
  reduce,
}: {
  children: React.ReactNode;
  className?: string;
  reduce: boolean;
}) {
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 260, damping: 24 });
  const sy = useSpring(my, { stiffness: 260, damping: 24 });
  const rotateX = useTransform(sy, [-0.5, 0.5], [7, -7]);
  const rotateY = useTransform(sx, [-0.5, 0.5], [-7, 7]);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType !== "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - rect.left) / rect.width - 0.5);
    my.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const handleLeave = () => {
    mx.set(0);
    my.set(0);
  };

  return (
    <motion.div
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      style={reduce ? undefined : { perspective: 1000, rotateX, rotateY, transformStyle: "preserve-3d" }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

const MARQUEE_ITEMS = [
  { label: "Private trip rooms", dot: "bg-primary" },
  { label: "8-character join codes", dot: "bg-sun" },
  { label: "QR & WhatsApp invites", dot: "bg-sky" },
  { label: "Shared itineraries", dot: "bg-secondary" },
  { label: "Fair expense splits", dot: "bg-primary" },
  { label: "Private budgets", dot: "bg-sun" },
  { label: "Saved friends", dot: "bg-sky" },
  { label: "India maps & places", dot: "bg-secondary" },
];

const QUICK_STEPS = [
  {
    step: "01",
    icon: KeyRound,
    title: "Create or join a room",
    body: "Start a trip in seconds and share an 8-character code, link, or QR — or enter a friend’s code to join.",
    tint: "bg-primary text-primary-foreground",
  },
  {
    step: "02",
    icon: CalendarDays,
    title: "Plan days together",
    body: "Discover places on the map, vote on ideas, and arrange each day so everyone gets a say.",
    tint: "bg-sun text-sun-foreground",
  },
  {
    step: "03",
    icon: ReceiptText,
    title: "Split fairly & save friends",
    body: "Track shared costs cleanly, keep personal budgets private, and invite past trip mates again.",
    tint: "bg-secondary text-secondary-foreground",
  },
];

type GreetingInfo = {
  salutation: string;
  dateLabel: string;
};

function greetingInfoFor(now: Date): GreetingInfo {
  const hour = now.getHours();
  const dateLabel = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(now);
  if (hour < 5) return { salutation: "Good night", dateLabel };
  if (hour < 12) return { salutation: "Good morning", dateLabel };
  if (hour < 17) return { salutation: "Good afternoon", dateLabel };
  return { salutation: "Good evening", dateLabel };
}

function titleCaseFirst(raw: string | undefined): string | null {
  if (!raw) return null;
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

function TypedGreeting({
  phrases,
  dateLabel,
  highlightName,
  reduce,
  ready,
}: {
  phrases: string[];
  dateLabel: string;
  highlightName: string | null;
  reduce: boolean;
  ready: boolean;
}) {
  const [state, setState] = React.useState({ index: 0, count: 0, deleting: false });

  React.useEffect(() => {
    if (!ready || reduce || phrases.length === 0) return;

    const current = phrases[state.index % phrases.length]!;
    let delay = 52;
    let next = state;

    if (!state.deleting && state.count < current.length) {
      delay = state.count === 0 ? 220 : 52;
      next = { ...state, count: state.count + 1 };
    } else if (!state.deleting && state.count >= current.length) {
      delay = 2800;
      next = { ...state, deleting: true };
    } else if (state.deleting && state.count > 0) {
      delay = 26;
      next = { ...state, count: state.count - 1 };
    } else {
      delay = 260;
      next = { index: (state.index + 1) % phrases.length, count: 0, deleting: false };
    }

    const id = window.setTimeout(() => setState(next), delay);
    return () => window.clearTimeout(id);
  }, [phrases, ready, reduce, state]);

  const activeIdx = state.index % phrases.length;
  const full = phrases[activeIdx] ?? "";
  const shown = reduce ? phrases[0] ?? "" : ready ? full.slice(0, state.count) : "";

  const nameToken = highlightName && activeIdx === 0 ? `, ${highlightName}` : null;
  const nameStart = nameToken ? full.indexOf(nameToken) : -1;
  const beforeName = nameStart >= 0 ? shown.slice(0, nameStart + 2) : shown;
  const typedName = nameStart >= 0 && shown.length > nameStart + 2 ? shown.slice(nameStart + 2) : "";

  return (
    <p
      aria-label={dateLabel ? `${phrases[0]} · ${dateLabel}` : phrases[0]}
      className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-full border border-line/60 bg-card/55 px-3 text-[11px] leading-none tracking-[-0.01em] text-muted-foreground backdrop-blur-sm transition-colors hover:border-primary/40 hover:bg-card/80"
    >
      <span aria-hidden className="inline-flex min-w-[2px] items-center truncate">
        <span className="whitespace-pre">
          {beforeName}
          {typedName ? <strong className="font-semibold text-foreground">{typedName}</strong> : null}
        </span>
        {!reduce ? (
          <motion.span
            animate={{ opacity: [1, 1, 0, 0] }}
            transition={{ duration: 0.9, repeat: Infinity, times: [0, 0.45, 0.5, 1] }}
            className="ml-[2px] inline-block h-2.5 w-[1.5px] shrink-0 rounded-full bg-primary"
          />
        ) : null}
      </span>
      {dateLabel ? (
        <>
          <span aria-hidden className="text-muted-foreground/45">·</span>
          <span className="shrink-0 font-mono text-[10px] tracking-wide text-muted-foreground/75 tabular-nums">
            {dateLabel}
          </span>
        </>
      ) : null}
    </p>
  );
}

export function Landing() {
  const { data: me } = useMe();
  const reduce = useReducedMotion();
  const isSample = backendKind() === "sample";
  const [greetingInfo, setGreetingInfo] = React.useState<GreetingInfo>({
    salutation: "Welcome",
    dateLabel: "",
  });
  const [joinOpen, setJoinOpen] = React.useState(false);
  const [cityIdx, setCityIdx] = React.useState(0);
  const [showSplash, setShowSplash] = React.useState(false);

  React.useEffect(() => {
    const id = window.setTimeout(() => {
      setGreetingInfo(greetingInfoFor(new Date()));
      try {
        if (!reduce && window.sessionStorage.getItem("quorum-splash-seen") !== "1") {
          window.sessionStorage.setItem("quorum-splash-seen", "1");
          setShowSplash(true);
          window.setTimeout(() => setShowSplash(false), 950);
        }
      } catch {
        /* ignore sessionStorage errors */
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [reduce]);

  const activeTrip = SHOWCASE_TRIPS[cityIdx]!;

  const firstName = titleCaseFirst(me?.displayName?.trim().split(/\s+/)[0]);
  const greetingPhrases = React.useMemo(() => {
    const primary = `${greetingInfo.salutation}${firstName ? `, ${firstName}` : ""}`;
    return [
      primary,
      "Where are we headed next?",
      "Pick a city, bring the crew.",
      "One room, zero chaos.",
    ];
  }, [greetingInfo.salutation, firstName]);
  const enterHref = me || isSample ? "/trips" : "/login?next=/trips";

  const motionProps = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.45, delay, ease: [0.2, 0.9, 0.25, 1] as const },
        };

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground">
      {/* Silky app-launch splash reveal (plays once per session, skipped for reduced motion) */}
      <AnimatePresence>
        {showSplash ? (
          <motion.div
            key="app-splash"
            initial={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: "-100%" }}
            transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-background"
          >
            <motion.div
              initial={{ scale: 0.65, rotate: -10, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: "spring", stiffness: 280, damping: 18 }}
            >
              <LogoMark className="size-16" />
            </motion.div>
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.14, duration: 0.35 }}
              className="font-brand text-5xl font-bold tracking-[-0.03em] text-foreground"
            >
              Quorum<span className="text-primary">.</span>
            </motion.p>
            <motion.span
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ delay: 0.25, duration: 0.55, ease: "easeOut" }}
              className="h-1 w-24 origin-left rounded-full bg-primary"
            />
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Subtle ambient drifting glow backdrop */}
      {!reduce ? (
        <div aria-hidden className="pointer-events-none fixed inset-0 -z-0 overflow-hidden">
          <motion.div
            animate={{ x: [0, 28, 0], y: [0, -22, 0] }}
            transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
            className="absolute -top-24 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-primary/15 blur-3xl dark:bg-primary/12"
          />
          <motion.div
            animate={{ x: [0, -24, 0], y: [0, 20, 0] }}
            transition={{ duration: 17, repeat: Infinity, ease: "easeInOut" }}
            className="absolute right-[-6rem] top-56 h-72 w-72 rounded-full bg-secondary/25 blur-3xl dark:bg-secondary/14"
          />
          <motion.div
            animate={{ x: [0, 20, 0], y: [0, 18, 0] }}
            transition={{ duration: 19, repeat: Infinity, ease: "easeInOut" }}
            className="absolute left-[-5rem] top-80 h-64 w-64 rounded-full bg-sun/25 blur-3xl dark:bg-sun/10"
          />
        </div>
      ) : null}

      <AppHeader showWordmark={false} transparent className="relative z-40" />

      <main id="main" className="relative z-10 flex-1">
        {/* Hero: centered stylish app name followed by the signature line, keeping the pastel card style */}
        <section className="mx-auto flex w-full max-w-6xl flex-col items-center px-5 pb-12 pt-4 sm:px-8 sm:pb-16 sm:pt-8">
          <div className="flex w-full max-w-3xl flex-col items-center space-y-5 text-center">
            <motion.div {...motionProps(0)} className="max-w-full">
              <TypedGreeting
                key={`${greetingInfo.salutation}|${firstName ?? ""}`}
                phrases={greetingPhrases}
                dateLabel={greetingInfo.dateLabel}
                highlightName={firstName}
                reduce={Boolean(reduce)}
                ready={greetingInfo.dateLabel !== ""}
              />
            </motion.div>

            <motion.div
              {...motionProps(0.05)}
              className="flex flex-col items-center gap-3 pt-1"
            >
              <motion.div
                animate={reduce ? undefined : { y: [0, -6, 0] }}
                transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
              >
                <LogoMark className="size-12 drop-shadow-md sm:size-14" />
              </motion.div>
              <h1 className="font-brand text-5xl font-bold leading-none tracking-[-0.03em] text-foreground sm:text-6xl lg:text-7xl">
                Quorum<span className="text-primary">.</span>
              </h1>
            </motion.div>

            <motion.p
              {...motionProps(0.1)}
              className="font-sans text-2xl font-bold leading-[1.14] tracking-tight sm:text-4xl"
            >
              Every great trip starts with{" "}
              <span className="text-primary">one room.</span>
            </motion.p>

            <motion.p
              {...motionProps(0.15)}
              className="max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-base"
            >
              Plan itineraries together, share an 8-character invite code or link, keep friends saved, and split every cost calmly in one place.
            </motion.p>

            <motion.div
              {...motionProps(0.2)}
              className="flex w-full max-w-md flex-col gap-3 pt-2 sm:w-auto sm:max-w-none sm:flex-row sm:items-center"
            >
              <Link
                href={enterHref}
                className="group inline-flex h-14 items-center justify-between gap-4 rounded-2xl bg-primary pl-6 pr-2.5 text-base font-bold text-primary-foreground shadow-hard-sm transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:justify-center"
              >
                <span>{me ? "Enter your trips" : "Get started"}</span>
                <span className="flex size-9 items-center justify-center rounded-xl bg-white text-[#17171d] transition-transform duration-150 group-hover:translate-x-0.5">
                  <ArrowRight className="size-4" aria-hidden />
                </span>
              </Link>

              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-14 rounded-2xl px-6 text-base"
                onClick={() => setJoinOpen(true)}
              >
                <KeyRound aria-hidden /> Join with code
              </Button>
            </motion.div>
          </div>

          {/* Live interactive single-page city selector + 3D tilt preview card trio */}
          <motion.div
            {...motionProps(0.24)}
            className="mt-10 w-full max-w-4xl space-y-3"
          >
            {/* Interactive destination switcher right on the landing screen */}
            <div className="scrollbar-none flex items-center justify-center gap-1.5 overflow-x-auto pb-1">
              {SHOWCASE_TRIPS.map((t, idx) => {
                const selected = idx === cityIdx;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setCityIdx(idx)}
                    className={`shrink-0 rounded-full border px-3 py-1 font-mono text-[11px] font-medium transition-all ${
                      selected
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : "border-line/70 bg-card/80 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t.city}
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr] lg:items-stretch">
              <TiltCard3D reduce={!!reduce}>
                <Link
                  href={me || isSample ? "/trips/new" : "/login?next=/trips/new"}
                  className={`group relative flex h-full flex-col justify-between overflow-hidden rounded-3xl bg-gradient-to-br p-6 text-white shadow-hard transition-shadow duration-200 hover:shadow-hard-lg ${activeTrip.gradient}`}
                >
                  <div aria-hidden className="halftone-soft absolute inset-0 opacity-20" />
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeTrip.key}
                      initial={reduce ? { opacity: 1 } : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
                      transition={{ duration: 0.22 }}
                      className="relative flex h-full flex-col justify-between"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider opacity-85">
                            Room · {activeTrip.code}
                          </p>
                          <h2 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-[26px]">
                            {activeTrip.title}
                          </h2>
                        </div>
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-white text-[#17171d] shadow-sm transition-transform group-hover:translate-x-0.5">
                          <ArrowRight className="size-4" aria-hidden />
                        </span>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2">
                        <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#17171d]">
                          {activeTrip.days}
                        </span>
                        {activeTrip.chips.map((chip) => (
                          <span key={chip} className="rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-[#17171d]">
                            {chip}
                          </span>
                        ))}
                      </div>

                      <div className="mt-6 flex items-center justify-between gap-3">
                        <div className="flex -space-x-2" aria-hidden>
                          {activeTrip.members.map((letter) => (
                            <span
                              key={letter}
                              className="flex size-8 items-center justify-center rounded-full border-2 border-white/60 bg-[#17171d] font-mono text-xs font-bold text-white"
                            >
                              {letter}
                            </span>
                          ))}
                          <span className="flex size-8 items-center justify-center rounded-full border-2 border-white/60 bg-white font-mono text-[10px] font-bold text-[#17171d]">
                            {activeTrip.extra}
                          </span>
                        </div>
                        <span className="text-xs font-semibold opacity-90">
                          Start this trip →
                        </span>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                </Link>
              </TiltCard3D>

              <div className="grid grid-cols-3 gap-3.5">
                <TiltCard3D reduce={!!reduce} className="h-full">
                  <button
                    type="button"
                    onClick={() => setJoinOpen(true)}
                    className="flex h-full w-full flex-col items-start justify-between gap-4 rounded-3xl border border-line/40 bg-sun p-4 text-left text-sun-foreground shadow-hard-xs transition-shadow hover:shadow-hard dark:border-transparent sm:p-5"
                  >
                    <span className="flex size-9 items-center justify-center rounded-xl bg-white text-[#17171d]">
                      <KeyRound className="size-4" aria-hidden />
                    </span>
                    <div>
                      <p className="text-xs font-medium opacity-75">Invite</p>
                      <p className="mt-0.5 text-sm font-bold leading-tight">Join code</p>
                    </div>
                  </button>
                </TiltCard3D>

                <TiltCard3D reduce={!!reduce} className="h-full">
                  <Link
                    href={me || isSample ? "/friends" : "/login?next=/friends"}
                    className="flex h-full flex-col items-start justify-between gap-4 rounded-3xl border border-line/40 bg-sky p-4 text-left text-sky-foreground shadow-hard-xs transition-shadow hover:shadow-hard dark:border-transparent sm:p-5"
                  >
                    <span className="flex size-9 items-center justify-center rounded-xl bg-white text-[#17171d]">
                      <Users className="size-4" aria-hidden />
                    </span>
                    <div>
                      <p className="text-xs font-medium opacity-75">People</p>
                      <p className="mt-0.5 text-sm font-bold leading-tight">Friends</p>
                    </div>
                  </Link>
                </TiltCard3D>

                <TiltCard3D reduce={!!reduce} className="h-full">
                  <Link
                    href={enterHref}
                    className="flex h-full flex-col items-start justify-between gap-4 rounded-3xl border border-line/40 bg-secondary p-4 text-left text-secondary-foreground shadow-hard-xs transition-shadow hover:shadow-hard dark:border-transparent sm:p-5"
                  >
                    <span className="flex size-9 items-center justify-center rounded-xl bg-white text-[#17171d]">
                      <ReceiptText className="size-4" aria-hidden />
                    </span>
                    <div>
                      <p className="text-xs font-medium opacity-75">Money</p>
                      <p className="mt-0.5 text-sm font-bold leading-tight">Splits</p>
                    </div>
                  </Link>
                </TiltCard3D>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Compact scrolling highlight strip */}
        <section
          aria-label="What Quorum includes"
          className="overflow-hidden border-y border-line/70 bg-card/55 py-3.5"
        >
          <div className="marquee-track flex w-max items-center gap-7 whitespace-nowrap text-xs font-medium tracking-wide text-muted-foreground sm:text-sm">
            {[0, 1].map((dup) => (
              <React.Fragment key={dup}>
                {MARQUEE_ITEMS.map((item) => (
                  <span key={`${dup}-${item.label}`} className="inline-flex items-center gap-2.5">
                    <span className={`size-2 rounded-full ${item.dot}`} aria-hidden />
                    <span>{item.label}</span>
                  </span>
                ))}
              </React.Fragment>
            ))}
          </div>
        </section>

        {/* Compact 3-card overview */}
        <section className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-8 sm:py-16">
          <div className="grid gap-4 md:grid-cols-3">
            {QUICK_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.step}
                  className="flex flex-col gap-4 rounded-3xl border border-line/70 bg-card p-6 transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div className="flex items-center justify-between">
                    <span className={`flex size-10 items-center justify-center rounded-2xl ${item.tint}`}>
                      <Icon className="size-4.5" aria-hidden />
                    </span>
                    <span className="font-mono text-xs font-medium text-muted-foreground">
                      {item.step}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold tracking-tight">{item.title}</h2>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {item.body}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      {/* Clean editorial footer (no cards) */}
      <footer className="border-t border-line/70 bg-background">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-10 sm:px-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <Wordmark compact />
            <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
              <Link href={me || isSample ? "/trips/new" : "/login?next=/trips/new"} className="transition-colors hover:text-foreground">
                Create trip
              </Link>
              <Link href="/join" className="transition-colors hover:text-foreground">
                Join with code
              </Link>
              <Link href={me || isSample ? "/friends" : "/login?next=/friends"} className="transition-colors hover:text-foreground">
                Friends
              </Link>
              <Link href="/privacy" className="transition-colors hover:text-foreground">
                Privacy Policy
              </Link>
            </nav>
          </div>
          <div className="flex flex-col gap-2 border-t border-line/50 pt-5 text-xs leading-relaxed text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} Quorum. Built for group trips with privacy by default.</p>
            <p>
              Map data © OpenStreetMap contributors · OpenFreeMap · Geoapify
            </p>
          </div>
        </div>
      </footer>

      <JoinTripDialog open={joinOpen} onOpenChange={setJoinOpen} signedIn={!!me} />
    </div>
  );
}

function JoinTripDialog({
  open,
  onOpenChange,
  signedIn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  signedIn: boolean;
}) {
  const backend = useBackend();
  const router = useRouter();
  const [code, setCode] = React.useState("");
  const [scanOpen, setScanOpen] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<JoinByCodeResult | null>(null);

  const joinAction = useAction((c: string) => backend.requestJoinByCode(c), {
    invalidate: true,
    onSuccess: (res) => {
      setResult(res);
      setFormError(null);
    },
  });

  const handleClose = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setFormError(null);
      setResult(null);
      setCode("");
      joinAction.reset();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeJoinCode(code);
    if (!isValidJoinCode(cleaned)) {
      setFormError("Enter the 8-character code shared by the trip admin.");
      return;
    }
    setFormError(null);
    if (!signedIn) {
      handleClose(false);
      router.push(`/login?next=${encodeURIComponent(`/join/${cleaned}`)}`);
      return;
    }
    await joinAction.run(cleaned);
  };

  return (
    <>
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="rounded-3xl border border-line bg-card p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-sans text-2xl font-bold tracking-tight">
            Join a trip
          </DialogTitle>
          <DialogDescription>
            Enter your 8-character invite code, or create a brand-new trip room.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-4 rounded-2xl bg-primary/15 p-4">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <div>
                <p className="font-semibold">
                  {result.status === "already_member"
                    ? `You’re already in ${result.tripName}`
                    : `Request sent for ${result.tripName}`}
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {result.status === "already_member"
                    ? "Open the trip room to see the latest plan."
                    : "The admin will approve you shortly."}
                </p>
              </div>
            </div>
            <Button
              type="button"
              className="w-full"
              onClick={() => {
                const target = result.status === "already_member" ? `/trips/${result.tripId}` : "/trips";
                handleClose(false);
                router.push(target);
              }}
            >
              {result.status === "already_member" ? "Open trip room" : "Go to my trips"}
              <ArrowRight aria-hidden />
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="landing-join-code" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">
                Invite code
              </Label>
              <Input
                id="landing-join-code"
                value={code}
                onChange={(e) => {
                  setCode(normalizeJoinCode(e.target.value));
                  setFormError(null);
                  joinAction.reset();
                }}
                placeholder="ABCD2345"
                autoComplete="off"
                spellCheck={false}
                maxLength={9}
                className="h-14 text-center font-mono text-xl font-bold uppercase tracking-[0.22em]"
              />
            </div>

            {formError ? <InlineAlert tone="error">{formError}</InlineAlert> : null}
            {joinAction.error ? <InlineAlert tone="error">{joinAction.error}</InlineAlert> : null}

            <div className="flex flex-col gap-2.5 pt-1">
              <Button type="submit" size="lg" className="w-full" disabled={joinAction.pending}>
                {joinAction.pending ? <Spinner className="size-4" /> : <KeyRound aria-hidden />}
                {signedIn ? (joinAction.pending ? "Checking code…" : "Join trip") : "Continue to sign in"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setScanOpen(true)}
              >
                <ScanLine aria-hidden /> Scan QR code
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full text-muted-foreground"
                onClick={() => {
                  handleClose(false);
                  router.push(signedIn ? "/trips/new" : "/login?next=/trips/new");
                }}
              >
                <Plus aria-hidden /> Create a new trip instead
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>

      <JoinQrScannerDialog
        open={scanOpen}
        onOpenChange={setScanOpen}
        onScanned={(scannedCode) => {
          setCode(scannedCode);
          setFormError(null);
          joinAction.reset();
          if (!signedIn) {
            handleClose(false);
            router.push(`/login?next=${encodeURIComponent(`/join/${scannedCode}`)}`);
            return;
          }
          void joinAction.run(scannedCode);
        }}
      />
    </>
  );
}
