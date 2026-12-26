"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  CloudRain,
  Lightbulb,
  Map as MapIcon,
  ReceiptText,
  Settings,
  Sparkles,
  Sun,
  Ticket,
  WifiOff,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { ThemeToggle } from "@/components/theme";
import { UserMenu } from "@/components/app-header";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { TripProvider, useTrip } from "@/components/trip/trip-context";
import { useMe, useOnline, useTripBundle } from "@/lib/hooks/provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { coverOf, tripPhase } from "@/lib/cover";
import { formatDateRange } from "@/lib/domain/time";
import { loadTodaySnapshot, type OfflineSnapshot } from "@/lib/offline/snapshot";
import { cn } from "@/lib/utils";

const PRIMARY_NAV_ITEMS = [
  { key: "plan", label: "Plan", href: "", icon: CalendarDays },
  { key: "ideas", label: "Ideas", href: "/ideas", icon: Lightbulb },
  { key: "money", label: "Money", href: "/money", icon: ReceiptText },
  { key: "map", label: "Map", href: "/map", icon: MapIcon },
  { key: "settings", label: "Settings", href: "/settings", icon: Settings },
] as const;

const MORE_NAV_ITEMS = [
  { key: "today", label: "Today", href: "/today", icon: Sun },
  { key: "planb", label: "Plan B", href: "/plan-b", icon: CloudRain },
  { key: "vault", label: "Vault", href: "/vault", icon: Ticket },
  { key: "recap", label: "Recap", href: "/recap", icon: Sparkles },
] as const;

export default function TripLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ id: string }>();
  const tripId = typeof params.id === "string" ? params.id : Array.isArray(params.id) ? params.id[0] : "";
  const pathname = usePathname();
  const router = useRouter();
  const online = useOnline();
  const { data: me, isPending: mePending } = useMe();
  const bundleQuery = useTripBundle(me ? tripId : undefined);
  const [snapshot, setSnapshot] = React.useState<OfflineSnapshot | null | undefined>(undefined);
  const isTodayRoute = pathname === `/trips/${tripId}/today`;
  const needsSnapshot = !!me && !!tripId && (bundleQuery.isError || (!online && !bundleQuery.data));

  React.useEffect(() => {
    if (mePending) return;
    if (me === null) {
      const next = pathname && pathname.startsWith("/") && !pathname.startsWith("//") ? pathname : "/trips";
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    }
  }, [me, mePending, pathname, router]);

  React.useEffect(() => {
    if (!needsSnapshot || !me) return;
    let cancelled = false;
    void loadTodaySnapshot(tripId).then((snap) => {
      if (cancelled) return;
      setSnapshot(snap && snap.userId === me.id ? snap : null);
    });
    return () => {
      cancelled = true;
    };
  }, [needsSnapshot, me, tripId]);

  const offlineMode = needsSnapshot && isTodayRoute && snapshot && me && snapshot.userId === me.id ? snapshot : null;

  if (mePending || (!me && !bundleQuery.isError)) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6">
        <Spinner className="size-6" label="Loading" />
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">Opening the trip room…</p>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <p className="text-sm text-muted-foreground">Taking you to sign in…</p>
          <Button asChild className="mt-3">
            <Link href={`/login?next=${encodeURIComponent(pathname || "/trips")}`}>Sign in</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (bundleQuery.isPending && !offlineMode) return <TripShellSkeleton />;
  if (isTodayRoute && needsSnapshot && snapshot === undefined) return <TripShellSkeleton />;

  if (bundleQuery.isError && !offlineMode) {
    const message = bundleQuery.error instanceof Error ? bundleQuery.error.message : "";
    const notMember = /not a member|no longer exists/i.test(message);
    return (
      <div className="flex min-h-dvh flex-col">
        <SimpleTopBar />
        <main id="main" className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-12">
          {notMember ? (
            <div className="rounded-2xl border-2 border-line bg-card p-7 text-center shadow-hard">
              <div className="mx-auto flex size-14 rotate-3 items-center justify-center rounded-2xl border-2 border-line bg-sun text-sun-foreground shadow-hard-sm">
                <Ticket className="size-6" aria-hidden />
              </div>
              <h1 className="mt-4 font-display text-3xl uppercase leading-none tracking-wide">No ticket for this room</h1>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {message.includes("no longer exists")
                  ? "This trip doesn’t exist anymore — it may have been deleted by its owner."
                  : "You’re not a member of this trip. Ask for an invite link, or switch to the right account."}
              </p>
              <Button asChild className="mt-5">
                <Link href="/trips">Back to my trips</Link>
              </Button>
            </div>
          ) : isTodayRoute && snapshot === null ? (
            <ErrorState
              title="Today isn’t saved on this device yet"
              description="You’re offline and there’s no saved copy of today’s plan for this account. Reconnect once to save it, then it’ll be here next time."
              onRetry={() => void bundleQuery.refetch()}
              retryLabel="Try again"
            />
          ) : (
            <ErrorState
              title="Couldn’t open this trip"
              description={message || "The trip didn’t load. Check your connection and try again."}
              onRetry={() => void bundleQuery.refetch()}
            />
          )}
          <Button asChild variant="ghost" className="mx-auto mt-4">
            <Link href="/trips"><ArrowLeft aria-hidden /> All trips</Link>
          </Button>
        </main>
      </div>
    );
  }

  if (offlineMode) {
    return (
      <TripProvider bundle={offlineMode.bundle} me={me}>
        <TripChrome offlineSince={offlineMode.savedAt}>{children}</TripChrome>
      </TripProvider>
    );
  }

  return (
    <TripProvider bundle={bundleQuery.data!} me={me}>
      <TripChrome>{children}</TripChrome>
    </TripProvider>
  );
}

