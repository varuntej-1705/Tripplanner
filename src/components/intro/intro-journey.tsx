"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  BellOff,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  Compass,
  Dice5,
  Fuel,
  GitBranch,
  KeyRound,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  Pin,
  QrCode,
  ReceiptText,
  Reply,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Stamp as StampIcon,
  Vote,
} from "lucide-react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { LogoMark, Wordmark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import {
  HeroIndiaPostcardArt,
  PlanBWeatherArt,
  PrivacyCompassArt,
  SplitRegroupArt,
} from "@/components/intro/intro-artwork";
import { JOURNEY_STOPS, ScenicRailTrack } from "@/components/intro/route-rail";
import { markIntroSeen } from "@/lib/intro";
import { APP_VERSION } from "@/lib/version";
import { cn } from "@/lib/utils";

const SCATTER_MESSAGES = [
  { text: "Which cab are we booking?", who: "Riya", x: -16, y: -12, r: -5, tone: "bg-card" },
  { text: "I paid ₹1,450 for lunch", who: "Arjun", x: 18, y: -6, r: 4, tone: "bg-sun/35 dark:bg-sun/18" },
  { text: "Wait — is it raining today?", who: "Meera", x: -12, y: 4, r: 3, tone: "bg-secondary/45 dark:bg-secondary/20" },
  { text: "Send the hotel booking again", who: "Kabir", x: 14, y: 10, r: -3, tone: "bg-card" },
  { text: "Who voted for the beach?", who: "Dev", x: -8, y: 14, r: 2, tone: "bg-sky/45 dark:bg-sky/18" },
  { text: "Drop the regroup pin!", who: "Ananya", x: 10, y: 18, r: -4, tone: "bg-lime/55 dark:bg-primary/18" },
] as const;

const HOW_IT_WORKS = [
  {
    step: "01",
    code: "OPEN",
    title: "Open a room",
    body: "Pick an Indian state and city, create a private trip, and share the 8-character code, link, or QR.",
    accent: "text-primary",
    dot: "bg-primary",
  },
  {
    step: "02",
    code: "PLAN",
    title: "Plan & adapt",
    body: "Add stops from the map or City Book, vote on ideas, and approve Plan B changes together.",
    accent: "text-amber-700 dark:text-sun",
    dot: "bg-sun",
  },
  {
    step: "03",
    code: "SETTLE",
    title: "Travel & settle",
    body: "Follow Today offline, chat in one room, settle up via UPI QR, and keep your trip recap.",
    accent: "text-secondary-foreground dark:text-secondary",
    dot: "bg-secondary",
  },
] as const;

const PRIVACY_POINTS = [
  {
    icon: MapPin,
    title: "Location sharing is optional",
    body: "Check-in and time-limited location sharing stay off until you explicitly turn them on.",
  },
  {
    icon: ShieldCheck,
    title: "Never asks for UPI PINs",
    body: "Quorum never collects UPI PINs, bank accounts, or cards. Pay in your own UPI app; the receiver confirms it.",
  },
  {
    icon: Lock,
    title: "Private rooms, budgets & phones",
    body: "Row-Level Security limits every trip to approved members. Personal budget limits and phone numbers stay hidden by default.",
  },
] as const;

function StationNode({
  id,
  label,
  title,
  tone = "primary",
  anchor,
  branch,
  isPassed = false,
  isCurrent = false,
  reduce = false,
}: {
  id: string;
  label: string;
  title: string;
  tone?: "primary" | "sun" | "sky" | "secondary";
  anchor?: "start" | "end";
  branch?: "left" | "right";
  isPassed?: boolean;
  isCurrent?: boolean;
  reduce?: boolean;
}) {
  const toneClasses = isCurrent
    ? "border-primary bg-primary text-primary-foreground ring-4 ring-primary/20 shadow-hard-sm"
    : isPassed
      ? "border-primary bg-background text-primary shadow-hard-xs"
      : {
          primary: "border-line bg-background text-muted-foreground hover:border-primary/60 hover:text-primary",
          sun: "border-amber-600/60 bg-background text-amber-700 hover:border-amber-600 dark:border-sun/60 dark:text-sun",
          sky: "border-pink-600/60 bg-background text-pink-700 hover:border-pink-600 dark:border-sky/60 dark:text-sky",
          secondary:
            "border-violet-600/60 bg-background text-violet-700 hover:border-violet-600 dark:border-secondary/60 dark:text-secondary",
        }[tone];

  const handleJump = () => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  return (
    <div className="relative z-10 flex items-center justify-center">
      {branch ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none hidden h-[1.5px] w-7 transition-colors duration-300 lg:block",
            isPassed || isCurrent ? "bg-primary/70" : "bg-line",
            branch === "left"
              ? "absolute right-full mr-1"
              : "absolute left-full ml-1",
          )}
        />
      ) : null}
      <button
        type="button"
        onClick={handleJump}
        data-rail-anchor={anchor}
        aria-label={`Jump to ${title}`}
        aria-current={isCurrent ? "step" : undefined}
        title={title}
        className={cn(
          "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 font-mono text-[10px] font-bold transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:size-10 lg:text-[11px]",
          toneClasses,
        )}
      >
        {label}
      </button>
    </div>
  );
}

