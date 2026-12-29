"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Compass,
  Copy,
  Crown,
  Gauge,
  LogOut,
  Plus,
  Save,
  Share2,
  ShieldCheck,
  Ticket,
  Trash2,
  UserCog,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { TripShareCard } from "@/components/trip/trip-share-card";
import { TravelBadgePill } from "@/components/profile-fields";
import { WhatsNewPanel } from "@/components/whats-new-panel";
import { useTrip } from "@/components/trip/trip-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar, Switch } from "@/components/ui/controls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InlineAlert, Spinner } from "@/components/ui/feedback";
import { FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction, useBackend, useFriendsDirectory, useJoinRequests, useOnline } from "@/lib/hooks/provider";
import { COVER_OPTIONS } from "@/lib/cover";
import { formatInstant } from "@/lib/domain/time";
import { APP_VERSION } from "@/lib/version";
import {
  CURRENCIES,
  ROLE_LABELS,
  type EnergyProfile,
  type MemberPace,
  type Profile,
  type Role,
  type Trip,
  type TripInvite,
} from "@/lib/data/types";

type TripStatus = Trip["status"];
import { cn } from "@/lib/utils";

const THRESHOLDS = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9];

const STATUS_OPTIONS: Array<{ value: TripStatus; label: string; hint: string }> = [
  { value: "planning", label: "Planning", hint: "Still figuring out the plan." },
  { value: "active", label: "Active", hint: "The trip is on — Today is the home base." },
  { value: "recap", label: "Recap", hint: "Trip is done; the keepsake is ready." },
  { value: "archived", label: "Archived", hint: "Closed and tucked away." },
];

const INVITE_EXPIRY = [
  { value: "24", label: "24 hours" },
  { value: "72", label: "3 days" },
  { value: "168", label: "7 days" },
  { value: "720", label: "30 days" },
];

const ENERGY_OPTIONS: Array<{ value: EnergyProfile; label: string; hint: string }> = [
  { value: "low", label: "Gentle", hint: "Happier with shorter days and more breaks. Energy warnings trigger earlier." },
  { value: "moderate", label: "Moderate", hint: "The default balance of activity and downtime." },
  { value: "high", label: "Go-getter", hint: "Fine with long, full days. Energy warnings trigger later." },
];

