"use client";

import * as React from "react";
import Link from "next/link";
import {
  CalendarDays,
  Camera,
  Check,
  CircleCheck,
  Download,
  Footprints,
  ImagePlus,
  MapPin,
  Pencil,
  Printer,
  Route as RouteIcon,
  Sparkles,
  Star,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { PhotoDialog, fileToRecapDataUrl } from "@/components/trip/recap/photo-dialog";
import { RecapEditDialog } from "@/components/trip/recap/recap-edit-dialog";
import { TripAwardsCard } from "@/components/trip/fun/trip-awards-card";
import { TripComicCard } from "@/components/trip/fun/trip-comic-card";
import { TripStoryLauncher } from "@/components/trip/fun/trip-story";
import { useTrip } from "@/components/trip/trip-context";
import { EnergyBadge, EXPENSE_CATEGORY_ICONS } from "@/components/trip/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/controls";
import { EmptyState, InlineAlert, Spinner } from "@/components/ui/feedback";
import { useAction, useBackend } from "@/lib/hooks/provider";
import type { FairnessLabel } from "@/lib/domain/fairness";
import { formatMoney, totalSpentMinor } from "@/lib/domain/money";
import {
  formatDateRange,
  formatDayDate,
  formatDuration,
  formatShortDate,
  formatTimeRange,
} from "@/lib/domain/time";
import {
  EXPENSE_CATEGORY_LABELS,
  type ExpenseCategory,
  type RecapPhoto,
} from "@/lib/data/types";
import { cn } from "@/lib/utils";

const FAIRNESS_COPY: Record<FairnessLabel, { label: string; tone: string }> = {
  empty: { label: "Not enough data", tone: "bg-muted text-muted-foreground" },
  balanced: { label: "Balanced", tone: "bg-lime text-lime-foreground" },
  uneven: { label: "A bit uneven", tone: "bg-sun text-sun-foreground" },
  lopsided: { label: "Lopsided", tone: "bg-primary text-primary-foreground" },
};

function formatMetres(m: number): string {
  if (m < 950) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "trip";
}

export function RecapView() {
  const {
    bundle,
    tripId,
    me,
    roster,
    profileOf,
    nameOf,
    canManage,
    isOwner,
    schedules,
    energyByDay,
    fairness,
  } = useTrip();
  const { trip, days, items, places, expenses, suggestions, proposals, recapPhotos, recap } = bundle;
  const sortedDays = React.useMemo(() => [...days].sort((a, b) => a.date.localeCompare(b.date)), [days]);
  const placeById = React.useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);
  const itemById = React.useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const [editOpen, setEditOpen] = React.useState(false);
  const [photoDialogOpen, setPhotoDialogOpen] = React.useState(false);
  const [editingPhoto, setEditingPhoto] = React.useState<RecapPhoto | null>(null);
  const [pendingFile, setPendingFile] = React.useState<{ dataUrl: string; fileName: string } | null>(null);
  const [processing, setProcessing] = React.useState(false);
  const [photoError, setPhotoError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  /* ── Stats ───────────────────────────────────────────────────────────── */
  const stats = React.useMemo(() => {
    const confirmed = items.filter((i) => i.status === "confirmed");
    const cancelled = items.filter((i) => i.status === "cancelled");
    const visited = new Set(confirmed.map((i) => i.placeId).filter((x): x is string => !!x));
    const total = totalSpentMinor(expenses);

    const catTotals = new Map<ExpenseCategory, number>();
    for (const e of expenses) catTotals.set(e.category, (catTotals.get(e.category) ?? 0) + e.amountMinor);
    const byCategory = Array.from(catTotals.entries())
      .map(([category, amountMinor]) => ({ category, amountMinor, share: total > 0 ? amountMinor / total : 0 }))
      .sort((a, b) => b.amountMinor - a.amountMinor);

    let walkMin = 0;
    let walkM = 0;
    let transitM = 0;
    let transitMin = 0;
    for (const d of sortedDays) {
      const s = schedules[d.id];
      if (!s) continue;
      walkMin += s.walkingMin;
      transitMin += s.transitMin;
      for (const stop of s.stops) {
        const leg = stop.travelFromPrev;
        if (!leg) continue;
        if (leg.mode === "foot") walkM += leg.distanceM;
        else transitM += leg.distanceM;
      }
    }

    const applied = proposals.filter((p) => p.appliedAt).length;
    const scheduledIdeas = suggestions.filter((s) => s.status === "scheduled").length;
    const declinedIdeas = suggestions.filter((s) => s.status === "declined" || s.status === "withdrawn").length;
    const payingPeople = new Set(expenses.map((e) => e.paidBy)).size;

    return {
      confirmedCount: confirmed.length,
      cancelledCount: cancelled.length,
      visitedCount: visited.size,
      total,
      byCategory,
      walkMin,
      walkM,
      transitM,
      transitMin,
      applied,
      scheduledIdeas,
      declinedIdeas,
      payingPeople,
    };
  }, [items, expenses, schedules, sortedDays, proposals, suggestions]);

  const topCategory = stats.byCategory[0];
  const fair = fairness.label ? FAIRNESS_COPY[fairness.label] : FAIRNESS_COPY.empty;
  const currency = trip.currency;

  /* ── Photo flows ─────────────────────────────────────────────────────── */
  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoError(null);
    setProcessing(true);
    try {
      const dataUrl = await fileToRecapDataUrl(file);
      setEditingPhoto(null);
      setPendingFile({ dataUrl, fileName: file.name });
      setPhotoDialogOpen(true);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "Couldn’t process that image. Try a JPEG or PNG.");
    } finally {
      setProcessing(false);
    }
  };

  const openEditPhoto = (photo: RecapPhoto) => {
    setPendingFile(null);
    setEditingPhoto(photo);
    setPhotoDialogOpen(true);
  };

  const sortedPhotos = React.useMemo(
    () =>
      [...recapPhotos].sort(
        (a, b) => (a.takenOn ?? "9999").localeCompare(b.takenOn ?? "9999") || a.createdAt.localeCompare(b.createdAt),
      ),
    [recapPhotos],
  );

  /* ── Export ──────────────────────────────────────────────────────────── */
  const exportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      trip: {
        name: trip.name,
        destinationName: trip.destinationName,
        startDate: trip.startDate,
        endDate: trip.endDate,
        currency: trip.currency,
      },
      recap: {
        title: recap?.title ?? null,
        story: recap?.story ?? null,
        highlights: recap?.highlights ?? [],
      },
      stats: {
        days: sortedDays.length,
        stopsKept: stats.confirmedCount,
        stopsCancelled: stats.cancelledCount,
        placesVisited: stats.visitedCount,
        walkingMinutes: stats.walkMin,
        walkingMetres: Math.round(stats.walkM),
        transitMetres: Math.round(stats.transitM),
        totalSpentMinor: stats.total,
        currency,
        fairness: { label: fairness.label, index: fairness.index },
      },
      spendingByCategory: stats.byCategory.map((c) => ({
        category: c.category,
        label: EXPENSE_CATEGORY_LABELS[c.category],
        amountMinor: c.amountMinor,
        share: Number(c.share.toFixed(4)),
      })),
      contributors: fairness.members.map((m) => ({
        member: profileOf(m.userId).displayName,
        stopsCredited: m.credited,
        openIdeas: m.openIdeas,
      })),
      days: sortedDays.map((d, i) => {
        const s = schedules[d.id];
        return {
          day: i + 1,
          date: d.date,
          title: d.title,
          stops: (s?.stops ?? []).map((st) => ({
            title: st.item.title,
            start: formatTimeRange(st.startMin, st.endMin),
            indoor: st.item.indoor,
          })),
          walkingMinutes: s?.walkingMin ?? 0,
          transitMinutes: s?.transitMin ?? 0,
          energyLoad: energyByDay[d.id]?.load ?? 0,
        };
      }),
      expenses: expenses
        .slice()
        .sort((a, b) => a.spentOn.localeCompare(b.spentOn))
        .map((e) => ({
          title: e.title,
          amountMinor: e.amountMinor,
          currency,
          category: e.category,
          paidBy: profileOf(e.paidBy).displayName,
          spentOn: e.spentOn,
        })),
      photos: sortedPhotos.map((p) => ({
        caption: p.caption,
        takenOn: p.takenOn,
        stop: p.itineraryItemId ? itemById.get(p.itineraryItemId)?.title ?? null : null,
        addedBy: profileOf(p.uploadedBy).displayName,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slugify(trip.name)}-recap.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast.success("Recap exported as JSON");
  };

  return (
    <div className="space-y-8">
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow text-primary">Recap · the keepsake</p>
          <h1 className="mt-1 font-display text-4xl uppercase leading-[0.9] tracking-wide sm:text-5xl">
            {trip.name}
          </h1>
          <p className="mt-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {trip.destinationName} · {formatDateRange(trip.startDate, trip.endDate)} · {sortedDays.length} {sortedDays.length === 1 ? "day" : "days"}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => window.print()}>
            <Printer aria-hidden /> Print
          </Button>
          <Button type="button" variant="outline" onClick={exportJson}>
            <Download aria-hidden /> Export JSON
          </Button>
        </div>
      </div>

      {/* ── Story hero ──────────────────────────────────────────────────── */}
      <TripStoryLauncher />
      <TripComicCard />
      <TripAwardsCard />

      <section className="overflow-hidden rounded-2xl border-2 border-line bg-card shadow-hard">
        <div className="grid lg:grid-cols-[1.45fr_1fr]">
          <div className="border-b-2 border-line px-5 py-6 sm:px-8 sm:py-8 lg:border-b-0 lg:border-r-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="lime"><Sparkles className="size-3" aria-hidden /> Trip recap</Badge>
              {recap?.updatedBy ? (
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Last edited by {nameOf(recap.updatedBy)}
                </span>
              ) : null}
            </div>
            {recap?.title ? (
              <h2 className="mt-3 font-display text-3xl uppercase leading-[0.94] tracking-wide sm:text-4xl">{recap.title}</h2>
            ) : (
              <h2 className="mt-3 font-display text-3xl uppercase leading-[0.94] tracking-wide sm:text-4xl">
                {trip.destinationName.split(",")[0]}, in the end
              </h2>
            )}

            {recap?.story ? (
              <p className="mt-4 whitespace-pre-line text-base leading-relaxed sm:text-lg">{recap.story}</p>
            ) : (
              <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                Nobody has written the story of this trip yet. {canManage ? "You can add a title, a few paragraphs and the moments everyone will retell." : "An owner or planner can add the story — and anyone can add photos below."}
              </p>
            )}

            {canManage ? (
              <div className="no-print mt-5">
                <Button type="button" variant={recap?.story ? "outline" : "default"} onClick={() => setEditOpen(true)}>
                  <Pencil aria-hidden /> {recap?.story ? "Edit recap" : "Write the recap"}
                </Button>
              </div>
            ) : !recap?.story ? (
              <p className="mt-3 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Only owners and planners can edit the story
              </p>
            ) : null}
          </div>

          <div className="halftone bg-sun/60 px-5 py-6 text-foreground sm:px-8 sm:py-8">
            <p className="eyebrow text-foreground/70">Highlights</p>
            {recap && recap.highlights.length > 0 ? (
              <ol className="mt-3 space-y-3">
                {recap.highlights.map((h, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span className="flex size-7 shrink-0 -rotate-3 items-center justify-center rounded-lg border-2 border-line bg-card font-mono text-xs font-extrabold shadow-hard-xs">
                      {i + 1}
                    </span>
                    <p className="text-sm font-semibold leading-snug sm:text-[15px]">{h}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-foreground/80">
                {canManage
                  ? "No highlights yet. Open “Edit recap” to add the lines you’ll want to remember — the garlic prawns, the wrong tram, the sunrise someone actually made."
                  : "No highlights have been added yet. Check back after the organisers write them up."}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* ── Stats ───────────────────────────────────────────────────────── */}
      <section aria-labelledby="recap-stats-heading" className="space-y-3">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="eyebrow text-primary">By the numbers</p>
            <h2 id="recap-stats-heading" className="mt-1 font-display text-3xl uppercase leading-none tracking-wide">The trip in figures</h2>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
          <StatCard icon={<Wallet aria-hidden />} tone="bg-lime text-lime-foreground" label="Total spent" value={formatMoney(stats.total, currency, { withDecimals: false })} note={`${expenses.length} ${expenses.length === 1 ? "expense" : "expenses"} · ${stats.payingPeople} paid`} />
          <StatCard icon={<CalendarDays aria-hidden />} tone="bg-sky text-sky-foreground" label="Days" value={String(sortedDays.length)} note={formatShortDate(trip.startDate) + " → " + formatShortDate(trip.endDate)} />
          <StatCard icon={<MapPin aria-hidden />} tone="bg-primary text-primary-foreground" label="Stops kept" value={String(stats.confirmedCount)} note={stats.cancelledCount > 0 ? `${stats.cancelledCount} cancelled on the way` : `${stats.visitedCount} places visited`} />
          <StatCard icon={<Footprints aria-hidden />} tone="bg-secondary text-secondary-foreground" label="Walked" value={stats.walkM > 0 ? formatMetres(stats.walkM) : formatDuration(stats.walkMin)} note={`${formatDuration(stats.walkMin)} on foot`} />
          <StatCard icon={<RouteIcon aria-hidden />} tone="bg-sun text-sun-foreground" label="On the move" value={stats.transitMin > 0 ? formatDuration(stats.transitMin) : "—"} note={stats.transitM > 0 ? `${formatMetres(stats.transitM)} by taxi or bike` : "All stops within walking distance"} />
          <StatCard icon={<Star aria-hidden />} tone="bg-card text-foreground" label="Fairness" value={fair.label} note={fairness.index !== null ? `Index ${fairness.index.toFixed(2)} · ${fairness.totalCredited} credited stops` : "Not enough stops yet"} />
        </dl>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr] lg:items-start">
        {/* ── Day by day ─────────────────────────────────────────────── */}
        <section aria-labelledby="recap-days-heading" className="space-y-4">
          <div>
            <p className="eyebrow text-primary">The route</p>
            <h2 id="recap-days-heading" className="mt-1 font-display text-3xl uppercase leading-none tracking-wide">Day by day</h2>
          </div>
          <ol className="space-y-4">
            {sortedDays.map((d, i) => {
              const s = schedules[d.id];
              const energy = energyByDay[d.id];
              const stops = s?.stops ?? [];
              const cancelledHere = items.filter((it) => it.dayId === d.id && it.status === "cancelled");
              return (
                <li key={d.id} className="break-inside-avoid">
                  <article className="overflow-hidden rounded-2xl border-2 border-line bg-card shadow-hard-sm">
                    <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-line/25 bg-muted/30 px-4 py-3 sm:px-5">
                      <div className="flex items-center gap-3">
                        <span className="flex size-10 shrink-0 -rotate-2 items-center justify-center rounded-xl border-2 border-line bg-foreground font-display text-xl uppercase text-background shadow-hard-xs">
                          {i + 1}
                        </span>
                        <div>
                          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">Day {i + 1} · {formatDayDate(d.date)}</p>
                          <h3 className="mt-0.5 text-base font-extrabold leading-tight sm:text-lg">{d.title || formatDayDate(d.date)}</h3>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {energy ? <EnergyBadge load={energy.load} /> : null}
                      </div>
                    </header>
                    <div className="px-4 py-4 sm:px-5">
                      {stops.length === 0 ? (
                        <p className="text-sm text-muted-foreground">A free day — nothing was scheduled.</p>
                      ) : (
                        <ol className="space-y-2">
                          {stops.map((st, si) => {
                            const place = st.item.placeId ? placeById.get(st.item.placeId) : undefined;
                            return (
                              <li key={st.item.id} className="flex items-start gap-3">
                                <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md border-2 border-line/30 bg-muted px-1 font-mono text-[10px] font-bold text-muted-foreground">
                                  {si + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-bold leading-snug">{st.item.title}</p>
                                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    {formatTimeRange(st.startMin, st.endMin)}
                                    {place ? ` · ${place.name}` : ""}
                                  </p>
                                </div>
                                {st.item.sourceUserId ? (
                                  <span className="hidden shrink-0 items-center gap-1 text-[11px] text-muted-foreground sm:inline-flex">
                                    <Sparkles className="size-3 text-primary" aria-hidden /> {nameOf(st.item.sourceUserId)}
                                  </span>
                                ) : null}
                              </li>
                            );
                          })}
                        </ol>
                      )}
                      {cancelledHere.length > 0 ? (
                        <p className="mt-3 border-t-2 border-dashed border-line/15 pt-2.5 text-xs leading-relaxed text-muted-foreground">
                          <strong className="font-semibold text-foreground">Didn’t happen:</strong>{" "}
                          {cancelledHere.map((it) => it.title).join(", ")}
                        </p>
                      ) : null}
                      {s && stops.length > 0 ? (
                        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t-2 border-dashed border-line/15 pt-2.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          <span className="inline-flex items-center gap-1"><Footprints className="size-3" aria-hidden /> {s.walkingMin} min walking</span>
                          {s.transitMin > 0 ? <span>{s.transitMin} min transit</span> : null}
                          <span>{formatTimeRange(s.firstStartMin!, s.endMin!)}</span>
                          <span>{formatDuration(s.activityMin)} of activities</span>
                        </p>
                      ) : null}
                    </div>
                  </article>
                </li>
              );
            })}
          </ol>
        </section>

        {/* ── Money + planned vs actual ────────────────────────────────── */}
        <aside className="space-y-5">
          <Card padding="none" className="break-inside-avoid">
            <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-line/30 px-5 pb-4 pt-5">
              <div>
                <p className="eyebrow text-muted-foreground">Where it went</p>
                <h2 className="mt-1 font-display text-2xl uppercase leading-none tracking-wide">Spending</h2>
              </div>
              <Button asChild size="sm" variant="outline" className="no-print">
                <Link href={`/trips/${tripId}/money`}>Full ledger</Link>
              </Button>
            </div>
            <div className="space-y-4 px-5 py-4">
              {expenses.length === 0 ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  No expenses were logged for this trip. Add them in the Money tab to see the breakdown here.
                </p>
              ) : (
                <>
                  <div>
                    <p className="font-display text-4xl uppercase leading-none tracking-wide">{formatMoney(stats.total, currency, { withDecimals: false })}</p>
                    <p className="mt-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Group total · {expenses.length} {expenses.length === 1 ? "expense" : "expenses"}
                      {topCategory ? ` · top: ${EXPENSE_CATEGORY_LABELS[topCategory.category]}` : ""}
                    </p>
                  </div>
                  <ul className="space-y-3">
                    {stats.byCategory.map((c) => {
                      const Icon = EXPENSE_CATEGORY_ICONS[c.category];
                      return (
                        <li key={c.category}>
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="inline-flex items-center gap-2 font-bold">
                              <span className="flex size-6 items-center justify-center rounded-md border-2 border-line/20 bg-muted">
                                <Icon className="size-3.5" aria-hidden />
                              </span>
                              {EXPENSE_CATEGORY_LABELS[c.category]}
                            </span>
                            <span className="font-mono text-xs font-bold">
                              {formatMoney(c.amountMinor, currency, { withDecimals: false })}
                              <span className="ml-1.5 font-semibold text-muted-foreground">{Math.round(c.share * 100)}%</span>
                            </span>
                          </div>
                          <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full border-2 border-line bg-muted" aria-hidden>
                            <div
                              className={cn(
                                "h-full rounded-full",
                                c.category === "stay" ? "bg-secondary" : c.category === "food" ? "bg-primary" : c.category === "transport" ? "bg-sky" : c.category === "activity" ? "bg-lime" : "bg-sun",
                              )}
                              style={{ width: `${Math.max(3, Math.round(c.share * 100))}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          </Card>

          <Card padding="none" className="break-inside-avoid">
            <div className="border-b-2 border-dashed border-line/30 px-5 pb-4 pt-5">
              <p className="eyebrow text-muted-foreground">Planned vs what happened</p>
              <h2 className="mt-1 font-display text-2xl uppercase leading-none tracking-wide">Bends along the way</h2>
            </div>
            <div className="space-y-3 px-5 py-4">
              <div className="grid grid-cols-2 gap-2.5">
                <MiniStat label="On the plan" value={`${stats.confirmedCount} kept`} sub={stats.cancelledCount > 0 ? `${stats.cancelledCount} cancelled` : "Nothing cancelled"} />
                <MiniStat label="Plan B moments" value={`${stats.applied} applied`} sub={`${proposals.length} ${proposals.length === 1 ? "proposal" : "proposals"} in total`} />
                <MiniStat label="Ideas scheduled" value={String(stats.scheduledIdeas)} sub={stats.declinedIdeas > 0 ? `${stats.declinedIdeas} declined or withdrawn` : "None declined"} />
                <MiniStat label="Group size" value={`${roster.length} travellers`} sub={`${stats.visitedCount} different places`} />
              </div>
              <div className="rounded-xl border-2 border-line/15 bg-muted/30 px-3.5 py-3">
                <p className="eyebrow text-muted-foreground">Whose choices made the cut</p>
                <ul className="mt-2 space-y-1.5">
                  {fairness.members.map((m) => {
                    const p = profileOf(m.userId);
                    return (
                      <li key={m.userId} className="flex items-center justify-between gap-2 text-sm">
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <Avatar name={p.displayName} tone={p.accent} size="xs" />
                          <span className="truncate font-semibold">{p.displayName.split(" ")[0]}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          {m.credited} {m.credited === 1 ? "stop" : "stops"} credited
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
                <span>
                  Fairness index {fairness.index !== null ? fairness.index.toFixed(2) : "—"} — {fair.label.toLowerCase()}. Every confirmed stop is credited to whoever suggested or added it.
                </span>
              </p>
            </div>
          </Card>
        </aside>
      </div>

      {/* ── Photo wall ──────────────────────────────────────────────────── */}
      <section aria-labelledby="recap-photos-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow text-primary">The photo wall</p>
            <h2 id="recap-photos-heading" className="mt-1 font-display text-3xl uppercase leading-none tracking-wide">
              Moments {sortedPhotos.length > 0 ? <span className="text-muted-foreground">· {sortedPhotos.length}</span> : null}
            </h2>
          </div>
          <div className="no-print flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml,image/*"
              className="sr-only"
              aria-label="Add a photo to the recap"
              onChange={(e) => void onPickFile(e)}
            />
            <Button type="button" disabled={processing} onClick={() => fileInputRef.current?.click()}>
              {processing ? <Spinner className="size-4" /> : <ImagePlus aria-hidden />}
              {processing ? "Preparing photo…" : "Add a photo"}
            </Button>
          </div>
        </div>

        {photoError ? (
          <InlineAlert tone="error" title="That photo didn’t make it">
            {photoError}
          </InlineAlert>
        ) : null}

        {sortedPhotos.length === 0 ? (
          <EmptyState
            tone="dashed"
            icon={<Camera aria-hidden />}
            title="No photos on the wall yet"
            description="Anyone in the trip can add photos — the pastéis, the view, the group squinting into the sun. Big images are shrunk automatically before they’re stored."
            action={
              <Button type="button" disabled={processing} onClick={() => fileInputRef.current?.click()}>
                {processing ? <Spinner className="size-4" /> : <ImagePlus aria-hidden />} Add the first photo
              </Button>
            }
          />
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {sortedPhotos.map((p, i) => {
              const linked = p.itineraryItemId ? itemById.get(p.itineraryItemId) : undefined;
              const linkedDay = linked ? days.find((d) => d.id === linked.dayId) : undefined;
              const uploader = profileOf(p.uploadedBy);
              const canChange = p.uploadedBy === me.id || isOwner;
              return (
                <li key={p.id} className="break-inside-avoid">
                  <figure
                    className={cn(
                      "flex h-full flex-col overflow-hidden rounded-2xl border-2 border-line bg-card shadow-hard-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-hard",
                      i % 3 === 1 && "sm:rotate-[0.6deg]",
                      i % 3 === 2 && "sm:-rotate-[0.5deg]",
                    )}
                  >
                    <RecapPhotoImage photo={p} />
                    <figcaption className="flex flex-1 flex-col gap-2 px-4 py-3.5">
                      <p className="text-sm font-bold leading-snug">
                        {p.caption || <span className="font-normal italic text-muted-foreground">No caption</span>}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {p.takenOn ? <span>{formatDayDate(p.takenOn)}</span> : null}
                        {linked ? (
                          <>
                            <span aria-hidden>·</span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="size-3" aria-hidden /> {linked.title}
                            </span>
                          </>
                        ) : null}
                        {linkedDay ? <span className="sr-only">on {formatDayDate(linkedDay.date)}</span> : null}
                      </div>
                      <div className="mt-auto flex items-center justify-between gap-2 border-t-2 border-dashed border-line/15 pt-2.5">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                          <Avatar name={uploader.displayName} tone={uploader.accent} size="xs" />
                          <span className="truncate">
                            {uploader.displayName.split(" ")[0]}
                            {p.uploadedBy === me.id ? " (you)" : ""}
                          </span>
                        </span>
                        {canChange ? (
                          <span className="no-print flex items-center gap-0.5">
                            <Button type="button" size="iconXs" variant="ghost" aria-label={`Edit details for ${p.caption || "photo"}`} onClick={() => openEditPhoto(p)}>
                              <Pencil aria-hidden />
                            </Button>
                            <PhotoDeleteButton photo={p} />
                          </span>
                        ) : null}
                      </div>
                    </figcaption>
                  </figure>
                </li>
              );
            })}
          </ul>
        )}

        <p className="flex items-start gap-2 rounded-xl border-2 border-dashed border-line/25 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            Photos are visible to everyone in this trip. Anyone can upload; the person who added a photo (or the trip owner) can edit its caption or remove it. The JSON export includes shared plan and spending data only — never private budgets, bookings, confirmation codes or invite links.
          </span>
        </p>
      </section>

      {/* ── Dialogs ─────────────────────────────────────────────────────── */}
      <RecapEditDialog open={editOpen} onOpenChange={setEditOpen} />
      <PhotoDialog
        open={photoDialogOpen}
        onOpenChange={(v) => {
          setPhotoDialogOpen(v);
          if (!v) {
            setPendingFile(null);
            setEditingPhoto(null);
          }
        }}
        photo={editingPhoto}
        pendingFile={pendingFile}
        onDiscardFile={() => setPendingFile(null)}
      />
    </div>
  );
}

/* ── Small pieces ────────────────────────────────────────────────────────── */

function StatCard({ icon, tone, label, value, note }: { icon: React.ReactNode; tone: string; label: string; value: string; note: string }) {
  return (
    <div className="break-inside-avoid rounded-2xl border-2 border-line bg-card px-4 py-3.5 shadow-hard-xs">
      <dt className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        <span className={cn("flex size-6 shrink-0 -rotate-2 items-center justify-center rounded-md border-2 border-line [&>svg]:size-3.5", tone)}>{icon}</span>
        {label}
      </dt>
      <dd className="mt-2 font-display text-2xl uppercase leading-none tracking-wide">{value}</dd>
      <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{note}</p>
    </div>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border-2 border-line/15 bg-muted/30 px-3 py-2.5">
      <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-extrabold leading-tight">{value}</p>
      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{sub}</p>
    </div>
  );
}

function RecapPhotoImage({ photo }: { photo: RecapPhoto }) {
  const backend = useBackend();
  // `undefined` = still loading, `null` = unavailable, string = ready to show.
  const [url, setUrl] = React.useState<string | null | undefined>(undefined);

  React.useEffect(() => {
    let cancelled = false;
    void backend
      .getRecapPhotoUrl(photo.id)
      .then((u) => {
        if (!cancelled) setUrl(u ?? null);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [backend, photo.id]);

  const state = url === undefined ? "loading" : url === null ? "missing" : "ready";

  if (state === "loading") {
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center border-b-2 border-line bg-muted">
        <Spinner className="size-5" />
      </div>
    );
  }
  if (state === "missing" || !url) {
    return (
      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 border-b-2 border-line bg-muted px-4 text-center">
        <Camera className="size-6 text-muted-foreground" aria-hidden />
        <p className="text-xs font-semibold text-muted-foreground">This photo can’t be loaded right now.</p>
        <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">It may have been removed from storage.</p>
      </div>
    );
  }
  return (
    <div className="aspect-[4/3] w-full overflow-hidden border-b-2 border-line bg-muted">
      <img
        src={url}
        alt={photo.caption ? `${photo.caption}${photo.takenOn ? ` — ${formatDayDate(photo.takenOn)}` : ""}` : "Trip photo"}
        className="size-full object-cover"
        loading="lazy"
      />
    </div>
  );
}

function PhotoDeleteButton({ photo }: { photo: RecapPhoto }) {
  const backend = useBackend();
  const [confirming, setConfirming] = React.useState(false);
  const remove = useAction(() => backend.deleteRecapPhoto(photo.id), {
    success: "Photo removed from the recap",
    onSuccess: () => setConfirming(false),
  });

  if (!confirming) {
    return (
      <Button type="button" size="iconXs" variant="ghost" aria-label={`Remove ${photo.caption || "photo"}`} onClick={() => setConfirming(true)}>
        <Trash2 aria-hidden />
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-1 rounded-lg border-2 border-line/20 bg-card px-1.5 py-1">
      <span className="text-[11px] font-semibold">Remove?</span>
      <Button type="button" size="iconXs" variant="destructive" disabled={remove.pending} aria-label="Confirm remove photo" onClick={() => void remove.run()}>
        {remove.pending ? <Spinner className="size-3" /> : <Check aria-hidden />}
      </Button>
      <Button type="button" size="iconXs" variant="ghost" aria-label="Keep photo" disabled={remove.pending} onClick={() => setConfirming(false)}>
        ✕
      </Button>
    </span>
  );
}