function SimpleTopBar() {
  return (
    <header className="no-print sticky top-0 z-40 border-b-2 border-line bg-background/92 backdrop-blur-sm">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
        <Link href="/trips" className="inline-flex items-center gap-1.5 text-sm font-semibold hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> My trips
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

function TripChrome({ children, offlineSince }: { children: React.ReactNode; offlineSince?: string }) {
  const { bundle, tripId, roster } = useTrip();
  const queryClient = useQueryClient();
  const { trip } = bundle;
  const cover = coverOf(trip.cover);
  const phase = tripPhase(trip);
  const openIdeas = bundle.suggestions.filter((s) => s.status === "open").length;

  // Live member list & join-request updates via Supabase Realtime in remote mode.
  // (Sample mode syncs live across tabs via BroadcastChannel + storage events.)
  React.useEffect(() => {
    if (bundle.isSample || !isSupabaseConfigured()) return;
    let cancelled = false;
    try {
      const supabase = createSupabaseBrowserClient();
      const channel = supabase
        .channel(`trip-room-${tripId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "trip_members", filter: `trip_id=eq.${tripId}` },
          () => {
            if (!cancelled) {
              void queryClient.invalidateQueries({ queryKey: ["trip", tripId] });
              void queryClient.invalidateQueries({ queryKey: ["trips"] });
            }
          },
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "join_requests", filter: `trip_id=eq.${tripId}` },
          () => {
            if (!cancelled) {
              void queryClient.invalidateQueries({ queryKey: ["joinRequests", tripId] });
            }
          },
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "settlements", filter: `trip_id=eq.${tripId}` },
          () => {
            if (!cancelled) {
              void queryClient.invalidateQueries({ queryKey: ["trip", tripId] });
              void queryClient.invalidateQueries({ queryKey: ["payeeUpi"] });
            }
          },
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "settlement_reminders", filter: `trip_id=eq.${tripId}` },
          () => {
            if (!cancelled) {
              void queryClient.invalidateQueries({ queryKey: ["trip", tripId] });
            }
          },
        )
        .subscribe();
      return () => {
        cancelled = true;
        void supabase.removeChannel(channel);
      };
    } catch {
      return undefined;
    }
  }, [bundle.isSample, queryClient, tripId]);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="no-print sticky top-0 z-40 border-b border-line/70 bg-background/94 backdrop-blur-sm supports-[backdrop-filter]:bg-background/85">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-3 sm:gap-3 sm:px-6">
          <Link
            href="/trips"
            aria-label="Back to all trips"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-card text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ArrowLeft className="size-4" aria-hidden />
          </Link>
          <span
            aria-hidden
            className={cn(
              "hidden size-10 shrink-0 items-center justify-center rounded-xl font-sans text-lg font-bold uppercase sm:flex",
              cover.bg,
              cover.fg,
            )}
          >
            {trip.destinationName.slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1">
            <Link href={`/trips/${tripId}`} className="block truncate rounded-md font-sans text-lg font-bold leading-tight tracking-tight hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-xl">
              {trip.name}
            </Link>
            <p className="mt-0.5 hidden truncate font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground sm:block">
              {trip.destinationName} · {formatDateRange(trip.startDate, trip.endDate)} · {phase.short}
            </p>
          </div>
          <div className="hidden items-center -space-x-2 md:flex" aria-label={`${roster.length} travellers`}>
            {roster.slice(0, 4).map(({ profile }) => (
              <Avatar key={profile.id} name={profile.displayName} tone={profile.accent} src={profile.avatarUrl} size="sm" className="ring-2 ring-background" />
            ))}
            {roster.length > 4 ? (
              <span className="flex size-8 items-center justify-center rounded-full border border-line bg-card font-mono text-[10px] font-bold ring-2 ring-background">
                +{roster.length - 4}
              </span>
            ) : null}
          </div>
          <ThemeToggle className="hidden sm:inline-flex" />
          <UserMenu />
        </div>

        {/* Clean tab nav: 5 core tabs + More dropdown for secondary tools */}
        <nav aria-label="Trip sections" className="border-t border-line/60 bg-background/70">
          <div className="mx-auto flex w-full max-w-6xl items-center gap-1 px-2 sm:px-4">
            <ul className="scrollbar-none flex flex-1 items-center gap-1 overflow-x-auto py-1.5">
              {PRIMARY_NAV_ITEMS.map((item) => (
                <TripNavItem
                  key={item.key}
                  item={item}
                  tripId={tripId}
                  badge={item.key === "ideas" ? openIdeas : 0}
                />
              ))}
              <li className="shrink-0">
                <MoreTripMenu
                  tripId={tripId}
                  openProposals={bundle.proposals.filter((p) => p.status === "open" && p.dayId).length}
                />
              </li>
            </ul>
          </div>
        </nav>
      </header>

      {offlineSince ? (
        <div role="status" className="no-print border-b-2 border-line bg-sun px-4 py-2 text-center font-mono text-[11px] font-semibold uppercase tracking-wider text-sun-foreground">
          <WifiOff className="mr-1.5 inline size-3.5 align-[-2px]" aria-hidden />
          Offline — showing today’s plan saved {new Date(offlineSince).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
        </div>
      ) : null}

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-6 sm:px-6 lg:pt-8">
        {children}
      </main>
    </div>
  );
}

function TripNavItem({
  item,
  tripId,
  badge,
}: {
  item: (typeof PRIMARY_NAV_ITEMS)[number];
  tripId: string;
  badge: number;
}) {
  const pathname = usePathname();
  const base = `/trips/${tripId}`;
  const href = base + item.href;
  const active = item.href === "" ? pathname === base || pathname === `${base}/` : pathname === href || pathname.startsWith(href + "/");
  const Icon = item.icon;
  return (
    <li className="shrink-0">
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring sm:text-[13px]",
          active
            ? "bg-primary text-primary-foreground"
            : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {item.label}
        {badge > 0 ? (
          <span
            className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-sun px-1 font-mono text-[10px] font-bold leading-none text-sun-foreground"
            aria-label={`${badge} open`}
          >
            {badge}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

function MoreTripMenu({ tripId, openProposals }: { tripId: string; openProposals: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const base = `/trips/${tripId}`;
  const activeItem = MORE_NAV_ITEMS.find((item) => {
    const href = base + item.href;
    return pathname === href || pathname.startsWith(href + "/");
  });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring sm:text-[13px]",
            activeItem
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {activeItem ? activeItem.label : "More"}
          {openProposals > 0 && !activeItem ? (
            <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-sun px-1 font-mono text-[10px] font-bold leading-none text-sun-foreground">
              {openProposals}
            </span>
          ) : null}
          <ChevronDown className="size-3.5 opacity-80" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {MORE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const href = base + item.href;
          const isCurrent = pathname === href || pathname.startsWith(href + "/");
          return (
            <DropdownMenuItem
              key={item.key}
              onSelect={() => router.push(href)}
              className={cn("gap-2.5", isCurrent && "bg-muted font-bold")}
            >
              <Icon className="size-4" aria-hidden />
              <span className="flex-1">{item.label}</span>
              {item.key === "planb" && openProposals > 0 ? (
                <span className="rounded-full bg-sun px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-sun-foreground">
                  {openProposals}
                </span>
              ) : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TripShellSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading trip room…</span>
      <div className="h-16 border-b-2 border-line bg-background/90">
        <div className="mx-auto flex h-full max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Skeleton className="size-10 shrink-0" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="hidden h-3 w-64 sm:block" />
          </div>
          <Skeleton className="size-10 rounded-full" />
        </div>
      </div>
      <div className="border-b-2 border-line/10">
        <div className="mx-auto flex max-w-6xl gap-2 overflow-hidden px-4 py-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-20 shrink-0 rounded-lg" />
          ))}
        </div>
      </div>
      <div className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        <div className="space-y-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-11 w-72 max-w-full" />
        </div>
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-44 shrink-0 rounded-2xl sm:w-52" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full rounded-2xl" />
            ))}
          </div>
          <div className="space-y-3">
            <Skeleton className="h-56 w-full rounded-2xl" />
            <Skeleton className="h-40 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );
}
