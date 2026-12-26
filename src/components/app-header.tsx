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
  Pencil,
  RotateCcw,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { signOutAction } from "@/app/actions/auth";
import { Wordmark } from "@/components/brand";
import { AvatarPhotoPicker, TravelBadgePill, TravelBadgePicker } from "@/components/profile-fields";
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
import { ACCENT_KEYS, type Profile, type TravelBadge } from "@/lib/data/types";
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
    <>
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
          <DropdownMenuItem onSelect={() => setEditOpen(true)}>
            <Pencil aria-hidden /> Edit profile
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
  const [avatarUrl, setAvatarUrl] = React.useState(me.avatarUrl ?? "");
  const [homeCity, setHomeCity] = React.useState(me.homeCity ?? "");
  const [bio, setBio] = React.useState(me.bio ?? "");
  const [travelBadge, setTravelBadge] = React.useState<TravelBadge | "">(me.travelBadge ?? "");
  const [accent, setAccent] = React.useState(me.accent);
  const [error, setError] = React.useState<string | null>(null);

  const save = useAction(
    () =>
      backend.saveMyProfile({
        displayName: name.trim(),
        avatarUrl,
        homeCity: homeCity.trim(),
        bio: bio.trim(),
        travelBadge,
        accent,
      }),
    {
      success: "Profile updated",
      onSuccess: () => onOpenChange(false),
    },
  );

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
    setError(null);
    await save.run();
  };

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl border border-line bg-card p-6 sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="font-sans text-2xl font-bold tracking-tight">Your profile</DialogTitle>
        <DialogDescription>Add a photo, a fun travel badge, and a quick intro for your trips.</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <AvatarPhotoPicker
          name={name || me.displayName}
          accent={accent}
          avatarUrl={avatarUrl || null}
          badge={travelBadge}
          backendKind={backend.kind}
          onChange={setAvatarUrl}
        />

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="profile-name" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">
              Display name
            </Label>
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
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-city" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">
              Home city
            </Label>
            <Input
              id="profile-city"
              value={homeCity}
              onChange={(e) => setHomeCity(e.target.value)}
              placeholder="e.g. Hyderabad"
              maxLength={80}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-bio" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">
            Short bio <span className="opacity-70">(optional)</span>
          </Label>
          <Input
            id="profile-bio"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="e.g. Always down for chai & viewpoints"
            maxLength={120}
          />
        </div>

        <TravelBadgePicker value={travelBadge} onChange={setTravelBadge} />

        <fieldset className="space-y-2">
          <details className="rounded-2xl border border-line/60 bg-muted/25 px-3.5 py-2.5">
            <summary className="cursor-pointer text-xs font-semibold text-muted-foreground hover:text-foreground">
              Avatar colour (shown when no photo is uploaded)
            </summary>
            <div className="flex flex-wrap gap-2 pt-3">
              {ACCENT_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAccent(key)}
                  aria-label={`Use ${key} as your colour`}
                  aria-pressed={accent === key}
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full border border-line/70 transition-transform hover:-translate-y-0.5",
                    ACCENT_SWATCHES[key],
                    accent === key && "ring-2 ring-ring ring-offset-2 ring-offset-card",
                  )}
                >
                  {accent === key ? <Check className="size-3.5 text-foreground mix-blend-difference" aria-hidden /> : null}
                </button>
              ))}
            </div>
          </details>
        </fieldset>

        {error ? (
          <p role="alert" className="text-[13px] font-medium text-destructive">
            {error}
          </p>
        ) : null}

        <DialogFooter className="pt-1">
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