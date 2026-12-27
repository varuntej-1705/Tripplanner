"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  ChevronDown,
  KeyRound,
  LogOut,
  MapPin,
  Menu,
  Plus,
  RotateCcw,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { signOutAction } from "@/app/actions/auth";
import { Wordmark } from "@/components/brand";
import { TravelBadgePill } from "@/components/profile-fields";
import { ThemeToggle } from "@/components/theme";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  useAction,
  useBackend,
  useMe,
  useProfiles,
} from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

const ACCENT_SWATCHES: Record<string, string> = {
  persimmon: "bg-primary",
  cobalt: "bg-secondary",
  lime: "bg-lime",
  sky: "bg-sky",
  sun: "bg-sun",
  ink: "bg-foreground",
};

/**
 * Account menu: identity, sample-mode "preview as" switcher, profile editor, sign out.
 */
export function UserMenu({ align = "end" }: { align?: "start" | "end" }) {
  const backend = useBackend();
  const { data: me } = useMe();
  const { data: profiles } = useProfiles();
  const router = useRouter();

  const signInAs = useAction((userId: string) => backend.signInAs(userId), {
    success: (_result, userId) => `Now previewing as ${profiles?.find((x) => x.id === userId)?.displayName ?? "member"}`,
  });
  const signOut = useAction(
    async () => {
      await signOutAction();
      await backend.signOut();
    },
    {
      onSuccess: () => {
        router.push("/");
        router.refresh();
      },
      success: "Signed out",
    },
  );

  const resetSample = () => {
    try {
      window.localStorage.removeItem("quorum-sample-state-v1");
      window.localStorage.removeItem("quorum-sample-budgets-v1");
      window.localStorage.removeItem("quorum-sample-user-v1");
      window.location.href = new URL("/trips", window.location.origin).toString();
    } catch {
      toast.error("Couldn't reset local data in this browser.");
    }
  };

  if (!me) {
    return (
      <Button asChild variant="outline" size="sm">
        <Link href="/login">Sign in</Link>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex h-11 items-center gap-2 rounded-2xl border border-line bg-card px-1.5 pr-2.5 text-sm font-semibold text-card-foreground shadow-hard-xs transition-transform hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            aria-label={`Account menu for ${me.displayName}`}
          >
            <Avatar name={me.displayName} tone={me.accent} src={me.avatarUrl} size="sm" />
            <span className="hidden max-w-28 truncate sm:inline">{me.displayName.split(" ")[0]}</span>
            <ChevronDown className="size-3.5 opacity-70" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align={align} className="w-64">
          <DropdownMenuLabel className="space-y-1 normal-case tracking-normal">
            <span className="block font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Signed in as</span>
            <span className="block truncate text-sm font-bold text-foreground">{me.displayName}</span>
            {me.email ? <span className="block truncate text-xs font-normal text-muted-foreground">{me.email}</span> : null}
            {me.travelBadge ? <TravelBadgePill badge={me.travelBadge} className="mt-1" /> : null}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => router.push("/profile")}>
            <UserRound aria-hidden /> View profile
          </DropdownMenuItem>
          {backend.kind === "sample" && profiles?.length ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Switch account</DropdownMenuLabel>
              {profiles.map((p) => (
                <DropdownMenuItem
                  key={p.id}
                  disabled={p.id === me.id || signInAs.pending}
                  onSelect={() => {
                    void signInAs.run(p.id);
                  }}
                  className="gap-2.5"
                >
                  <Avatar name={p.displayName} tone={p.accent} size="xs" />
                  <span className="flex-1 truncate">{p.displayName}</span>
                  {p.id === me.id ? <Check className="size-4 text-primary" aria-hidden /> : null}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={resetSample}>
                <RotateCcw aria-hidden /> Reset local data
              </DropdownMenuItem>
            </>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              void signOut.run();
            }}
            disabled={signOut.pending}
          >
            <LogOut aria-hidden /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
  );
}

/** Top bar used on pages outside a trip (landing, trips list, new trip, join, login). */
export function AppHeader({
  children,
  showWordmark = true,
  className,
}: {
  children?: React.ReactNode;
  showWordmark?: boolean;
  className?: string;
}) {
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  return (
    <>
      <header
        className={cn(
          "no-print sticky top-0 z-40 border-b border-line/70 bg-background/92 backdrop-blur-sm supports-[backdrop-filter]:bg-background/80",
          "transition-colors duration-200",
          className,
        )}
      >
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
          {showWordmark ? (
            <Link
              href="/"
              className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
              aria-label="Quorum home"
            >
              <Wordmark compact />
            </Link>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            {/* Mobile menu button - hidden on desktop, visible on mobile */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
              className="rounded-xl bg-card/70 hover:bg-muted md:hidden"
            >
              <Menu className="size-4.5" aria-hidden />
            </Button>

            <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
              <Link
                href="/friends"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Users className="size-3.5" aria-hidden /> Friends
              </Link>
              <Link
                href="/profile"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <UserRound className="size-3.5" aria-hidden /> Profile
              </Link>
            </nav>

            {children}
            <ThemeToggle />
            <UserMenu />
          </div>
        </div>
      </header>

      {/* Mobile drawer rendered outside <header> so backdrop-blur never traps fixed positioning */}
      {mobileOpen ? (
        <div
          className="no-print fixed inset-0 z-[60] flex bg-background md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div className="flex h-full w-full flex-col px-6 py-5">
            <div className="flex items-center justify-between border-b border-line/70 pb-4">
              <Link href="/" onClick={() => setMobileOpen(false)} aria-label="Quorum home">
                <span className="font-brand text-2xl font-bold tracking-[-0.03em] text-foreground">
                  Quorum<span className="text-primary">.</span>
                </span>
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close navigation"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl"
              >
                <X className="size-5" aria-hidden />
              </Button>
            </div>
            <nav className="mt-6 flex-1" aria-label="Mobile navigation">
              <ul className="space-y-2">
                <li>
                  <Link
                    href="/trips"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-3 rounded-2xl px-4 py-3 text-base font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <MapPin className="size-4.5 text-primary" aria-hidden />
                    Trips
                  </Link>
                </li>
                <li>
                  <Link
                    href="/join"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-3 rounded-2xl px-4 py-3 text-base font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <KeyRound className="size-4.5 text-amber-600 dark:text-sun" aria-hidden />
                    Join with code
                  </Link>
                </li>
                <li>
                  <Link
                    href="/friends"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-3 rounded-2xl px-4 py-3 text-base font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <Users className="size-4.5 text-pink-600 dark:text-sky" aria-hidden />
                    Friends
                  </Link>
                </li>
                <li>
                  <Link
                    href="/profile"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-3 rounded-2xl px-4 py-3 text-base font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <UserRound className="size-4.5 text-primary" aria-hidden />
                    Profile
                  </Link>
                </li>
                <li>
                  <Link
                    href="/trips/new"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-3 rounded-2xl px-4 py-3 text-base font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <Plus className="size-4.5 text-violet-600 dark:text-secondary" aria-hidden />
                    New trip
                  </Link>
                </li>
              </ul>
            </nav>
          </div>
        </div>
      ) : null}
    </>
  );
}

export { ACCENT_SWATCHES };