"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  ChevronDown,
  ChevronUp,
  KeyRound,
  LogOut,
  MapPin,
  Plus,
  Pencil,
  RotateCcw,
  UserRound,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { signOutAction } from "@/app/actions/auth";
import { Wordmark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Input, Label } from "@/components/ui/input";
import {
  useAction,
  useBackend,
  useMe,
  useProfiles,
} from "@/lib/hooks/provider";
import { ACCENT_KEYS, type Profile } from "@/lib/data/types";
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
  const [editOpen, setEditOpen] = React.useState(false);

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
      toast.error("Couldn't reset the sample data in this browser.");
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
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex h-11 items-center gap-2 rounded-xl border-2 border-line bg-card px-1.5 pr-2.5 text-sm font-semibold text-card-foreground shadow-hard-xs transition-transform hover:-translate-y-px focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
            aria-label={`Account menu for ${me.displayName}`}
          >
            <Avatar name={me.displayName} tone={me.accent} size="sm" />
            <span className="hidden max-w-28 truncate sm:inline">{me.displayName.split(" ")[0]}</span>
            <ChevronDown className="size-3.5 opacity-70" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align={align} className="w-64">
          <DropdownMenuLabel className="normal-case tracking-normal">
            <span className="block font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Signed in as</span>
            <span className="mt-0.5 block truncate text-sm font-bold text-foreground">{me.displayName}</span>
            {me.email ? <span className="block truncate text-xs font-normal text-muted-foreground">{me.email}</span> : null}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setEditOpen(true)}>
            <Pencil aria-hidden /> Edit profile
          </DropdownMenuItem>
          {backend.kind === "sample" && profiles?.length ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Preview as · sample mode</DropdownMenuLabel>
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
                <RotateCcw aria-hidden /> Reset sample data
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
      <ProfileDialog open={editOpen} onOpenChange={setEditOpen} me={me} />
    </>
  );
}

function ProfileDialog({ open, onOpenChange, me }: { open: boolean; onOpenChange: (v: boolean) => void; me: Profile }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <ProfileForm me={me} onOpenChange={onOpenChange} /> : null}
    </Dialog>
  );
}

function ProfileForm({ me, onOpenChange }: { me: Profile; onOpenChange: (v: boolean) => void }) {
  const backend = useBackend();
  const [name, setName] = React.useState(me.displayName);
  const [accent, setAccent] = React.useState(me.accent);
  const [error, setError] = React.useState<string | null>(null);

  const save = useAction((displayName: string, accentKey: string) => backend.updateProfile({ displayName, accent: accentKey }), {
    success: "Profile updated",
    onSuccess: () => onOpenChange(false),
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Tell the group what to call you.");
      return;
    }
    if (trimmed.length > 60) {
      setError("Keep your name to 60 characters or fewer.");
      return;
    }
    await save.run(trimmed, accent);
  };

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Your profile</DialogTitle>
        <DialogDescription>How you appear to the other people on your trips.</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="profile-name">Display name</Label>
          <Input
            id="profile-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            maxLength={60}
            autoComplete="name"
            aria-invalid={!!error}
            aria-describedby={error ? "profile-name-error" : undefined}
          />
          {error ? (
            <p id="profile-name-error" role="alert" className="text-[13px] font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <fieldset className="space-y-2">
          <legend className="eyebrow mb-2">Sticker colour</legend>
          <div className="flex flex-wrap gap-2.5">
            {ACCENT_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setAccent(key)}
                aria-label={`Use ${key} as your colour`}
                aria-pressed={accent === key}
                className={cn(
                  "flex size-10 items-center justify-center rounded-full border-2 border-line shadow-hard-xs transition-transform hover:-translate-y-0.5",
                  ACCENT_SWATCHES[key],
                  accent === key && "outline-3 outline-offset-2 outline-ring",
                )}
              >
                {accent === key ? <Check className="size-4 text-foreground mix-blend-difference" aria-hidden /> : null}
              </button>
            ))}
          </div>
        </fieldset>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.pending}>
            <UserRound aria-hidden /> {save.pending ? "Saving…" : "Save profile"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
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
  // Mobile sidebar state
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <header
      className={cn(
        "no-print sticky top-0 z-40 border-b-2 border-line bg-background/92 backdrop-blur-sm supports-[backdrop-filter]:bg-background/80",
        "sm:transition-height transition-colors duration-200",
        className,
      )}
    >
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
        {showWordmark ? (
          <Link
            href="/"
            className="rounded-xl focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-ring"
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
            onClick={() => setMobileOpen(true)}
            className="rounded-full bg-card p-1.5 hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:hidden"
          >
            <ChevronDown className="size-4" aria-hidden />
          </Button>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
            <Link
              href="/join"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <KeyRound className="size-3.5" aria-hidden /> Join
            </Link>
            <Link
              href="/friends"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Users className="size-3.5" aria-hidden /> Friends
            </Link>
          </nav>

          {children}
          <ThemeToggle />
          <UserMenu />
        </div>
      </div>

      {/* Mobile sidebar / drawer - appears over the page content */}
      {mobileOpen && (
        <aside
          className="fixed inset-0 z-50 bg-background/98 border-r border-line flex flex-col pointer-events-auto"
          onClick={() => setMobileOpen(false)}
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close navigation"
            className="absolute top-4 right-4 rounded-full p-1.5 hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            onClick={() => setMobileOpen(false)}
          >
            <ChevronUp className="size-4" aria-hidden />
          </Button>
          <nav className="flex-1 px-6 py-6 space-y-6">
            <h2 className="text-lg font-display uppercase tracking-wide text-secondary mb-6">Quorum</h2>
            <ul className="space-y-3">
              <li>
                <Link
                  href="/trips"
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:text-primary focus-visible:text-primary focus-visible:underline",
                  )}
                  aria-label="Your trips"
                >
                  <MapPin className="size-4 shrink-0" aria-hidden />
                  Trips
                </Link>
              </li>
              <li>
                <Link
                  href="/join"
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:text-primary focus-visible:text-primary focus-visible:underline",
                  )}
                  aria-label="Join with code"
                >
                  <KeyRound className="size-4 shrink-0" aria-hidden />
                  Join with code
                </Link>
              </li>
              <li>
                <Link
                  href="/friends"
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:text-primary focus-visible:text-primary focus-visible:underline",
                  )}
                  aria-label="My friends"
                >
                  <Users className="size-4 shrink-0" aria-hidden />
                  Friends
                </Link>
              </li>
              <li>
                <Link
                  href="/trips/new"
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:text-primary focus-visible:text-primary focus-visible:underline",
                  )}
                  aria-label="New trip"
                >
                  <Plus className="size-4" aria-hidden />
                  New trip
                </Link>
              </li>
            </ul>
          </nav>
        </aside>
      )}
    </header>
  );
}

export { ACCENT_SWATCHES };