function useActiveJourneyStop(): number {
  const [activeIndex, setActiveIndex] = React.useState(0);

  React.useEffect(() => {
    const elements = JOURNEY_STOPS.map((stop) => document.getElementById(stop.id)).filter(
      (el): el is HTMLElement => el !== null,
    );
    if (elements.length === 0) return;

    const indexById = new Map<string, number>();
    JOURNEY_STOPS.forEach((s, idx) => indexById.set(s.id, idx));

    const updateByScroll = () => {
      const triggerY = window.innerHeight * 0.6;
      let current = 0;
      for (const el of elements) {
        if (el.getBoundingClientRect().top <= triggerY) {
          current = indexById.get(el.id) ?? current;
        }
      }
      setActiveIndex(current);
    };

    const io = new IntersectionObserver(updateByScroll, {
      rootMargin: "-15% 0px -38% 0px",
      threshold: [0, 0.25, 0.5],
    });
    elements.forEach((el) => io.observe(el));

    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(updateByScroll);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    updateByScroll();

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return activeIndex;
}

function EditorialStop({
  index,
  stopIdx,
  activeIndex,
  eyebrow,
  title,
  body,
  chips,
  visual,
  align = "left",
  pinTone = "primary",
  reduce,
}: {
  index: string;
  stopIdx: number;
  activeIndex: number;
  eyebrow: string;
  title: string;
  body: string;
  chips: string[];
  visual: React.ReactNode;
  align?: "left" | "right";
  pinTone?: "primary" | "sun" | "sky" | "secondary";
  reduce: boolean;
}) {
  const isCurrent = activeIndex === stopIdx;
  const isPassed = activeIndex > stopIdx;
  const reveal = (xOffset: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 22, x: xOffset },
          whileInView: { opacity: 1, y: 0, x: 0 },
          viewport: { once: true, amount: 0.22 },
          transition: { duration: 0.52, ease: [0.22, 1, 0.36, 1] as const },
        };

  const copyBlock = (
    <motion.div
      {...reveal(align === "left" ? -14 : 14)}
      className={cn(
        "space-y-3.5",
        align === "right" ? "lg:text-right" : "lg:text-left",
      )}
    >
      <div
        className={cn(
          "inline-flex items-center gap-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] text-primary",
          align === "right" && "lg:ml-auto lg:flex-row-reverse",
        )}
      >
        <span>Stop {index}</span>
        <span aria-hidden className="h-px w-5 bg-primary/45" />
        <span className="text-muted-foreground">{eyebrow}</span>
      </div>
      <h2 className="font-brand text-3xl font-bold leading-[1.06] tracking-[-0.025em] text-foreground sm:text-4xl">
        {title}
      </h2>
      <p
        className={cn(
          "max-w-md text-[15px] leading-relaxed text-muted-foreground",
          align === "right" && "lg:ml-auto",
        )}
      >
        {body}
      </p>
      <ul
        className={cn(
          "flex flex-wrap gap-1.5 pt-1",
          align === "right" && "lg:justify-end",
        )}
      >
        {chips.map((chip) => (
          <li
            key={chip}
            className="rounded-full border border-line/80 bg-card/85 px-2.5 py-1 font-mono text-[10px] font-medium text-foreground"
          >
            {chip}
          </li>
        ))}
      </ul>
    </motion.div>
  );

  const visualBlock = (
    <motion.div {...reveal(align === "left" ? 14 : -14)} className="w-full">
      {visual}
    </motion.div>
  );

  return (
    <article
      id={`stop-${index}`}
      className="relative grid scroll-mt-24 grid-cols-[36px_1fr] items-start gap-x-4 py-12 sm:py-16 lg:grid-cols-[1fr_88px_1fr] lg:items-center lg:gap-x-8 lg:py-20"
    >
      {/* Mobile left-corridor station */}
      <div className="flex justify-center pt-0.5 lg:hidden">
        <StationNode
          id={`stop-${index}`}
          label={index}
          title={eyebrow}
          tone={pinTone}
          isPassed={isPassed}
          isCurrent={isCurrent}
          reduce={reduce}
        />
      </div>

      {/* Mobile stacked content */}
      <div className="min-w-0 space-y-6 lg:hidden">
        {copyBlock}
        {visualBlock}
      </div>

      {/* Desktop alternating 3-column magazine spread */}
      <div className="hidden min-w-0 lg:block">
        {align === "left" ? copyBlock : visualBlock}
      </div>
      <div className="hidden justify-center lg:flex">
        <StationNode
          id={`stop-${index}`}
          label={index}
          title={eyebrow}
          tone={pinTone}
          branch={align}
          isPassed={isPassed}
          isCurrent={isCurrent}
          reduce={reduce}
        />
      </div>
      <div className="hidden min-w-0 lg:block">
        {align === "left" ? visualBlock : copyBlock}
      </div>
    </article>
  );
}

function ProblemSection({
  reduce,
  activeIndex,
}: {
  reduce: boolean;
  activeIndex: number;
}) {
  const ref = React.useRef<HTMLElement | null>(null);
  const [gathered, setGathered] = React.useState(false);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 80%", "center 48%"],
  });
  const chaosFactor = useTransform(scrollYProgress, [0, 1], [1, 0]);

  const isCurrent = activeIndex === 0;
  const isPassed = activeIndex > 0;

  return (
    <section
      id="stop-00"
      ref={ref}
      aria-labelledby="intro-problem"
      className="relative grid scroll-mt-24 grid-cols-[36px_1fr] items-start gap-x-4 py-12 sm:py-16 lg:grid-cols-[1fr_88px_1fr] lg:items-center lg:gap-x-8 lg:py-20"
    >
      <div className="flex justify-center pt-0.5 lg:hidden">
        <StationNode
          id="stop-00"
          label="00"
          title="Before Quorum"
          tone="sky"
          anchor="start"
          isPassed={isPassed}
          isCurrent={isCurrent}
          reduce={reduce}
        />
      </div>

      {/* Left: scattered group-chat messages that settle into order */}
      <div className="col-start-2 min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
        <div className="space-y-2.5 lg:hidden">
          <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] text-primary">
            Before Quorum
          </p>
          <h2 id="intro-problem-m" className="font-brand text-3xl font-bold leading-[1.06] tracking-[-0.025em]">
            Group chats scatter the trip.
          </h2>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Bookings, votes, rain plans, and lunch bills vanish under hundreds of replies.
          </p>
        </div>

        <div className="relative rounded-3xl border border-line/70 bg-muted/40 p-4 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {gathered ? "Gathered into one room" : "148 unread messages"}
            </span>
            <button
              type="button"
              onClick={() => setGathered((v) => !v)}
              className="rounded-full border border-line bg-card px-2.5 py-1 font-mono text-[10px] font-semibold text-foreground transition-colors hover:border-primary/50"
            >
              {gathered ? "Scatter again" : "Gather plan"}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {SCATTER_MESSAGES.map((msg, i) => (
              <ScatterBubble
                key={msg.text}
                msg={msg}
                index={i}
                gathered={gathered}
                reduce={reduce}
                chaosFactor={chaosFactor}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Center desktop departure station */}
      <div className="hidden justify-center lg:col-start-2 lg:row-start-1 lg:flex">
        <StationNode
          id="stop-00"
          label="00"
          title="Before Quorum"
          tone="sky"
          anchor="start"
          branch="right"
          isPassed={isPassed}
          isCurrent={isCurrent}
          reduce={reduce}
        />
      </div>

      {/* Right: desktop editorial copy + one neat ticket-stub plan */}
      <div className="col-start-2 mt-5 min-w-0 space-y-5 lg:col-start-3 lg:row-start-1 lg:mt-0">
        <div className="hidden space-y-3 lg:block">
          <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] text-primary">
            Before Quorum
          </p>
          <h2 id="intro-problem" className="font-brand text-4xl font-bold leading-[1.06] tracking-[-0.025em]">
            Group chats scatter the trip.
          </h2>
          <p className="max-w-md text-[15px] leading-relaxed text-muted-foreground">
            Bookings, votes, rain plans, and lunch bills vanish under hundreds of replies. Quorum gathers them into one calm, shared room.
          </p>
        </div>

        <motion.div
          initial={reduce ? undefined : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.45 }}
          className="intro-ticket overflow-hidden rounded-2xl border border-line bg-card shadow-hard-sm"
        >
          <div className="flex items-center justify-between gap-2 bg-primary px-4 py-2.5 text-primary-foreground">
            <span className="font-display text-sm uppercase tracking-wider">Day 01 · Chennai</span>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] opacity-90">
              One neat plan
            </span>
          </div>
          <div className="divide-y divide-dashed divide-line/80 px-4 py-1 text-sm">
            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="font-mono text-[11px] text-muted-foreground">09:30</span>
              <span className="flex-1 font-medium text-foreground">Marina Beach &amp; Kapaleeshwarar</span>
              <span className="rounded-full bg-primary/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">4/5 IN</span>
            </div>
            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="font-mono text-[11px] text-muted-foreground">13:00</span>
              <span className="flex-1 font-medium text-foreground">Lunch · ₹1,450 split</span>
              <span className="font-mono text-[10px] text-muted-foreground">₹290 ea</span>
            </div>
            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="font-mono text-[11px] text-muted-foreground">16:00</span>
              <span className="flex-1 font-medium text-foreground">Rain backup ready</span>
              <span className="font-mono text-[10px] text-muted-foreground">Plan B</span>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