function SectionCard({
  id,
  kicker,
  title,
  description,
  aside,
  children,
  tone,
}: {
  id?: string;
  kicker: string;
  title: string;
  description?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  tone?: "danger";
}) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <p className={cn("eyebrow", tone === "danger" ? "text-destructive" : "text-primary")}>{kicker}</p>
          <h2 id={id} className="font-sans text-base font-semibold text-foreground">{title}</h2>
          {description ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function SettingsView() {
  const { bundle, tripId, roster, isOwner, canManage } = useTrip();
  const online = useOnline();
  const { trip } = bundle;
  const ownerCount = roster.filter((r) => r.member.role === "owner").length;
  const [tab, setTab] = React.useState<"details" | "pace" | "whats-new">("details");

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-sans text-2xl font-semibold tracking-tight text-foreground">
          Trip settings
        </h1>
        <Badge variant="outline" className="font-mono text-xs">
          {isOwner ? <Crown className="size-3.5" aria-hidden /> : canManage ? <ShieldCheck className="size-3.5" aria-hidden /> : <Users className="size-3.5" aria-hidden />}
          {isOwner ? "Admin" : canManage ? "Planner" : "Member"}
        </Badge>
      </div>

      <div className="grid grid-cols-3 rounded-2xl border border-line/70 bg-muted/50 p-1" role="tablist" aria-label="Settings sections">
        {(
          [
            { key: "details", label: "Trip details" },
            { key: "pace", label: "My pace" },
            { key: "whats-new", label: "What’s new" },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={cn(
              "inline-flex h-9 items-center justify-center rounded-xl px-2 text-[13px] font-medium transition-colors sm:px-3",
              tab === item.key
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {!online && tab !== "whats-new" ? (
        <InlineAlert tone="warning" title="You’re offline">
          Settings changes are paused until you reconnect.
        </InlineAlert>
      ) : null}

      {tab === "details" ? (
        <div className="space-y-8">
          <TripDetailsSection />
          <DangerSection ownerCount={ownerCount} />
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <Ticket className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Dates: {trip.startDate} → {trip.endDate} ({trip.timezone}). Trip ID: <span className="font-mono text-foreground">{tripId}</span>. App version: <span className="font-mono text-foreground">v{APP_VERSION}</span>.
            </span>
          </p>
        </div>
      ) : null}

      {tab === "pace" ? <PaceSection /> : null}
      {tab === "whats-new" ? <WhatsNewPanel /> : null}

      <Link
        href="/intro?about=1"
        className="flex items-center justify-between gap-3 rounded-2xl border border-line/70 bg-card px-4 py-3.5 text-sm transition-colors hover:border-primary/50 hover:bg-muted/40"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <Compass className="size-4" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-foreground">About Quorum</span>
            <span className="block truncate text-xs text-muted-foreground">
              Open the intro guide and feature overview · v{APP_VERSION}
            </span>
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </div>
  );
}

/* ── 1. Trip details ─────────────────────────────────────────────────────── */

function TripDetailsSection() {
  const { bundle, roster, canManage } = useTrip();
  const { trip } = bundle;

  if (!canManage) {
    return (
      <SectionCard id="trip-details" kicker="Trip details" title="The basics" description="Only owners and planners can change these.">
        <Card className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <ReadOnly label="Trip name" value={trip.name} />
          <ReadOnly label="Destination" value={trip.destinationName} />
          <ReadOnly label="Dates" value={`${trip.startDate} → ${trip.endDate}`} />
          <ReadOnly label="Currency" value={trip.currency} />
          <ReadOnly label="Approval threshold" value={`${Math.round(trip.approvalThreshold * 100)}% · needs ${Math.floor(trip.approvalThreshold * roster.length + 1e-9) + 1} of ${roster.length} votes`} />
          <ReadOnly label="Status" value={STATUS_OPTIONS.find((s) => s.value === trip.status)?.label ?? trip.status} />
        </Card>
      </SectionCard>
    );
  }

  // Re-mount the editable form after every saved change so the inputs always start from the server values.
  return <TripDetailsForm key={`${trip.id}:${trip.updatedAt}`} trip={trip} tripId={trip.id} rosterLength={roster.length} />;
}

function TripDetailsForm({ trip, tripId, rosterLength }: { trip: Trip; tripId: string; rosterLength: number }) {
  const backend = useBackend();
  const online = useOnline();

  const [name, setName] = React.useState(trip.name);
  const [destinationName, setDestinationName] = React.useState(trip.destinationName);
  const [currency, setCurrency] = React.useState(trip.currency);
  const [threshold, setThreshold] = React.useState(trip.approvalThreshold);
  const [status, setStatus] = React.useState<TripStatus>(trip.status);
  const [cover, setCover] = React.useState(trip.cover);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const save = useAction(
    (patch: Parameters<typeof backend.updateTrip>[1]) => backend.updateTrip(tripId, patch),
    { success: "Trip settings saved" },
  );

  const dirty =
    name.trim() !== trip.name ||
    destinationName.trim() !== trip.destinationName ||
    currency !== trip.currency ||
    threshold !== trip.approvalThreshold ||
    status !== trip.status ||
    cover !== trip.cover;

  const requiredVotes = Math.floor(threshold * rosterLength + 1e-9) + 1;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const n = name.trim();
    const d = destinationName.trim();
    if (n.length < 2) next.name = "Trip name needs at least 2 characters.";
    else if (n.length > 80) next.name = "Keep the trip name to 80 characters or fewer.";
    if (d.length < 2) next.destination = "Destination needs at least 2 characters.";
    else if (d.length > 120) next.destination = "Keep the destination to 120 characters or fewer.";
    if (!/^[A-Z]{3}$/.test(currency)) next.currency = "Pick a currency.";
    if (!(threshold >= 0.5 && threshold <= 0.9)) next.threshold = "The approval threshold must be between 50% and 90%.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const patch: Parameters<typeof backend.updateTrip>[1] = {};
    if (n !== trip.name) patch.name = n;
    if (d !== trip.destinationName) patch.destinationName = d;
    if (currency !== trip.currency) patch.currency = currency;
    if (threshold !== trip.approvalThreshold) patch.approvalThreshold = threshold;
    if (status !== trip.status) patch.status = status;
    if (cover !== trip.cover) patch.cover = cover;
    if (Object.keys(patch).length === 0) {
      toast.message("Nothing to save — you haven’t changed anything yet.");
      return;
    }
    await save.run(patch);
  };

  return (
    <SectionCard
      id="trip-details"
      kicker="Trip details"
      title="The basics"
      description="Name it, set the currency and decide how much of the group has to agree before Plan B changes the itinerary."
    >
      <Card padding="none">
        <form onSubmit={submit} className="space-y-5 px-5 py-5 sm:px-6" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="set-name">Trip name</Label>
              <Input
                id="set-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                aria-invalid={!!errors.name || undefined}
                aria-describedby={errors.name ? "set-name-error" : undefined}
              />
              {errors.name ? <FieldError id="set-name-error">{errors.name}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="set-destination">Destination</Label>
              <Input
                id="set-destination"
                value={destinationName}
                onChange={(e) => setDestinationName(e.target.value)}
                maxLength={120}
                aria-invalid={!!errors.destination || undefined}
                aria-describedby={errors.destination ? "set-dest-error" : undefined}
              />
              {errors.destination ? <FieldError id="set-dest-error">{errors.destination}</FieldError> : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="set-currency">Currency</Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger id="set-currency" aria-invalid={!!errors.currency || undefined}>
                  <SelectValue placeholder="Pick a currency" />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.code} — {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.currency ? (
                <FieldError>{errors.currency}</FieldError>
              ) : (
                <FieldHint>One currency per trip. Changing it relabels existing amounts without converting them.</FieldHint>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="set-status">Status</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as TripStatus)}>
                <SelectTrigger id="set-status">
                  <SelectValue placeholder="Pick a status" />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldHint>{STATUS_OPTIONS.find((s) => s.value === status)?.hint}</FieldHint>
            </div>
          </div>

          {/* Approval threshold */}
          <fieldset className="space-y-2">
            <legend className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold leading-none">
              <span>Plan B approval threshold</span>
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-primary">
                {Math.round(threshold * 100)}% · {requiredVotes} of {rosterLength} {rosterLength === 1 ? "vote" : "votes"} needed
              </span>
            </legend>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Approval threshold">
              {THRESHOLDS.map((t) => {
                const active = threshold === t;
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setThreshold(t)}
                    className={cn(
                      "rounded-lg border-2 px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider transition-[transform,box-shadow,background-color] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      active ? "border-line bg-foreground text-background shadow-hard-xs" : "border-line/20 bg-card hover:border-line/50 hover:bg-muted/50",
                    )}
                  >
                    {Math.round(t * 100)}%
                  </button>
                );
              })}
            </div>
            <FieldHint>
              Strict majority by default: {Math.round(threshold * 100)}% means {requiredVotes} of {rosterLength} members must approve before a Plan B proposal passes. One rejection blocks a proposal when it makes the threshold mathematically unreachable. Recalculated automatically as the group grows.
            </FieldHint>
            {errors.threshold ? <FieldError>{errors.threshold}</FieldError> : null}
          </fieldset>

          {/* Cover */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold leading-none">Cover colour</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cover colour">
              {COVER_OPTIONS.map((c) => {
                const active = cover === c.key;
                return (
                  <button
                    key={c.key}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={c.label}
                    title={c.label}
                    onClick={() => setCover(c.key)}
                    className={cn(
                      "relative flex size-10 items-center justify-center rounded-xl border-2 border-line shadow-hard-xs transition-transform hover:-translate-y-0.5 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      c.bg,
                      c.fg,
                      active && "ring-4 ring-lime/80",
                    )}
                  >
                    {active ? <Check className="size-4" strokeWidth={3} aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3 border-t-2 border-dashed border-line/20 pt-4">
            <Button type="submit" disabled={save.pending || !online || !dirty}>
              {save.pending ? <Spinner className="size-4" /> : <Save aria-hidden />}
              {save.pending ? "Saving…" : "Save trip details"}
            </Button>
            {dirty ? (
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">Unsaved changes</span>
            ) : (
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Everything is saved</span>
            )}
            {dirty ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setName(trip.name);
                  setDestinationName(trip.destinationName);
                  setCurrency(trip.currency);
                  setThreshold(trip.approvalThreshold);
                  setStatus(trip.status);
                  setCover(trip.cover);
                  setErrors({});
                }}
              >
                Discard changes
              </Button>
            ) : null}
          </div>
        </form>
      </Card>
    </SectionCard>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-bold leading-snug">{value}</p>
    </div>
  );
}

/* ── 2. Invites ──────────────────────────────────────────────────────────── */

function inviteState(invite: TripInvite, now: number): { key: "active" | "revoked" | "expired" | "used"; label: string; tone: "lime" | "muted" | "destructive" | "sun" } {
  if (invite.revokedAt) return { key: "revoked", label: "Revoked", tone: "destructive" };
  if (new Date(invite.expiresAt).getTime() <= now) return { key: "expired", label: "Expired", tone: "muted" };
  if (invite.useCount >= invite.maxUses) return { key: "used", label: "Used up", tone: "sun" };
  return { key: "active", label: "Active", tone: "lime" };
}

export function InvitesSection() {
  const backend = useBackend();
  const online = useOnline();
  const { bundle, tripId } = useTrip();
  const { trip, invites } = bundle;

  const [role, setRole] = React.useState<"member" | "planner">("member");
  const [expiryHours, setExpiryHours] = React.useState("72");
  const [maxUses, setMaxUses] = React.useState("10");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [created, setCreated] = React.useState<{ invite: TripInvite; url: string } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const copyTimer = React.useRef<number | null>(null);
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  React.useEffect(() => () => { if (copyTimer.current) window.clearTimeout(copyTimer.current); }, []);

  const create = useAction(
    (opts: Parameters<typeof backend.createInvite>[1]) => backend.createInvite(tripId, opts),
    { success: "Invite link created — copy it now" },
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const uses = Number(maxUses);
    if (!Number.isInteger(uses) || uses < 1 || uses > 100) {
      setFormError("Number of uses must be a whole number between 1 and 100.");
      return;
    }
    const invite = await create.run({ role, expiresInHours: Number(expiryHours), maxUses: uses });
    if (invite?.token) {
      const token = invite.token;
      const url = `${window.location.origin}/join/${token}`;
      setCreated({ invite, url });
      setCopied(false);
    } else {
      setFormError("The invite was created, but no token came back. Revoke it and try again.");
    }
  };

  const copyLink = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.url);
      setCopied(true);
      toast.success("Invite link copied");
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Couldn’t copy automatically — select the link and copy it manually.");
    }
  };

  const sortedInvites = React.useMemo(
    () => [...invites].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [invites],
  );
  const activeCount = sortedInvites.filter((i) => inviteState(i, now).key === "active").length;
  const createdNow = created ? inviteState(created.invite, now) : null;

  return (
    <SectionCard
      id="invites"
      kicker="Invite links"
      title="Bring people in"
      description="Share a link to add someone to the trip. Members can plan, vote and split costs; planners can also edit the itinerary and shared plan. Only owners can change roles later."
      aside={
        <Badge variant="outline" className="h-8 px-3 font-mono">
          <Share2 className="size-3.5" aria-hidden /> {activeCount} active {activeCount === 1 ? "link" : "links"}
        </Badge>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[1fr_1.15fr] lg:items-start">
        {/* Create */}
        <Card padding="none">
          <div className="border-b-2 border-dashed border-line/30 px-5 pb-4 pt-5">
            <p className="eyebrow text-muted-foreground">New link</p>
            <h3 className="font-sans text-base font-semibold text-foreground">Create an invite</h3>
          </div>
          <form onSubmit={submit} className="space-y-4 px-5 py-5" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="inv-role">Role when they join</Label>
              <Select value={role} onValueChange={(v) => setRole(v as "member" | "planner")}>
                <SelectTrigger id="inv-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member — plan, vote, split costs</SelectItem>
                  <SelectItem value="planner">Planner — member, plus edits the itinerary</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="inv-expiry">Link expires in</Label>
                <Select value={expiryHours} onValueChange={setExpiryHours}>
                  <SelectTrigger id="inv-expiry">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INVITE_EXPIRY.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="inv-uses">Max uses</Label>
                <Input
                  id="inv-uses"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  step={1}
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                  aria-invalid={!!formError || undefined}
                />
              </div>
            </div>
            <FieldHint>A link stops working when it expires, is revoked, or reaches its maximum uses — whichever comes first.</FieldHint>
            {formError ? <FieldError>{formError}</FieldError> : null}
            {create.error ? <FieldError>{create.error}</FieldError> : null}
            <Button type="submit" className="w-full" disabled={create.pending || !online}>
              {create.pending ? <Spinner className="size-4" /> : <Plus aria-hidden />}
              {create.pending ? "Creating link…" : "Create invite link"}
            </Button>
          </form>
        </Card>

        {/* Created link (shown once) + list */}
        <div className="space-y-4">
          {created && createdNow ? (
            <Card variant="lime" padding="default" className="space-y-3 border-line">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="eyebrow flex items-center gap-1.5">
                  <Check className="size-4" aria-hidden /> New link · {createdNow.label}
                </p>
                <Badge variant="outline">{ROLE_LABELS[created.invite.role]}</Badge>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  readOnly
                  value={created.url}
                  aria-label="New invite link"
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 bg-card font-mono text-xs"
                />
                <Button type="button" variant={copied ? "default" : "outline"} onClick={() => void copyLink()} className="shrink-0">
                  {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy link"}
                </Button>
              </div>
              <p className="flex items-start gap-2 text-xs font-semibold leading-relaxed">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  Copy this link now — it’s shown only once. We only keep a hash of the token, so nobody (not even an owner) can see it again. Expires {formatInstant(created.invite.expiresAt, trip.timezone)} · up to {created.invite.maxUses} {created.invite.maxUses === 1 ? "use" : "uses"}. Lost it? Revoke it below and create a new one.
                </span>
              </p>
              <Button type="button" size="sm" variant="ghost" onClick={() => setCreated(null)}>
                <X aria-hidden /> Dismiss
              </Button>
            </Card>
          ) : null}

          <Card padding="none">
            <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-line/30 px-5 pb-4 pt-5">
              <div>
                <p className="eyebrow text-muted-foreground">Shared with the group</p>
                <h3 className="font-sans text-base font-semibold text-foreground">Invite links</h3>
              </div>
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{sortedInvites.length} total</span>
            </div>
            <div className="px-5 py-4">
              {sortedInvites.length === 0 ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  No invite links yet. Create one on the left and share it with your friends — it’s the only way into this trip room.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {sortedInvites.map((inv) => (
                    <InviteRow key={inv.id} invite={inv} now={now} />
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      </div>
    </SectionCard>
  );
}

function InviteRow({ invite, now }: { invite: TripInvite; now: number }) {
  const backend = useBackend();
  const online = useOnline();
  const { tripId, nameOf, bundle } = useTrip();
  const timezone = bundle.trip.timezone;
  const state = inviteState(invite, now);
  const [confirming, setConfirming] = React.useState(false);
  const revoke = useAction(() => backend.revokeInvite(tripId, invite.id), {
    success: "Invite link revoked — it can’t be used any more",
    onSuccess: () => setConfirming(false),
  });

  return (
    <li className="rounded-xl border-2 border-line/15 bg-muted/25 px-3.5 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={invite.role === "planner" ? "sky" : "outline"}>{ROLE_LABELS[invite.role]}</Badge>
            <Badge variant={state.tone}>{state.label}</Badge>
          </div>
          <p className="mt-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-foreground">
            {invite.useCount} of {invite.maxUses} {invite.maxUses === 1 ? "use" : "uses"} · {state.key === "expired" ? "expired" : "expires"} {formatInstant(invite.expiresAt, timezone)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Created by {nameOf(invite.createdBy)} · {formatInstant(invite.createdAt, timezone)}
            {invite.revokedAt ? ` · revoked ${formatInstant(invite.revokedAt, timezone)}` : ""}
          </p>
        </div>
        {state.key === "active" ? (
          confirming ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button type="button" size="sm" variant="destructive" disabled={revoke.pending || !online} onClick={() => void revoke.run()}>
                {revoke.pending ? <Spinner className="size-3.5" /> : <Trash2 aria-hidden />} Revoke
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={revoke.pending} onClick={() => setConfirming(false)}>
                Keep
              </Button>
            </div>
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(true)}>
              Revoke
            </Button>
          )
        ) : null}
      </div>
      {confirming ? (
        <p className="mt-2 border-t-2 border-dashed border-line/15 pt-2 text-xs leading-relaxed text-muted-foreground">
          Revoking is immediate and can’t be undone. Anyone who hasn’t joined yet won’t be able to use this link. {invite.useCount > 0 ? `${invite.useCount} ${invite.useCount === 1 ? "person has" : "people have"} already joined with it — they stay in the trip.` : ""}
        </p>
      ) : null}
    </li>
  );
}

/* ── 2b. Room join code & pending requests (Admin only) ─────────────────── */

export function JoinCodeAndRequestsSection() {
  const backend = useBackend();
  const online = useOnline();
  const { bundle, tripId } = useTrip();
  const requestsQuery = useJoinRequests(tripId, true);
  const requests = requestsQuery.data ?? [];

  const review = useAction(
    (requestId: string, decision: "approve" | "decline") => backend.reviewJoinRequest(requestId, decision),
    {
      success: (_r, _id, decision) =>
        decision === "approve" ? "Approved — they’re in the trip!" : "Join request declined",
      invalidate: true,
    },
  );

  return (
    <SectionCard
      id="join-code"
      kicker="Room access"
      title="Join code & requests"
      description="Share the 8-character code, link, or QR code. Friends wait in the list below until you approve them."
      aside={
        requests.length > 0 ? (
          <Badge variant="sun" className="h-8 px-3 font-mono">
            {requests.length} pending
          </Badge>
        ) : undefined
      }
    >
      <TripShareCard tripId={tripId} tripName={bundle.trip.name} />

      <Card padding="none" className="mt-4">
        <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-line/25 px-5 py-3.5">
          <h3 className="font-sans text-base font-semibold text-foreground">
            Pending join requests
          </h3>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {requests.length} waiting
          </span>
        </div>
        <div className="px-5 py-4">
          {requestsQuery.isPending ? (
            <p className="text-sm text-muted-foreground">Checking join requests…</p>
          ) : requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No one is waiting to join right now. Requests appear here live.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {requests.map((req) => (
                <li
                  key={req.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-line/15 bg-muted/25 px-3.5 py-3"
                >
                  <Avatar name={req.user.displayName} tone={req.user.accent} src={req.user.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{req.user.displayName}</p>
                    <p className="text-xs text-muted-foreground">
                      {req.user.homeCity ? `${req.user.homeCity} · ` : ""}
                      Requested {formatInstant(req.createdAt, bundle.trip.timezone)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="lime"
                      disabled={review.pending || !online}
                      onClick={() => void review.run(req.id, "approve")}
                    >
                      <Check aria-hidden /> Approve
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={review.pending || !online}
                      onClick={() => void review.run(req.id, "decline")}
                    >
                      Decline
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </SectionCard>
  );
}

/* ── 3. Members ──────────────────────────────────────────────────────────── */

export function MembersSection({ ownerCount }: { ownerCount: number }) {
  const { roster, isOwner, me } = useTrip();
  const directoryQuery = useFriendsDirectory(!!me);
  const friendIds = new Set((directoryQuery.data?.friends ?? []).map((f) => f.userId));
  const pendingIds = new Set([
    ...(directoryQuery.data?.incomingRequests ?? []).map((r) => r.requesterId),
    ...(directoryQuery.data?.outgoingRequests ?? []).map((r) => r.addresseeId),
  ]);

  return (
    <SectionCard
      id="members"
      kicker="The group"
      title="Travellers & roles"
      description={
        isOwner
          ? "You’re the admin, so you can promote planners/admins or remove people. The list updates live."
          : "Only admins can change roles or remove people. You can send friend requests to fellow travellers."
      }
      aside={
        <Badge variant="outline" className="h-8 px-3 font-mono">
          <Users className="size-3.5" aria-hidden /> {roster.length} {roster.length === 1 ? "traveller" : "travellers"}
        </Badge>
      }
    >
      <Card padding="none">
        <ul className="divide-y-2 divide-dashed divide-line/15">
          {roster.map(({ member, profile }) => (
            <li key={profile.id}>
              <MemberRow
                member={member}
                profile={profile}
                isOwnerViewer={isOwner}
                ownerCount={ownerCount}
                friendState={
                  profile.id === me.id || !directoryQuery.data
                    ? "self"
                    : friendIds.has(profile.id)
                      ? "friend"
                      : pendingIds.has(profile.id)
                        ? "pending"
                        : "none"
                }
              />
            </li>
          ))}
        </ul>
      </Card>
    </SectionCard>
  );
}

function MemberRow({
  member,
  profile,
  isOwnerViewer,
  ownerCount,
  friendState,
}: {
  member: { tripId: string; userId: string; role: Role; joinedAt: string };
  profile: { id: string; displayName: string; avatarUrl?: string | null; accent?: string | null; travelBadge?: string | null };
  isOwnerViewer: boolean;
  ownerCount: number;
  friendState: "self" | "friend" | "pending" | "none";
}) {
  const backend = useBackend();
  const online = useOnline();
  const { tripId, me, bundle } = useTrip();
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const isMe = member.userId === me.id;
  const isLastOwner = member.role === "owner" && ownerCount <= 1;

  const addFriend = useAction(() => backend.sendFriendRequest(member.userId), {
    success: `Friend request sent to ${profile.displayName.split(" ")[0]}`,
    queryKeys: [["friends"]],
  });

  const changeRole = useAction(
    (next: Role) => backend.setMemberRole(tripId, member.userId, next),
    {
      success: (_r, next) =>
        `${profile.displayName.split(" ")[0]} is now ${next === "owner" ? "an owner" : next === "planner" ? "a planner" : "a member"}`,
      invalidate: true,
    },
  );
  const remove = useAction(() => backend.removeMember(tripId, member.userId), {
    success: `${profile.displayName.split(" ")[0]} was removed from the trip`,
    onSuccess: () => setConfirmRemove(false),
    invalidate: true,
  });

  const removeBlocked = isMe || member.role === "owner";

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3.5 sm:px-5">
      <Avatar name={profile.displayName} tone={profile.accent} src={profile.avatarUrl} size="default" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold leading-tight">
          <span className="truncate">{profile.displayName}</span>
          {isMe ? <Badge variant="outline">You</Badge> : null}
          {profile.travelBadge ? <TravelBadgePill badge={profile.travelBadge} /> : null}
          {isLastOwner ? <Badge variant="sun"><Crown className="size-3" aria-hidden /> Last owner</Badge> : null}
        </p>
        <p className="mt-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {ROLE_LABELS[member.role]} · joined {formatInstant(member.joinedAt, bundle.trip.timezone)}
        </p>
      </div>

      {friendState === "friend" ? (
        <Badge variant="lime" className="text-[10px]">Friend</Badge>
      ) : friendState === "pending" ? (
        <Badge variant="muted" className="text-[10px]">Request pending</Badge>
      ) : friendState === "none" ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={addFriend.pending || !online}
          onClick={() => void addFriend.run()}
        >
          <UserPlus aria-hidden /> Add friend
        </Button>
      ) : null}

      {isOwnerViewer ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-[132px]">
            <Label htmlFor={`role-${member.userId}`} className="sr-only">
              Role for {profile.displayName}
            </Label>
            <Select
              value={member.role}
              onValueChange={(v) => {
                if (v !== member.role) void changeRole.run(v as Role);
              }}
              disabled={changeRole.pending || !online || isLastOwner}
            >
              <SelectTrigger id={`role-${member.userId}`} className="h-9 text-xs font-bold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="planner">Planner</SelectItem>
                <SelectItem value="owner">Owner</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {!removeBlocked ? (
            confirmRemove ? (
              <span className="flex flex-wrap items-center gap-1.5 rounded-lg border-2 border-line/20 bg-card px-2 py-1">
                <span className="text-xs font-semibold">Remove {profile.displayName.split(" ")[0]}?</span>
                <Button type="button" size="sm" variant="destructive" disabled={remove.pending || !online} onClick={() => void remove.run()}>
                  {remove.pending ? <Spinner className="size-3.5" /> : <UserMinus aria-hidden />} Remove
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={remove.pending} onClick={() => setConfirmRemove(false)}>
                  Keep
                </Button>
              </span>
            ) : (
              <Button type="button" size="iconSm" variant="ghost" aria-label={`Remove ${profile.displayName} from the trip`} title="Remove from trip" onClick={() => setConfirmRemove(true)}>
                <UserMinus aria-hidden />
              </Button>
            )
          ) : null}
        </div>
      ) : (
        <Badge variant={member.role === "owner" ? "default" : member.role === "planner" ? "sky" : "outline"}>
          {member.role === "owner" ? <Crown className="size-3" aria-hidden /> : member.role === "planner" ? <UserCog className="size-3" aria-hidden /> : <Users className="size-3" aria-hidden />}
          {ROLE_LABELS[member.role]}
        </Badge>
      )}

      {changeRole.error ? <p className="w-full text-xs font-semibold text-destructive" role="alert">{changeRole.error}</p> : null}
      {remove.error ? <p className="w-full text-xs font-semibold text-destructive" role="alert">{remove.error}</p> : null}
      {isOwnerViewer && isLastOwner ? (
        <p className="w-full text-[11px] leading-snug text-muted-foreground">
          The last owner can’t be demoted or removed. Make someone else an owner first, then you can change this role.
        </p>
      ) : null}
      {isOwnerViewer && confirmRemove ? (
        <p className="w-full text-[11px] leading-snug text-muted-foreground">
          Removing cuts off their access to this trip room immediately. Their expenses and credited stops stay in the trip’s history.
        </p>
      ) : null}
    </div>
  );
}

/* ── 4. Pace & needs ─────────────────────────────────────────────────────── */

function PaceSection() {
  const { myPace, me } = useTrip();
  // Re-mount the form whenever the saved pace changes (e.g. after saving, or switching demo identity).
  const paceKey = [
    me.id,
    myPace.maxWalkingMinutes,
    myPace.earliestStart,
    myPace.latestEnd,
    myPace.energyProfile,
    myPace.needsRestBreaks ? "rest" : "norest",
    myPace.notes ?? "",
  ].join("|");
  return <PaceForm key={paceKey} myPace={myPace} me={me} />;
}

function PaceForm({ myPace, me }: { myPace: MemberPace; me: Profile }) {
  const backend = useBackend();
  const online = useOnline();
  const { tripId } = useTrip();

  const [walking, setWalking] = React.useState(String(myPace.maxWalkingMinutes));
  const [earliest, setEarliest] = React.useState(myPace.earliestStart);
  const [latest, setLatest] = React.useState(myPace.latestEnd);
  const [energy, setEnergy] = React.useState<EnergyProfile>(myPace.energyProfile);
  const [restBreaks, setRestBreaks] = React.useState(myPace.needsRestBreaks);
  const [notes, setNotes] = React.useState(myPace.notes ?? "");
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const save = useAction(
    (patch: Parameters<typeof backend.updatePace>[1]) => backend.updatePace(tripId, patch),
    { success: "Your pace and needs are saved — the group’s plans will respect them" },
  );

  const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  const walkingNum = Number(walking);
  const dirty =
    walkingNum !== myPace.maxWalkingMinutes ||
    earliest !== myPace.earliestStart ||
    latest !== myPace.latestEnd ||
    energy !== myPace.energyProfile ||
    restBreaks !== myPace.needsRestBreaks ||
    notes.trim() !== (myPace.notes ?? "");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (walking.trim() === "" || !Number.isFinite(walkingNum) || !Number.isInteger(walkingNum) || walkingNum < 30 || walkingNum > 360) {
      next.walking = "Enter a whole number of minutes between 30 and 360.";
    }
    if (!timeRe.test(earliest)) next.earliest = "Enter a valid time (HH:MM).";
    if (!timeRe.test(latest)) next.latest = "Enter a valid time (HH:MM).";
    if (timeRe.test(earliest) && timeRe.test(latest) && earliest >= latest) {
      next.latest = "Your latest end time must be after your earliest start time.";
    }
    if (notes.trim().length > 240) next.notes = "Keep notes to 240 characters or fewer.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await save.run({
      maxWalkingMinutes: walkingNum,
      earliestStart: earliest,
      latestEnd: latest,
      energyProfile: energy,
      needsRestBreaks: restBreaks,
      notes: notes.trim() || null,
    });
  };

  return (
    <SectionCard
      id="pace"
      kicker="Your pace & needs"
      title="How you like to travel"
      description="Private to your planning profile — used by energy warnings and Plan B so days don’t quietly exhaust you or start before you’re ready. Only your name and choices on the itinerary are shown to others."
      aside={<Badge variant="outline" className="h-8 px-3 font-mono"><Gauge className="size-3.5" aria-hidden /> {me.displayName.split(" ")[0]}’s profile</Badge>}
    >
      <Card padding="none">
        <form onSubmit={submit} className="space-y-5 px-5 py-5 sm:px-6" noValidate>
          <div className="grid gap-5 sm:grid-cols-2">
            {/* Walking limit */}
            <div className="space-y-2 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="pace-walking">Daily walking limit</Label>
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-primary">{walking || "—"} min on foot per day</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="range"
                  min={30}
                  max={360}
                  step={15}
                  value={Number.isFinite(walkingNum) && walkingNum >= 30 && walkingNum <= 360 ? walkingNum : 90}
                  onChange={(e) => setWalking(e.target.value)}
                  aria-label="Daily walking limit slider"
                  className="h-2.5 w-full max-w-xs cursor-pointer appearance-none rounded-full border-2 border-line bg-muted accent-[var(--primary)]"
                />
                <div className="w-24">
                  <Label htmlFor="pace-walking" className="sr-only">Daily walking limit in minutes</Label>
                  <Input
                    id="pace-walking"
                    type="number"
                    inputMode="numeric"
                    min={30}
                    max={360}
                    step={5}
                    value={walking}
                    onChange={(e) => setWalking(e.target.value)}
                    aria-invalid={!!errors.walking || undefined}
                    aria-describedby={errors.walking ? "pace-walking-error" : undefined}
                  />
                </div>
              </div>
              {errors.walking ? (
                <FieldError id="pace-walking-error">{errors.walking}</FieldError>
              ) : (
                <FieldHint>30–360 minutes of walking on foot per day. Transit time doesn’t count toward this.</FieldHint>
              )}
            </div>

            {/* Start / end */}
            <div className="space-y-1.5">
              <Label htmlFor="pace-earliest">Earliest start</Label>
              <Input
                id="pace-earliest"
                type="time"
                value={earliest}
                onChange={(e) => setEarliest(e.target.value)}
                aria-invalid={!!errors.earliest || undefined}
                aria-describedby={errors.earliest ? "pace-earliest-error" : undefined}
              />
              {errors.earliest ? <FieldError id="pace-earliest-error">{errors.earliest}</FieldError> : <FieldHint>No stops before this time.</FieldHint>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pace-latest">Latest end</Label>
              <Input
                id="pace-latest"
                type="time"
                value={latest}
                onChange={(e) => setLatest(e.target.value)}
                aria-invalid={!!errors.latest || undefined}
                aria-describedby={errors.latest ? "pace-latest-error" : undefined}
              />
              {errors.latest ? <FieldError id="pace-latest-error">{errors.latest}</FieldError> : <FieldHint>Days should wrap up by this time.</FieldHint>}
            </div>
          </div>

          {/* Energy profile */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold leading-none">Energy profile</legend>
            <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Energy profile">
              {ENERGY_OPTIONS.map((opt) => {
                const active = energy === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setEnergy(opt.value)}
                    className={cn(
                      "rounded-xl border-2 px-3.5 py-3 text-left transition-[transform,box-shadow,background-color] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      active ? "border-line bg-card shadow-hard-sm" : "border-line/15 hover:border-line/40 hover:bg-muted/30",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold leading-tight">{opt.label}</span>
                      <span
                        aria-hidden
                        className={cn(
                          "flex size-5 shrink-0 items-center justify-center rounded-md border-2",
                          active ? "border-line bg-foreground text-background" : "border-line/30 bg-card",
                        )}
                      >
                        {active ? <Check className="size-3" strokeWidth={3} /> : null}
                      </span>
                    </span>
                    <span className="mt-1 block text-xs leading-snug text-muted-foreground">{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Rest breaks */}
          <div className="flex items-start justify-between gap-4 rounded-xl border-2 border-line/15 bg-muted/25 px-4 py-3.5">
            <div className="min-w-0">
              <Label htmlFor="pace-breaks" className="cursor-pointer">I need proper rest breaks</Label>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Flags days with more than four hours on the go and no sit-down gap of 15 minutes or more, so Plan B can build one in.
              </p>
            </div>
            <Switch id="pace-breaks" checked={restBreaks} onCheckedChange={setRestBreaks} aria-label="Needs rest breaks" />
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="pace-notes">Anything else the group should know? (optional)</Label>
            <Textarea
              id="pace-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              maxLength={240}
              placeholder="e.g. Bad knee — stairs are fine going up, slow going down. I’d rather skip the second museum and sit in a café."
              aria-invalid={!!errors.notes || undefined}
              aria-describedby={errors.notes ? "pace-notes-error" : "pace-notes-hint"}
            />
            {errors.notes ? (
              <FieldError id="pace-notes-error">{errors.notes}</FieldError>
            ) : (
              <FieldHint id="pace-notes-hint">Up to 240 characters. {notes.length}/240</FieldHint>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t-2 border-dashed border-line/20 pt-4">
            <Button type="submit" disabled={save.pending || !online || !dirty}>
              {save.pending ? <Spinner className="size-4" /> : <Save aria-hidden />}
              {save.pending ? "Saving…" : "Save my pace & needs"}
            </Button>
            {dirty ? (
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">Unsaved changes</span>
            ) : (
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Saved for this trip</span>
            )}
            {dirty ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setWalking(String(myPace.maxWalkingMinutes));
                  setEarliest(myPace.earliestStart);
                  setLatest(myPace.latestEnd);
                  setEnergy(myPace.energyProfile);
                  setRestBreaks(myPace.needsRestBreaks);
                  setNotes(myPace.notes ?? "");
                  setErrors({});
                }}
              >
                Discard changes
              </Button>
            ) : null}
          </div>
        </form>
      </Card>
    </SectionCard>
  );
}

/* ── 5. Danger zone ──────────────────────────────────────────────────────── */

function DangerSection({ ownerCount }: { ownerCount: number }) {
  const { bundle, isOwner, myRole } = useTrip();
  const trip = bundle.trip;
  const online = useOnline();
  const [leaveOpen, setLeaveOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const lastOwner = myRole === "owner" && ownerCount <= 1;

  return (
    <SectionCard
      id="danger"
      kicker="Danger zone"
      title="Leaving & deleting"
      description="These actions are immediate and can’t be undone. Take a breath and read twice."
      tone="danger"
    >
      <Card padding="none" className="border-destructive">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0 max-w-xl">
            <p className="text-sm font-extrabold">Leave this trip</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {lastOwner
                ? `You’re the last owner of “${trip.name}”. Promote someone else to owner before you can leave — a trip can’t be left without an owner.`
                : "You’ll lose access to the room, its itinerary, expenses and vault. Your past expenses and credited stops stay in the trip’s history. You can only rejoin with a fresh invite link."}
            </p>
          </div>
          <Button type="button" variant="destructive" disabled={lastOwner || !online} onClick={() => setLeaveOpen(true)}>
            <LogOut aria-hidden /> Leave trip
          </Button>
        </div>

        {isOwner ? (
          <div className="flex flex-wrap items-center justify-between gap-4 border-t-2 border-dashed border-destructive/30 px-5 py-4">
            <div className="min-w-0 max-w-xl">
              <p className="flex items-center gap-1.5 text-sm font-extrabold text-destructive">
                <AlertTriangle className="size-4" aria-hidden /> Delete this trip for everyone
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Permanently removes “{trip.name}” for all members: the itinerary, ideas, votes, expenses, settlements, Plan B history, bookings and their files, photos and invite links. Only owners see this option, and it can’t be undone.
              </p>
            </div>
            <Button type="button" variant="outline" className="border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground" disabled={!online} onClick={() => setDeleteOpen(true)}>
              <Trash2 aria-hidden /> Delete trip
            </Button>
          </div>
        ) : (
          <p className="border-t-2 border-dashed border-line/15 px-5 py-3 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Only owners can delete a trip
          </p>
        )}
      </Card>

      <LeaveDialog open={leaveOpen} onOpenChange={setLeaveOpen} />
      {isOwner ? <DeleteDialog open={deleteOpen} onOpenChange={setDeleteOpen} /> : null}
    </SectionCard>
  );
}

function LeaveDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const backend = useBackend();
  const router = useRouter();
  const { tripId } = useTrip();
  const leave = useAction(() => backend.leaveTrip(tripId), {
    success: "You left the trip",
    invalidate: true,
    onSuccess: () => {
      onOpenChange(false);
      router.push("/trips");
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Leave this trip?</DialogTitle>
          <DialogDescription>
            You’ll be removed from the trip room straight away. Your expenses and credited stops stay in the trip’s history for everyone else.
          </DialogDescription>
        </DialogHeader>
        {leave.error ? <FieldError>{leave.error}</FieldError> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={leave.pending}>
            Stay in the trip
          </Button>
          <Button type="button" variant="destructive" disabled={leave.pending} onClick={() => void leave.run()}>
            {leave.pending ? <Spinner className="size-4" /> : <LogOut aria-hidden />}
            {leave.pending ? "Leaving…" : "Yes, leave the trip"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Mounts fresh on each opening so the confirmation field always starts empty. */}
      {open ? <DeleteDialogBody onOpenChange={onOpenChange} /> : null}
    </Dialog>
  );
}

function DeleteDialogBody({ onOpenChange }: { onOpenChange: (v: boolean) => void }) {
  const backend = useBackend();
  const router = useRouter();
  const { tripId, bundle } = useTrip();
  const { trip } = bundle;
  const [typed, setTyped] = React.useState("");
  const remove = useAction(() => backend.deleteTrip(tripId), {
    success: "Trip deleted",
    invalidate: true,
    onSuccess: () => {
      onOpenChange(false);
      router.push("/trips");
    },
  });

  const matches = typed.trim() === trip.name.trim();

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-5" aria-hidden /> Delete “{trip.name}”?
          </DialogTitle>
          <DialogDescription>
            This permanently deletes the trip and everything in it for every member — itinerary, ideas, votes, expenses, settlements, Plan B proposals, bookings and files, photos, recap and invite links. This can’t be undone.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="delete-confirm">
            Type <span className="font-mono font-bold">{trip.name}</span> to confirm
          </Label>
          <Input
            id="delete-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            placeholder={trip.name}
            aria-invalid={!!remove.error || undefined}
          />
          {remove.error ? <FieldError>{remove.error}</FieldError> : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={remove.pending}>
            Keep the trip
          </Button>
          <Button type="button" variant="destructive" disabled={!matches || remove.pending} onClick={() => { if (matches) void remove.run(); }}>
            {remove.pending ? <Spinner className="size-4" /> : <Trash2 aria-hidden />}
            {remove.pending ? "Deleting…" : "Delete permanently"}
          </Button>
        </DialogFooter>
    </DialogContent>
  );
}
