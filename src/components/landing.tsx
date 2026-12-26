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
import { motion, useReducedMotion } from "motion/react";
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

function greetingFor(now: Date): string {
  const hour = now.getHours();
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function Landing() {
  const { data: me } = useMe();
  const reduce = useReducedMotion();
  const isSample = backendKind() === "sample";
  const [greeting, setGreeting] = React.useState("Welcome");
  const [joinOpen, setJoinOpen] = React.useState(false);

  React.useEffect(() => {
    const id = window.setTimeout(() => setGreeting(greetingFor(new Date())), 0);
    return () => window.clearTimeout(id);
  }, []);

  const firstName = me?.displayName?.trim().split(/\s+/)[0];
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
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground">
      <AppHeader showWordmark={false} className="border-b-0 bg-background/90" />

      <main id="main" className="flex-1">
        {/* Hero: centered stylish app name followed by the signature line, keeping the pastel card style */}
        <section className="mx-auto flex w-full max-w-6xl flex-col items-center px-5 pb-12 pt-4 sm:px-8 sm:pb-16 sm:pt-8">
          <div className="flex w-full max-w-3xl flex-col items-center space-y-5 text-center">
            <motion.p
              {...motionProps(0)}
              className="inline-flex items-center gap-2 rounded-full border border-line/80 bg-card px-3.5 py-1.5 text-xs font-medium text-muted-foreground"
            >
              <span className="size-2 rounded-full bg-primary" aria-hidden />
              {firstName ? `${greeting}, ${firstName}` : greeting}
            </motion.p>

            <motion.div
              {...motionProps(0.05)}
              className="flex flex-col items-center gap-3 pt-1"
            >
              <LogoMark className="size-12 sm:size-14" />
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

          {/* Pastel preview card trio */}
          <motion.div
            {...motionProps(0.24)}
            className="mt-10 grid w-full max-w-4xl gap-4 lg:grid-cols-[1.15fr_0.85fr] lg:items-stretch"
          >
            <Link
              href={me || isSample ? "/trips/new" : "/login?next=/trips/new"}
              className="group flex flex-col justify-between rounded-3xl bg-primary p-6 text-primary-foreground shadow-hard-sm transition-transform duration-150 hover:-translate-y-0.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider opacity-75">
                    Create a trip room
                  </p>
                  <h2 className="mt-1.5 text-2xl font-bold tracking-tight">
                    Weekend in Jaipur
                  </h2>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-white text-[#17171d] transition-transform group-hover:translate-x-0.5">
                  <ArrowRight className="size-4" aria-hidden />
                </span>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#17171d]">
                  4 days
                </span>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#17171d]">
                  Shared map
                </span>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#17171d]">
                  Fair splits
                </span>
              </div>

              <div className="mt-6 flex items-center justify-between gap-3">
                <div className="flex -space-x-2" aria-hidden>
                  {["A", "R", "M", "K"].map((letter) => (
                    <span
                      key={letter}
                      className="flex size-8 items-center justify-center rounded-full border-2 border-primary bg-[#17171d] font-mono text-xs font-bold text-white"
                    >
                      {letter}
                    </span>
                  ))}
                  <span className="flex size-8 items-center justify-center rounded-full border-2 border-primary bg-white font-mono text-[10px] font-bold text-[#17171d]">
                    +3
                  </span>
                </div>
                <span className="text-xs font-semibold opacity-80">
                  Start planning
                </span>
              </div>
            </Link>

            <div className="grid grid-cols-3 gap-3.5">
              <button
                type="button"
                onClick={() => setJoinOpen(true)}
                className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-line/40 bg-sun p-4 text-left text-sun-foreground shadow-hard-xs transition-transform duration-150 hover:-translate-y-0.5 dark:border-transparent sm:p-5"
              >
                <span className="flex size-9 items-center justify-center rounded-xl bg-white text-[#17171d]">
                  <KeyRound className="size-4" aria-hidden />
                </span>
                <div>
                  <p className="text-xs font-medium opacity-75">Invite</p>
                  <p className="mt-0.5 text-sm font-bold leading-tight">Join code</p>
                </div>
              </button>

              <Link
                href={me || isSample ? "/friends" : "/login?next=/friends"}
                className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-line/40 bg-sky p-4 text-left text-sky-foreground shadow-hard-xs transition-transform duration-150 hover:-translate-y-0.5 dark:border-transparent sm:p-5"
              >
                <span className="flex size-9 items-center justify-center rounded-xl bg-white text-[#17171d]">
                  <Users className="size-4" aria-hidden />
                </span>
                <div>
                  <p className="text-xs font-medium opacity-75">People</p>
                  <p className="mt-0.5 text-sm font-bold leading-tight">Friends</p>
                </div>
              </Link>

              <Link
                href={enterHref}
                className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-line/40 bg-secondary p-4 text-left text-secondary-foreground shadow-hard-xs transition-transform duration-150 hover:-translate-y-0.5 dark:border-transparent sm:p-5"
              >
                <span className="flex size-9 items-center justify-center rounded-xl bg-white text-[#17171d]">
                  <ReceiptText className="size-4" aria-hidden />
                </span>
                <div>
                  <p className="text-xs font-medium opacity-75">Money</p>
                  <p className="mt-0.5 text-sm font-bold leading-tight">Splits</p>
                </div>
              </Link>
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