function ScatterBubble({
  msg,
  index,
  gathered,
  reduce,
  chaosFactor,
}: {
  msg: (typeof SCATTER_MESSAGES)[number];
  index: number;
  gathered: boolean;
  reduce: boolean;
  chaosFactor: ReturnType<typeof useTransform<number, number>>;
}) {
  const x = useTransform(chaosFactor, (f) => (gathered ? 0 : msg.x * f));
  const y = useTransform(chaosFactor, (f) => (gathered ? 0 : msg.y * f));
  const rotate = useTransform(chaosFactor, (f) => (gathered ? 0 : msg.r * f));

  return (
    <motion.div
      style={reduce ? undefined : { x, y, rotate }}
      animate={reduce ? undefined : { scale: gathered ? 1 : 0.99 }}
      transition={{ duration: 0.3, delay: index * 0.02 }}
      className={cn(
        "rounded-2xl border border-line/80 px-3 py-2 shadow-sm",
        msg.tone,
      )}
    >
      <p className="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground">
        {msg.who}
      </p>
      <p className="mt-0.5 text-xs font-medium leading-snug text-foreground">
        {msg.text}
      </p>
    </motion.div>
  );
}

export function IntroJourney({
  isAbout = false,
  isSignedIn = false,
  isSample = false,
  backHref = "/trips",
}: {
  isAbout?: boolean;
  isSignedIn?: boolean;
  isSample?: boolean;
  backHref?: string;
}) {
  const router = useRouter();
  const reduce = Boolean(useReducedMotion());
  const journeyRef = React.useRef<HTMLDivElement | null>(null);
  const activeIndex = useActiveJourneyStop();

  const startHref = isSignedIn || isSample ? "/trips/new" : "/login?next=/trips/new";
  const joinHref = "/join";
  const skipHref = isSignedIn ? backHref : "/login";

  const handleLeave = (href: string) => {
    markIntroSeen();
    router.push(href);
  };

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground">
      {/* Subtle editorial paper dots */}
      <div aria-hidden className="halftone-soft pointer-events-none fixed inset-0 z-0 opacity-35" />

      {/* Minimal sticky top bar */}
      <header className="sticky top-0 z-40 border-b border-line/60 bg-background/88 backdrop-blur-md safe-top">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            href={isSignedIn ? backHref : "/intro"}
            className="inline-flex items-center gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            aria-label="Quorum"
          >
            <LogoMark className="size-8" />
            <span className="font-brand text-xl font-bold tracking-[-0.03em]">
              Quorum<span className="text-primary">.</span>
            </span>
          </Link>

          <div className="hidden items-center gap-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted-foreground sm:inline-flex">
            <Compass className="size-3.5 text-primary" aria-hidden />
            <span>Field Guide · India</span>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => handleLeave(skipHref)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-card px-4 text-xs font-semibold text-foreground shadow-hard-xs transition-colors hover:bg-muted"
            >
              {isAbout ? (
                <>
                  <ArrowLeft className="size-3.5" aria-hidden /> Back
                </>
              ) : (
                <>
                  Skip <ArrowRight className="size-3.5" aria-hidden />
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="relative z-10 flex-1">
        {/* 1. OPENING — Editorial cover spread */}
        <section className="mx-auto grid w-full max-w-6xl gap-10 px-5 pb-12 pt-8 sm:px-8 sm:pb-16 sm:pt-12 lg:grid-cols-[1.02fr_1fr] lg:items-center lg:gap-12 lg:pt-16">
          <motion.div
            initial={reduce ? undefined : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6"
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className="stamp -rotate-2 border-primary/80 text-[10px] text-primary">
                India Edition
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                One trip, told as a journey
              </span>
            </div>

            <div className="space-y-3">
              <h1 className="font-brand text-[3.2rem] font-bold leading-[0.94] tracking-[-0.035em] text-foreground sm:text-6xl lg:text-7xl">
                Quorum<span className="text-primary">.</span>
              </h1>
              <p className="font-sans text-2xl font-bold leading-[1.15] tracking-tight text-foreground sm:text-3xl">
                Plan together.{" "}
                <span className="text-primary">Travel your way.</span>{" "}
                Settle fairly.
              </p>
            </div>

            <p className="max-w-md text-[15px] leading-relaxed text-muted-foreground">
              Private rooms for Indian group trips — from your first invite code to your final rupee settled.
            </p>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => handleLeave(startHref)}
                className="group inline-flex h-13 items-center justify-between gap-4 rounded-2xl bg-primary pl-6 pr-2.5 text-sm font-bold text-primary-foreground shadow-hard-sm transition-transform duration-150 hover:-translate-y-0.5 sm:justify-center"
              >
                <span>Start a trip</span>
                <span className="flex size-8 items-center justify-center rounded-xl bg-white text-[#17171d] transition-transform duration-150 group-hover:translate-x-0.5">
                  <ArrowRight className="size-4" aria-hidden />
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleLeave(joinHref)}
                className="inline-flex h-13 items-center justify-center gap-2 rounded-2xl border border-line bg-card px-6 text-sm font-semibold text-foreground shadow-hard-xs transition-colors hover:bg-muted"
              >
                <KeyRound className="size-4 text-primary" aria-hidden />
                Join with code
              </button>
            </div>
          </motion.div>

          {/* Right: original editorial postcard illustration */}
          <motion.div
            initial={reduce ? undefined : { opacity: 0, y: 20, rotate: 1 }}
            animate={{ opacity: 1, y: 0, rotate: 0 }}
            transition={{ duration: 0.6, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="relative mx-auto w-full max-w-xl"
          >
            <div className="intro-postcard relative overflow-hidden rounded-[26px] border border-line bg-[#f8f5ec] p-2.5 shadow-hard-lg dark:bg-[#23232c] sm:rotate-[1.4deg]">
              <div className="overflow-hidden rounded-[18px] border border-line/40">
                <HeroIndiaPostcardArt className="h-auto w-full" />
              </div>
              <div className="flex items-center justify-between gap-2 px-2 pb-1 pt-2.5">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Chennai · Munnar · Mysuru · Puducherry
                </p>
                <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-primary/50 px-2.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-widest text-primary">
                  <StampIcon className="size-3" aria-hidden /> IST · INR
                </span>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Architectural vertical twin-rail track running strictly in its own gutter */}
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-8">
          <div ref={journeyRef} className="relative">
            <ScenicRailTrack containerRef={journeyRef} reduce={reduce} />

            {/* 2. THE PROBLEM */}
            <ProblemSection reduce={reduce} activeIndex={activeIndex} />

            {/* 3. STOP BY STOP (9 alternating spreads, strictly verified real features) */}
            <EditorialStop
              index="01"
              stopIdx={1}
              activeIndex={activeIndex}
            eyebrow="Trip rooms"
            title="Create a room. Bring your crew."
            body="Start a trip to get a unique 8-character invite code, link, QR code, and WhatsApp share option. Admins approve every request, remove members, or reset the code anytime."
            chips={["8-char code", "QR scan", "Admin approvals", "Saved friends"]}
            align="left"
            pinTone="primary"
            reduce={reduce}
            visual={
              <div className="relative space-y-3">
                <div className="overflow-hidden rounded-3xl border border-line bg-[#1e1e26] shadow-hard-sm">
                  <div className="bg-[#8bcf8b] px-5 py-4 text-[#17171d]">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] opacity-80">
                      Live preview · Room CHNA-4928
                    </p>
                    <p className="mt-1 font-display text-2xl uppercase leading-tight tracking-wide">
                      Munnar &amp; Kochi Run
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium">
                      <MapPin className="size-3.5" aria-hidden /> Munnar, Kerala
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 px-5 py-3.5 text-white">
                    <div>
                      <p className="font-mono text-[9.5px] uppercase tracking-wider text-white/55">Currency</p>
                      <p className="text-xs font-bold">INR (₹)</p>
                    </div>
                    <div>
                      <p className="font-mono text-[9.5px] uppercase tracking-wider text-white/55">Plan B</p>
                      <p className="text-xs font-bold">50%</p>
                    </div>
                    <div>
                      <p className="font-mono text-[9.5px] uppercase tracking-wider text-white/55">Duration</p>
                      <p className="text-xs font-bold">4 days · IST</p>
                    </div>
                  </div>
                </div>
                <div className="intro-ticket flex items-center justify-between gap-3 rounded-2xl border border-dashed border-line bg-card px-4 py-3 shadow-hard-xs">
                  <div className="min-w-0">
                    <p className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      Sample invite pass
                    </p>
                    <p className="font-mono text-base font-bold tracking-[0.2em] text-foreground">
                      CHNA2345
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-primary">
                    <QrCode className="size-6" aria-hidden />
                    <span className="rounded-full bg-primary/12 px-2.5 py-1 font-mono text-[9.5px] font-semibold uppercase tracking-wider">
                      Mutual friends
                    </span>
                  </div>
                </div>
              </div>
            }
          />

          <EditorialStop
            index="02"
            stopIdx={2}
            activeIndex={activeIndex}
            eyebrow="India discovery"
            title="Pick a state, then explore every real place."
            body="Choose any Indian State or Union Territory and city, search live places through Geoapify, filter categories, and view clustered pins on MapLibre with OpenFreeMap tiles."
            chips={["State → City", "Geoapify places", "MapLibre clusters", "Add missing place"]}
            align="right"
            pinTone="sun"
            reduce={reduce}
            visual={
              <div className="space-y-3 rounded-3xl border border-line bg-card p-5 shadow-hard-sm">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-line/70 bg-muted/40 px-3.5 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">
                      State / Union Territory
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-foreground">Tamil Nadu</p>
                  </div>
                  <div className="rounded-2xl border border-primary/50 bg-primary/10 px-3.5 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-wider text-primary">
                      City / Town
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-foreground">Chennai</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {["Chennai · TN", "Madurai · TN", "Mysuru · KA", "Munnar · KL", "Puducherry · PY"].map((label, i) => (
                    <span
                      key={label}
                      className={cn(
                        "rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold",
                        i === 0
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-line/70 bg-muted/30 text-muted-foreground",
                      )}
                    >
                      {label}
                    </span>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-dashed border-line pt-3 font-mono text-[10px] text-muted-foreground">
                  <span>Boundary polygon · 15 km fallback</span>
                  <span className="text-primary">INR (₹) · IST</span>
                </div>
              </div>
            }
          />

          <EditorialStop
            index="03"
            stopIdx={3}
            activeIndex={activeIndex}
            eyebrow="Field guide"
            title="City Book: a clothbound guide for every city."
            body="Flip realistic pages built from Wikipedia and Wikimedia Commons photos with full attribution. Save places to your trip wishlist, add them to the plan, or navigate straight in Google Maps."
            chips={["Page curl", "Wikipedia & Commons", "Trip wishlist", "Google Maps"]}
            align="left"
            pinTone="primary"
            reduce={reduce}
            visual={
              <div className="relative pb-6 pr-3 sm:pb-10 sm:pr-8">
                <div className="overflow-hidden rounded-2xl border border-line bg-[#123223] p-1.5 shadow-hard-lg">
                  <img
                    src="/intro/shot-citybook-spread.webp"
                    alt="Quorum City Book two-page spread displaying DakshinaChitra and Semmozhi Poonga with Wikimedia attribution"
                    width={960}
                    height={648}
                    loading="lazy"
                    decoding="async"
                    className="h-auto w-full rounded-xl object-cover"
                  />
                </div>
                <div className="absolute bottom-0 right-0 w-[34%] max-w-[175px] rotate-[4deg] overflow-hidden rounded-xl border-2 border-[#e6c680]/60 bg-[#0f2e21] shadow-hard-lg">
                  <img
                    src="/intro/shot-citybook-cover.webp"
                    alt="Closed hardcover Chennai City Book cover"
                    width={540}
                    height={734}
                    loading="lazy"
                    decoding="async"
                    className="h-auto w-full object-cover"
                  />
                </div>
                <p className="mt-2 font-mono text-[9.5px] text-muted-foreground">
                  Photos inside City Book retain Wikimedia Commons author &amp; licence credits.
                </p>
              </div>
            }
          />

          <EditorialStop
            index="04"
            stopIdx={4}
            activeIndex={activeIndex}
            eyebrow="Shared schedule"
            title="Build days and vote together."
            body="Arrange stops across days, mark who’s in or out, and settle undecided spots with group voting before locking them into the schedule."
            chips={["Shared itinerary", "Drag & reorder", "Idea voting", "Offline Today"]}
            align="right"
            pinTone="secondary"
            reduce={reduce}
            visual={
              <div className="intro-postcard mx-auto max-w-md rounded-3xl border border-line bg-card p-5 shadow-hard-sm">
                <div className="flex items-center justify-between border-b border-dashed border-line pb-3">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="size-4 text-primary" aria-hidden />
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wider">
                      Day 02 · Itinerary
                    </span>
                  </div>
                  <span className="stamp rotate-[3deg] border-primary/70 px-2 py-0.5 text-[9px] text-primary">
                    Open vote
                  </span>
                </div>
                <div className="mt-3 space-y-2.5">
                  {[
                    { time: "09:00", place: "Fort St. George visit", meta: "Confirmed", icon: Check },
                    { time: "12:30", place: "Local tiffin spot", meta: "4 votes", icon: Vote },
                    { time: "17:00", place: "Marina Beach walk", meta: "In · Out", icon: Navigation },
                  ].map((row) => {
                    const Icon = row.icon;
                    return (
                      <div
                        key={row.place}
                        className="flex items-center gap-3 rounded-2xl border border-line/60 bg-muted/40 px-3.5 py-2.5"
                      >
                        <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                          {row.time}
                        </span>
                        <span className="flex-1 text-sm font-semibold text-foreground">
                          {row.place}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 font-mono text-[10px] text-primary">
                          <Icon className="size-3" aria-hidden /> {row.meta}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            }
          />

          <EditorialStop
            index="05"
            stopIdx={5}
            activeIndex={activeIndex}
            eyebrow="Replanning"
            title="Plan B when weather or delays hit."
            body="When rain or delays interrupt a day, review indoor swaps and propose changes. Nothing overwrites the schedule until your group meets the approval threshold you set."
            chips={["Weather alerts", "Delay shifts", "50%–90% threshold", "Manual Change plan"]}
            align="left"
            pinTone="sun"
            reduce={reduce}
            visual={
              <div className="overflow-hidden rounded-3xl border border-line bg-card p-3 shadow-hard-sm">
                <div className="overflow-hidden rounded-2xl">
                  <PlanBWeatherArt className="h-auto w-full" />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 pb-1">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Shuffle className="size-4 text-primary" aria-hidden />
                    <span>Swap outdoor walk → museum</span>
                  </div>
                  <span className="rounded-full bg-sun/60 px-2.5 py-0.5 font-mono text-[10px] font-bold text-sun-foreground">
                    Group approves
                  </span>
                </div>
              </div>
            }
          />

          <EditorialStop
            index="06"
            stopIdx={6}
            activeIndex={activeIndex}
            eyebrow="Flexible groups"
            title="Split & Regroup without losing anyone."
            body="Half the crew wants temples, half wants cafés? Branch out with separate plans and cost estimates, then meet back at one shared pin and time."
            chips={["Subgroup branches", "Separate estimates", "Meeting point"]}
            align="right"
            pinTone="secondary"
            reduce={reduce}
            visual={
              <div className="overflow-hidden rounded-3xl border border-line bg-card p-2.5 shadow-hard-sm">
                <SplitRegroupArt className="h-auto w-full rounded-2xl" />
                <div className="flex items-center justify-between gap-2 px-2 pb-1 pt-2.5 font-mono text-[10px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <GitBranch className="size-3.5 text-primary" aria-hidden /> Group A &amp; Group B
                  </span>
                  <span>Regroup · 18:00</span>
                </div>
              </div>
            }
          />

          <EditorialStop
            index="07"
            stopIdx={7}
            activeIndex={activeIndex}
            eyebrow="Money & UPI"
            title="Fair splits, road costs, and calm UPI settle-up."
            body="Split expenses strictly by who joined, estimate road-trip fuel and tolls in ₹, pay with a UPI QR or Copy ID, and mark settled only after the receiver confirms."
            chips={["en-IN ₹ splits", "Fuel & tolls", "UPI QR & Cash", "Receiver confirms"]}
            align="left"
            pinTone="primary"
            reduce={reduce}
            visual={
              <div className="intro-ticket mx-auto max-w-sm overflow-hidden rounded-2xl border border-line bg-card shadow-hard-sm">
                <div className="flex items-center justify-between border-b border-dashed border-line px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <ReceiptText className="size-4 text-primary" aria-hidden />
                    <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      Settlement receipt
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground">INR · UPI</span>
                </div>
                <div className="space-y-3 px-5 py-4">
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm text-muted-foreground">Amount due</span>
                    <span className="font-mono text-3xl font-bold tracking-tight text-foreground tabular-nums">
                      ₹1,240
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[9.5px] font-semibold">
                    <span className="rounded-lg bg-primary/12 py-1.5 text-center text-primary">UPI QR</span>
                    <span className="rounded-lg bg-muted py-1.5 text-center text-foreground">Copy ID</span>
                    <span className="rounded-lg bg-muted py-1.5 text-center text-foreground">Cash</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-dashed border-line pt-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <Fuel className="size-3.5" aria-hidden /> Road calculator
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-primary">
                      <CheckCircle2 className="size-3.5" aria-hidden /> No PINs ever
                    </span>
                  </div>
                </div>
              </div>
            }
          />

          <EditorialStop
            index="08"
            stopIdx={8}
            activeIndex={activeIndex}
            eyebrow="Private chat"
            title="Keep trip talk inside the room."
            body="Real-time group chat with replies, reactions, photos, mute controls, and admin tools to pin up to three messages straight onto Today or send announcements."
            chips={["Replies & reactions", "Photo sharing", "Pinned on Today", "Admin controls"]}
            align="right"
            pinTone="sky"
            reduce={reduce}
            visual={
              <div className="mx-auto max-w-md space-y-2.5 rounded-3xl border border-line bg-card p-4 shadow-hard-sm sm:p-5">
                <div className="flex items-center gap-2 rounded-2xl border border-primary/30 bg-primary/8 px-3 py-2 text-xs">
                  <Pin className="size-3.5 shrink-0 text-primary" aria-hidden />
                  <span className="flex-1 truncate font-medium text-foreground">
                    Pinned: Meet at Marina Beach gate at 06:15
                  </span>
                </div>
                <div className="rounded-2xl bg-muted/55 px-3.5 py-2.5">
                  <p className="font-mono text-[10px] text-muted-foreground">Priya · 18:42</p>
                  <p className="mt-0.5 text-sm text-foreground">Reached the café — window table saved!</p>
                </div>
                <div className="ml-6 rounded-2xl border border-line/70 bg-background px-3.5 py-2.5">
                  <p className="inline-flex items-center gap-1 font-mono text-[9.5px] text-muted-foreground">
                    <Reply className="size-3" aria-hidden /> Replying to Priya
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-foreground">Walking over in 5 minutes.</p>
                </div>
                <div className="flex items-center justify-between pt-1 font-mono text-[10px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle className="size-3.5 text-primary" aria-hidden /> Live room chat
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <BellOff className="size-3" aria-hidden /> Mute anytime
                  </span>
                </div>
              </div>
            }
          />

          <EditorialStop
            index="09"
            stopIdx={9}
            activeIndex={activeIndex}
            eyebrow="Play & keepsakes"
            title="The fun bits that make a trip memorable."
            body="Swipe-to-vote decks, Spin the Wheel, Scratch to Reveal nearby gems, 3D route flyovers, passport stamps on check-in, Trip Comic strips, and group games like bingo, quiz, and charades."
            chips={["Swipe-to-vote", "Spin & Scratch", "3D Flyover", "Passport & Comic"]}
            align="left"
            pinTone="sun"
            reduce={reduce}
            visual={
              <div className="grid grid-cols-[1fr_1.15fr] items-center gap-3 sm:gap-4">
                <div className="overflow-hidden rounded-2xl border border-line bg-[#123223] p-1 shadow-hard-sm">
                  <img
                    src="/intro/shot-citybook-mobile.webp"
                    alt="Mobile City Book view showing Edward Elliot's Beach with Add to trip and Navigate buttons"
                    width={480}
                    height={740}
                    loading="lazy"
                    decoding="async"
                    className="h-auto w-full rounded-xl object-cover"
                  />
                </div>
                <div className="space-y-2.5">
                  {[
                    { icon: Sparkles, label: "Swipe-to-vote", sub: "Match celebrations", tone: "bg-sky/35 dark:bg-sky/18" },
                    { icon: Dice5, label: "Spin & Scratch", sub: "Undecided picks", tone: "bg-sun/45 dark:bg-sun/18" },
                    { icon: BookOpen, label: "Passport & Comic", sub: "Stamps & strips", tone: "bg-lime/55 dark:bg-primary/18" },
                    { icon: MapPin, label: "3D Flyover", sub: "Route sweep", tone: "bg-secondary/45 dark:bg-secondary/18" },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.label}
                        className={cn(
                          "flex items-center gap-2.5 rounded-2xl border border-line/60 px-3 py-2.5",
                          item.tone,
                        )}
                      >
                        <Icon className="size-4 shrink-0 text-foreground" aria-hidden />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-foreground">{item.label}</p>
                          <p className="truncate text-[10.5px] text-muted-foreground">{item.sub}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            }
          />

            {/* 4. HOW IT WORKS IN THREE STEPS — Boarding-pass junction */}
            <section
              id="stop-how"
              aria-labelledby="intro-how"
              className="relative grid scroll-mt-24 grid-cols-[36px_1fr] items-start gap-x-4 py-14 sm:py-20 lg:grid-cols-1 lg:gap-x-0"
            >
              <div className="flex justify-center pt-0.5 lg:hidden">
                <StationNode
                  id="stop-how"
                  label="✓"
                  title="How it works"
                  tone="primary"
                  isPassed={activeIndex > 10}
                  isCurrent={activeIndex === 10}
                  reduce={reduce}
                />
              </div>

              <div className="min-w-0 space-y-6">
                <div className="flex flex-col items-start gap-3 lg:items-center lg:text-center">
                  <div className="hidden lg:block">
                    <StationNode
                      id="stop-how"
                      label="✓"
                      title="How it works"
                      tone="primary"
                      isPassed={activeIndex > 10}
                      isCurrent={activeIndex === 10}
                      reduce={reduce}
                    />
                  </div>
                  <div className="relative z-20 space-y-2 rounded-2xl bg-background px-1 py-1 lg:px-6 lg:py-2">
                    <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] text-primary">
                      How it works
                    </p>
                    <h2 id="intro-how" className="font-brand text-3xl font-bold tracking-[-0.025em] sm:text-4xl">
                      Three steps from idea to recap.
                    </h2>
                  </div>
                </div>

                <div className="relative z-20 overflow-hidden rounded-3xl border border-line bg-card shadow-hard-sm">
                  <div className="grid divide-y divide-dashed divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
                    {HOW_IT_WORKS.map((step) => (
                      <div key={step.step} className="flex flex-col justify-between gap-4 p-6">
                        <div className="flex items-center justify-between">
                          <span className={cn("inline-flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-[0.16em]", step.accent)}>
                            <span className={cn("size-2 rounded-full", step.dot)} aria-hidden />
                            {step.code}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">{step.step}</span>
                        </div>
                        <div className="space-y-1.5">
                          <h3 className="text-lg font-bold tracking-tight text-foreground">
                            {step.title}
                          </h3>
                          <p className="text-sm leading-relaxed text-muted-foreground">
                            {step.body}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* 5. PRIVACY */}
            <section
              id="stop-privacy"
              aria-labelledby="intro-privacy"
              className="relative grid scroll-mt-24 grid-cols-[36px_1fr] items-start gap-x-4 py-14 sm:py-20 lg:grid-cols-[1fr_88px_1fr] lg:items-center lg:gap-x-8"
            >
              <div className="flex justify-center pt-0.5 lg:hidden">
                <StationNode
                  id="stop-privacy"
                  label="§"
                  title="Privacy by default"
                  tone="primary"
                  anchor="end"
                  isPassed={activeIndex > 11}
                  isCurrent={activeIndex === 11}
                  reduce={reduce}
                />
              </div>

              <motion.div
                initial={reduce ? undefined : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.5 }}
                className="col-start-2 min-w-0 lg:col-start-1 lg:row-start-1"
              >
                <div className="overflow-hidden rounded-3xl border border-line bg-[#f4efe3] p-2 shadow-hard-sm dark:bg-[#23232c]">
                  <PrivacyCompassArt className="h-auto w-full rounded-2xl" />
                </div>
              </motion.div>

              <div className="hidden justify-center lg:col-start-2 lg:row-start-1 lg:flex">
                <StationNode
                  id="stop-privacy"
                  label="§"
                  title="Privacy by default"
                  tone="primary"
                  anchor="end"
                  branch="right"
                  isPassed={activeIndex > 11}
                  isCurrent={activeIndex === 11}
                  reduce={reduce}
                />
              </div>

              <div className="col-start-2 mt-6 min-w-0 space-y-5 lg:col-start-3 lg:row-start-1 lg:mt-0">
                <div className="space-y-2.5">
                  <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] text-primary">
                    Privacy by default
                  </p>
                  <h2 id="intro-privacy" className="font-brand text-3xl font-bold leading-[1.06] tracking-[-0.025em] sm:text-4xl">
                    Built for people you actually travel with.
                  </h2>
                </div>

                <ul className="divide-y divide-line/70 border-y border-line/70">
                  {PRIVACY_POINTS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.title} className="flex items-start gap-3.5 py-4">
                        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                          <Icon className="size-4" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-foreground">{item.title}</h3>
                          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                            {item.body}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <Link
                  href="/privacy"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline underline-offset-4 hover:opacity-80"
                >
                  Read the full privacy policy <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              </div>
            </section>
          </div>
        </div>

        {/* 6. FINAL CALL TO ACTION */}
        <section className="mx-auto w-full max-w-4xl px-5 py-16 text-center sm:px-8 sm:py-24">
          <motion.div
            initial={reduce ? undefined : { opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.5 }}
            className="space-y-6"
          >
            <span className="stamp -rotate-2 border-primary/70 text-[10px] text-primary">
              All stops ready
            </span>
            <h2 className="font-brand text-4xl font-bold leading-[1.02] tracking-[-0.03em] text-foreground sm:text-5xl">
              Ready for your next trip<span className="text-primary">?</span>
            </h2>
            <p className="mx-auto max-w-md text-[15px] leading-relaxed text-muted-foreground">
              Open a private room in seconds — or join a friend with their 8-character code.
            </p>
            <div className="flex flex-col items-center justify-center gap-3 pt-2 sm:flex-row">
              <button
                type="button"
                onClick={() => handleLeave(startHref)}
                className="group inline-flex h-13 w-full max-w-xs items-center justify-between gap-4 rounded-2xl bg-primary pl-6 pr-2.5 text-sm font-bold text-primary-foreground shadow-hard-sm transition-transform duration-150 hover:-translate-y-0.5 sm:w-auto sm:justify-center"
              >
                <span>Start a trip</span>
                <span className="flex size-8 items-center justify-center rounded-xl bg-white text-[#17171d] transition-transform duration-150 group-hover:translate-x-0.5">
                  <ArrowRight className="size-4" aria-hidden />
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleLeave(joinHref)}
                className="inline-flex h-13 w-full max-w-xs items-center justify-center gap-2 rounded-2xl border border-line bg-card px-6 text-sm font-semibold text-foreground shadow-hard-xs transition-colors hover:bg-muted sm:w-auto"
              >
                <KeyRound className="size-4 text-primary" aria-hidden />
                Join with code
              </button>
            </div>
            <div>
              <button
                type="button"
                onClick={() => handleLeave(skipHref)}
                className="text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
              >
                {isAbout ? "Back to app" : "Skip straight to sign in"}
              </button>
            </div>
          </motion.div>
        </section>
      </main>

      {/* Clean hairline footer (no cards) */}
      <footer className="relative z-10 border-t border-line/70 bg-background">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-10 sm:px-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <Wordmark compact />
            <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
              <button type="button" onClick={() => handleLeave(startHref)} className="transition-colors hover:text-foreground">
                Start a trip
              </button>
              <Link href="/join" onClick={() => markIntroSeen()} className="transition-colors hover:text-foreground">
                Join with code
              </Link>
              <Link href="/whats-new" className="transition-colors hover:text-foreground">
                What’s new (v{APP_VERSION})
              </Link>
              <Link href="/privacy" className="transition-colors hover:text-foreground">
                Privacy Policy
              </Link>
            </nav>
          </div>
          <div className="flex flex-col gap-2 border-t border-line/50 pt-5 text-xs leading-relaxed text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} Quorum. Plan together. Travel your way. Settle fairly.</p>
            <p>
              Map data © OpenStreetMap contributors · OpenFreeMap · Geoapify · Wikipedia / Wikimedia Commons
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
