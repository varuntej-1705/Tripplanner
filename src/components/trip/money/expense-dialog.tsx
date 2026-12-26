"use client";

import * as React from "react";
import { AlertTriangle, Check, ChevronDown, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/controls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/feedback";
import { useTrip } from "@/components/trip/trip-context";
import { SegmentedControl } from "@/components/trip/ui";
import { useAction, useBackend } from "@/lib/hooks/provider";
import {
  allocateEqual,
  allocateExact,
  allocateShares,
  formatMoney,
  minorToInput,
  parseAmountToMinor,
} from "@/lib/domain/money";
import { formatDayDate, isValidISODate, todayInTimezone } from "@/lib/domain/time";
import {
  EXPENSE_CATEGORY_LABELS,
  SPLIT_MODE_LABELS,
  type Expense,
  type ExpenseCategory,
  type SplitMode,
} from "@/lib/data/types";
import { cn } from "@/lib/utils";

const CATEGORIES: ExpenseCategory[] = ["food", "transport", "stay", "activity", "shopping", "other"];
const MODES: SplitMode[] = ["equal", "exact", "shares"];

interface SplitOutcome {
  shares: Record<string, number> | null;
  error: string | null;
}

/** Pure split preview for the form: equal, exact amounts, or weighted shares. */
function computeSplitOutcome(args: {
  amountMinor: number | null;
  selectedIds: string[];
  mode: SplitMode;
  exactInputs: Record<string, string>;
  weightInputs: Record<string, string>;
  rotationSeed: string;
  currency: string;
  nameOf: (userId: string) => string;
}): SplitOutcome {
  const { amountMinor, selectedIds, mode, exactInputs, weightInputs, rotationSeed, currency, nameOf } = args;
  if (amountMinor === null) return { shares: null, error: null };
  if (selectedIds.length === 0) return { shares: null, error: "Choose at least one person to split with." };
  try {
    if (mode === "equal") {
      return { shares: allocateEqual(amountMinor, selectedIds, rotationSeed), error: null };
    }
    if (mode === "exact") {
      const entries: Array<{ userId: string; amountMinor: number }> = [];
      for (const id of selectedIds) {
        const raw = (exactInputs[id] ?? "").trim();
        const minor = raw === "" ? 0 : parseAmountToMinor(raw, currency);
        if (minor === null) return { shares: null, error: `Enter a valid amount for ${nameOf(id)}.` };
        entries.push({ userId: id, amountMinor: minor });
      }
      const res = allocateExact(amountMinor, entries);
      if (!res.ok) return { shares: null, error: res.error };
      return { shares: res.shares, error: null };
    }
    const entries: Array<{ userId: string; weight: number }> = [];
    for (const id of selectedIds) {
      const raw = (weightInputs[id] ?? "").trim();
      const weight = Number(raw);
      if (raw === "" || !Number.isFinite(weight) || weight <= 0) {
        return { shares: null, error: `Shares for ${nameOf(id)} must be greater than zero.` };
      }
      entries.push({ userId: id, weight });
    }
    const res = allocateShares(amountMinor, entries, rotationSeed);
    if (!res.ok) return { shares: null, error: res.error };
    return { shares: res.shares, error: null };
  } catch {
    return { shares: null, error: "Couldn’t work out the split for these values." };
  }
}

export function ExpenseDialog({
  open,
  onOpenChange,
  expense,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  expense?: Expense | null;
  onDeleted?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Fresh form per opening: seeded from the expense being edited, or a clean split for everyone. */}
      {open ? (
        <ExpenseDialogForm
          key={expense ? `edit:${expense.id}` : "new"}
          expense={expense}
          onDeleted={onDeleted}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function ExpenseDialogForm({
  expense,
  onDeleted,
  onOpenChange,
}: {
  expense?: Expense | null;
  onDeleted?: () => void;
  onOpenChange: (v: boolean) => void;
}) {
  const backend = useBackend();
  const { bundle, tripId, me, canManage, roster, nameOf, dayById } = useTrip();
  const { trip, expenseParticipants, items } = bundle;
  const editing = !!expense;
  const today = React.useMemo(() => todayInTimezone(trip.timezone), [trip.timezone]);

  const [title, setTitle] = React.useState(() => expense?.title ?? "");
  const [amount, setAmount] = React.useState(() => (expense ? minorToInput(expense.amountMinor, trip.currency) : ""));
  const [category, setCategory] = React.useState<ExpenseCategory>(() => expense?.category ?? "food");
  const [spentOn, setSpentOn] = React.useState(() => expense?.spentOn ?? today);
  const [paidBy, setPaidBy] = React.useState(() => expense?.paidBy ?? me.id);
  const [itemId, setItemId] = React.useState(() => expense?.itineraryItemId ?? "none");
  const [mode, setMode] = React.useState<SplitMode>(() => expense?.splitMode ?? "equal");
  const [selected, setSelected] = React.useState<Record<string, boolean>>(() => {
    const sel: Record<string, boolean> = {};
    if (expense) {
      for (const p of expenseParticipants) if (p.expenseId === expense.id) sel[p.userId] = true;
    } else {
      for (const { profile } of roster) sel[profile.id] = true;
    }
    return sel;
  });
  const [exactInputs, setExactInputs] = React.useState<Record<string, string>>(() => {
    const ex: Record<string, string> = {};
    if (expense) {
      for (const p of expenseParticipants) if (p.expenseId === expense.id) ex[p.userId] = minorToInput(p.shareMinor, trip.currency);
    }
    return ex;
  });
  const [weightInputs, setWeightInputs] = React.useState<Record<string, string>>(() => {
    const wt: Record<string, string> = {};
    if (expense) {
      const existing = expenseParticipants.filter((p) => p.expenseId === expense.id);
      for (const p of existing) wt[p.userId] = String(p.weight ?? 1);
    } else {
      for (const { profile } of roster) wt[profile.id] = "1";
    }
    return wt;
  });
  const [notes, setNotes] = React.useState(() => expense?.notes ?? "");
  const [showMore, setShowMore] = React.useState(() => Boolean(expense?.notes || (expense?.itineraryItemId && expense.itineraryItemId !== "none")));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const payerOptions = canManage ? roster : roster.filter((r) => r.profile.id === me.id);
  const orderedStops = React.useMemo(
    () =>
      [...items]
        .filter((i) => i.status === "confirmed")
        .sort((a, b) => (dayById.get(a.dayId)?.date ?? "").localeCompare(dayById.get(b.dayId)?.date ?? "") || a.position - b.position),
    [items, dayById],
  );

  const amountMinor = parseAmountToMinor(amount, trip.currency);
  const selectedIds = roster.filter((r) => selected[r.profile.id]).map((r) => r.profile.id);
  const rotationSeed = `${tripId}:${spentOn}:${title.trim()}:${amountMinor ?? 0}`;

  const outcome: SplitOutcome = computeSplitOutcome({
    amountMinor,
    selectedIds,
    mode,
    exactInputs,
    weightInputs,
    rotationSeed,
    currency: trip.currency,
    nameOf,
  });

  const save = useAction(
    (input: Parameters<typeof backend.saveExpense>[0]) => backend.saveExpense(input),
    { success: editing ? "Expense updated" : "Expense added", onSuccess: () => onOpenChange(false) },
  );
  const remove = useAction(() => backend.deleteExpense(expense!.id), {
    success: "Expense deleted",
    onSuccess: () => {
      onOpenChange(false);
      onDeleted?.();
    },
  });

  const togglePerson = (id: string, checked: boolean) => {
    setSelected((prev) => ({ ...prev, [id]: checked }));
    setExactInputs((prev) => {
      if (!checked || (prev[id] && prev[id].trim() !== "")) return prev;
      // Sensible starting point for exact mode: an even slice.
      const n = Math.max(1, selectedIds.length + (checked ? 1 : 0));
      if (amountMinor === null) return prev;
      return { ...prev, [id]: minorToInput(Math.floor(amountMinor / n), trip.currency) };
    });
  };

  const switchMode = (next: SplitMode) => {
    setMode(next);
    if (next === "exact" && outcome.shares) {
      // Keep what the preview currently shows as a starting point.
      setExactInputs((prev) => {
        const out = { ...prev };
        for (const id of selectedIds) out[id] = minorToInput(outcome.shares![id] ?? 0, trip.currency);
        return out;
      });
    }
    if (next === "shares") {
      setWeightInputs((prev) => {
        const out = { ...prev };
        for (const id of selectedIds) if (!out[id] || Number(out[id]) <= 0) out[id] = "1";
        return out;
      });
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const trimmed = title.trim();
    if (!trimmed) next.title = "What was this for?";
    else if (trimmed.length > 100) next.title = "Keep the title to 100 characters or fewer.";
    if (amount.trim() === "") next.amount = "Enter the amount.";
    else if (amountMinor === null) next.amount = "Enter a valid amount like 24.50.";
    else if (amountMinor <= 0) next.amount = "The amount must be greater than zero.";
    if (!isValidISODate(spentOn)) next.spentOn = "Pick the date you spent it.";
    if (selectedIds.length === 0) next.people = "Choose at least one person to split with.";
    if (notes.trim().length > 240) {
      next.notes = "Keep notes to 240 characters or fewer.";
      setShowMore(true);
    }
    if (outcome.error) next.split = outcome.error;
    setErrors(next);
    if (Object.keys(next).length > 0 || !outcome.shares || amountMinor === null) return;

    const shares = selectedIds.map((id) => ({
      userId: id,
      shareMinor: outcome.shares![id] ?? 0,
      ...(mode === "shares" ? { weight: Number(weightInputs[id]) } : {}),
    }));

    await save.run({
      id: expense?.id,
      tripId,
      title: trimmed,
      amountMinor,
      paidBy,
      category,
      itineraryItemId: itemId === "none" ? null : itemId,
      splitMode: mode,
      spentOn,
      notes: notes.trim() || null,
      shares,
    });
  };

  const canDelete = editing && expense && expense.createdBy === me.id;
  const remainingMinor =
    mode === "exact" && amountMinor !== null
      ? amountMinor - selectedIds.reduce((acc, id) => {
          const raw = (exactInputs[id] ?? "").trim();
          const m = raw === "" ? 0 : parseAmountToMinor(raw, trip.currency);
          return acc + (m ?? 0);
        }, 0)
      : null;

  const perPersonHint =
    mode === "equal" && amountMinor !== null && selectedIds.length > 0 && outcome.shares
      ? `${formatMoney(outcome.shares[selectedIds[0]] ?? 0, trip.currency)} each · ${selectedIds.length}`
      : selectedIds.length > 0
        ? `${selectedIds.length} ${selectedIds.length === 1 ? "person" : "people"}`
        : null;

  return (
    <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg sm:p-0">
      <form onSubmit={submit} className="flex max-h-[88dvh] flex-col" noValidate>
        {/* Fixed header */}
        <DialogHeader className="shrink-0 border-b border-line/60 px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
          <DialogTitle>{editing ? "Edit expense" : "Add an expense"}</DialogTitle>
          <DialogDescription className="text-[13px]">
            {editing ? "Only you can edit or delete this expense." : "Enter the total and choose who shares it."}
          </DialogDescription>
        </DialogHeader>

        {/* Clean scrollable body */}
        <div className="scrollbar-none flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Amount hero input */}
          <div className="rounded-2xl border border-line/70 bg-muted/40 p-4 focus-within:border-primary/70 focus-within:bg-card">
            <div className="flex items-baseline gap-2.5">
              <span className="font-mono text-sm font-semibold text-muted-foreground">{trip.currency}</span>
              <input
                id="exp-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                autoFocus={!editing}
                aria-label={`Total amount in ${trip.currency}`}
                aria-invalid={!!errors.amount || undefined}
                className="w-full bg-transparent font-mono text-3xl font-semibold tracking-tight text-foreground placeholder:text-muted-foreground/40 focus:outline-none"
              />
            </div>
            {errors.amount ? <div className="mt-2"><FieldError id="exp-amount-error">{errors.amount}</FieldError></div> : null}
          </div>

          {/* Title */}
          <div className="space-y-1.5">
            <Label htmlFor="exp-title">What was it for?</Label>
            <Input
              id="exp-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={100}
              placeholder="e.g. Dinner, cab to station, stay"
              aria-invalid={!!errors.title || undefined}
              aria-describedby={errors.title ? "exp-title-error" : undefined}
            />
            {errors.title ? <FieldError id="exp-title-error">{errors.title}</FieldError> : null}
          </div>

          {/* Compact metadata row */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="exp-category">Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as ExpenseCategory)}>
                <SelectTrigger id="exp-category" className="h-11 rounded-xl border border-line/80 bg-muted/55">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {EXPENSE_CATEGORY_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-date">Date</Label>
              <Input
                id="exp-date"
                type="date"
                value={spentOn}
                onChange={(e) => setSpentOn(e.target.value)}
                aria-invalid={!!errors.spentOn || undefined}
              />
              {errors.spentOn ? <FieldError>{errors.spentOn}</FieldError> : null}
            </div>
            <div className="col-span-2 space-y-1.5 sm:col-span-1">
              <Label htmlFor="exp-payer">Paid by</Label>
              <Select value={paidBy} onValueChange={setPaidBy}>
                <SelectTrigger id="exp-payer" className="h-11 rounded-xl border border-line/80 bg-muted/55">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {payerOptions.map(({ profile }) => (
                    <SelectItem key={profile.id} value={profile.id}>
                      {profile.displayName.split(" ")[0]}
                      {profile.id === me.id ? " (you)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Split between + mode */}
          <div className="space-y-3 rounded-2xl border border-line/60 bg-muted/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-foreground">Split with</span>
              <SegmentedControl<SplitMode>
                ariaLabel="Split mode"
                size="sm"
                value={mode}
                onChange={switchMode}
                options={MODES.map((m) => ({ value: m, label: SPLIT_MODE_LABELS[m] }))}
              />
            </div>

            {/* Selectable member chips */}
            <div className="flex flex-wrap gap-2">
              {roster.map(({ profile }) => {
                const isOn = !!selected[profile.id];
                return (
                  <button
                    key={profile.id}
                    type="button"
                    aria-pressed={isOn}
                    onClick={() => togglePerson(profile.id, !isOn)}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      isOn
                        ? "border-primary/60 bg-primary/12 text-foreground"
                        : "border-line/60 bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Avatar name={profile.displayName} tone={profile.accent} size="xs" />
                    <span className="max-w-24 truncate">
                      {profile.displayName.split(" ")[0]}
                      {profile.id === me.id ? " (you)" : ""}
                    </span>
                    {isOn ? <Check className="size-3.5 text-primary" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
            {errors.people ? <FieldError>{errors.people}</FieldError> : null}

            {/* Clean per-person split preview */}
            {selectedIds.length > 0 ? (
              <div className="overflow-hidden rounded-xl border border-line/50 bg-card">
                <ul className="divide-y divide-line/40">
                  {selectedIds.map((id) => {
                    const profile = roster.find((r) => r.profile.id === id)?.profile;
                    return (
                      <li key={id} className="flex items-center gap-2.5 px-3.5 py-2.5">
                        <Avatar name={profile?.displayName ?? "Traveller"} tone={profile?.accent} size="xs" />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
                          {profile?.displayName.split(" ")[0] ?? "Traveller"}
                          {id === me.id ? " (you)" : ""}
                        </span>
                        {mode === "exact" ? (
                          <Input
                            aria-label={`Exact amount for ${profile?.displayName ?? "traveller"}`}
                            inputMode="decimal"
                            value={exactInputs[id] ?? ""}
                            onChange={(e) => setExactInputs((prev) => ({ ...prev, [id]: e.target.value }))}
                            className="h-8 w-24 rounded-lg px-2.5 text-right font-mono text-xs"
                            placeholder="0.00"
                          />
                        ) : mode === "shares" ? (
                          <span className="flex items-center gap-1">
                            <Input
                              aria-label={`Shares for ${profile?.displayName ?? "traveller"}`}
                              inputMode="decimal"
                              value={weightInputs[id] ?? "1"}
                              onChange={(e) => setWeightInputs((prev) => ({ ...prev, [id]: e.target.value }))}
                              className="h-8 w-16 rounded-lg px-2 text-right font-mono text-xs"
                            />
                            <span className="font-mono text-[11px] text-muted-foreground">×</span>
                          </span>
                        ) : null}
                        <span className="w-20 text-right font-mono text-[13px] font-semibold text-foreground">
                          {outcome.shares ? formatMoney(outcome.shares[id] ?? 0, trip.currency) : "—"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {mode === "exact" && amountMinor !== null ? (
                  <div className="border-t border-line/40 bg-muted/25 px-3.5 py-2 text-xs">
                    <p className={cn("flex items-center gap-1.5 font-medium", remainingMinor === 0 ? "text-success" : "text-destructive")}>
                      {remainingMinor === 0 ? <Check className="size-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="size-3.5 shrink-0" aria-hidden />}
                      <span>
                        {outcome.error
                          ? outcome.error
                          : remainingMinor === 0
                            ? "Adds up exactly."
                            : remainingMinor! > 0
                              ? `${formatMoney(remainingMinor!, trip.currency)} left to assign.`
                              : `Over by ${formatMoney(Math.abs(remainingMinor!), trip.currency)}.`}
                      </span>
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}
            {errors.split && mode !== "exact" ? <FieldError>{errors.split}</FieldError> : null}
          </div>

          {/* Collapsible More details */}
          <div className="rounded-2xl border border-line/50 bg-muted/20 px-3.5 py-1">
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              aria-expanded={showMore}
              className="flex w-full items-center justify-between py-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <span>More details{!showMore && (notes.trim() || itemId !== "none") ? " · added" : ""}</span>
              <ChevronDown className={cn("size-4 transition-transform", showMore && "rotate-180")} aria-hidden />
            </button>

            {showMore ? (
              <div className="space-y-4 border-t border-line/40 pb-3.5 pt-3">
                <div className="space-y-1.5">
                  <Label htmlFor="exp-item">Link to a stop (optional)</Label>
                  <Select value={itemId} onValueChange={setItemId}>
                    <SelectTrigger id="exp-item" className="h-11 rounded-xl border border-line/80 bg-muted/55">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not linked to a stop</SelectItem>
                      {orderedStops.map((it) => (
                        <SelectItem key={it.id} value={it.id}>
                          {formatDayDate(dayById.get(it.dayId)?.date ?? "")} · {it.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="exp-notes">Notes (optional)</Label>
                  <Textarea
                    id="exp-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={2}
                    maxLength={240}
                    placeholder="Bill note, who ordered what…"
                    aria-invalid={!!errors.notes || undefined}
                  />
                  {errors.notes ? <FieldError>{errors.notes}</FieldError> : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Sticky footer with summary & single primary action */}
        <DialogFooter className="mt-0 shrink-0 flex-row items-center justify-between gap-3 border-t border-line/60 bg-card px-5 py-4 sm:px-6">
          <div className="min-w-0">
            {canDelete && expense ? (
              confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <Button type="button" size="sm" variant="destructive" disabled={remove.pending} onClick={() => void remove.run()}>
                    {remove.pending ? <Spinner className="size-3.5" /> : <Trash2 className="size-3.5" aria-hidden />} Confirm
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                    Keep
                  </Button>
                </div>
              ) : (
                <Button type="button" size="sm" variant="ghost" className="px-2 text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="size-4" aria-hidden /> Delete
                </Button>
              )
            ) : perPersonHint ? (
              <p className="truncate font-mono text-xs text-muted-foreground">{perPersonHint}</p>
            ) : (
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
            )}
          </div>

          <Button type="submit" disabled={save.pending || !!outcome.error || amountMinor === null} className="shrink-0">
            {save.pending ? <Spinner className="size-4" /> : null}
            {save.pending ? "Saving…" : editing ? "Save changes" : "Add expense"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
