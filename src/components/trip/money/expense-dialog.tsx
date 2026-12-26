"use client";

import * as React from "react";
import { AlertTriangle, Check, Coins, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/feedback";
import { Avatar } from "@/components/ui/controls";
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
    if (notes.trim().length > 240) next.notes = "Keep notes to 240 characters or fewer.";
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

  const canDelete = editing && expense && (expense.createdBy === me.id || canManage);
  const remainingMinor =
    mode === "exact" && amountMinor !== null
      ? amountMinor - selectedIds.reduce((acc, id) => {
          const raw = (exactInputs[id] ?? "").trim();
          const m = raw === "" ? 0 : parseAmountToMinor(raw, trip.currency);
          return acc + (m ?? 0);
        }, 0)
      : null;

  return (
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{editing ? "Edit expense" : "Add an expense"}</DialogTitle>
          <DialogDescription>
            Pick who actually joined in, then split it equally, by exact amounts, or by shares. Every cent is accounted for — no rounding drift.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-[1.5fr_0.75fr]">
            <div className="space-y-1.5">
              <Label htmlFor="exp-title">What was it for?</Label>
              <Input
                id="exp-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={100}
                placeholder="e.g. Dinner at Ramiro"
                aria-invalid={!!errors.title || undefined}
                aria-describedby={errors.title ? "exp-title-error" : undefined}
              />
              {errors.title ? <FieldError id="exp-title-error">{errors.title}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-amount">Total ({trip.currency})</Label>
              <Input
                id="exp-amount"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                aria-invalid={!!errors.amount || undefined}
                aria-describedby={errors.amount ? "exp-amount-error" : undefined}
              />
              {errors.amount ? <FieldError id="exp-amount-error">{errors.amount}</FieldError> : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="exp-category">Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as ExpenseCategory)}>
                <SelectTrigger id="exp-category">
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
              <Input id="exp-date" type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} aria-invalid={!!errors.spentOn || undefined} />
              {errors.spentOn ? <FieldError>{errors.spentOn}</FieldError> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-payer">Paid by</Label>
              <Select value={paidBy} onValueChange={setPaidBy}>
                <SelectTrigger id="exp-payer">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {payerOptions.map(({ profile }) => (
                    <SelectItem key={profile.id} value={profile.id}>
                      {profile.displayName}
                      {profile.id === me.id ? " (you)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!canManage ? <FieldHint>Planners can record payments made by someone else.</FieldHint> : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="exp-item">Link to a stop (optional)</Label>
            <Select value={itemId} onValueChange={setItemId}>
              <SelectTrigger id="exp-item">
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
            <FieldHint>Linking keeps the cost attached to the plan — handy when a stop gets cancelled or swapped.</FieldHint>
          </div>

          <fieldset className="space-y-2.5 rounded-xl border-2 border-line/15 bg-muted/30 p-3.5">
            <legend className="px-1 text-sm font-bold">Who was in?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {roster.map(({ profile, member }) => (
                <label
                  key={profile.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2.5 rounded-xl border-2 px-3 py-2 transition-colors",
                    selected[profile.id] ? "border-line bg-card shadow-hard-xs" : "border-line/15 bg-transparent opacity-70",
                  )}
                >
                  <Checkbox checked={!!selected[profile.id]} onCheckedChange={(v) => togglePerson(profile.id, v === true)} aria-label={`Include ${profile.displayName} in the split`} />
                  <Avatar name={profile.displayName} tone={profile.accent} size="xs" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                    {profile.displayName}
                    {profile.id === me.id ? " (you)" : ""}
                  </span>
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{member.role === "member" ? "" : member.role}</span>
                </label>
              ))}
            </div>
            {errors.people ? <FieldError>{errors.people}</FieldError> : null}
            <p className="text-xs leading-snug text-muted-foreground">
              Only the people ticked here pay a share. Someone who skipped the castle doesn’t pay for the castle.
            </p>
          </fieldset>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold">How should it be split?</p>
              <SegmentedControl<SplitMode>
                ariaLabel="Split mode"
                size="sm"
                value={mode}
                onChange={switchMode}
                options={MODES.map((m) => ({ value: m, label: SPLIT_MODE_LABELS[m] }))}
              />
            </div>

            {selectedIds.length > 0 ? (
              <div className="overflow-hidden rounded-xl border-2 border-line bg-card">
                <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-line/20 bg-muted/40 px-3.5 py-2">
                  <span className="eyebrow text-muted-foreground">Split preview</span>
                  {amountMinor !== null ? (
                    <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                      Total {formatMoney(amountMinor, trip.currency)}
                    </span>
                  ) : null}
                </div>
                <ul className="divide-y-2 divide-dashed divide-line/10">
                  {selectedIds.map((id) => {
                    const profile = roster.find((r) => r.profile.id === id)?.profile;
                    return (
                      <li key={id} className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
                        <Avatar name={profile?.displayName ?? "Traveller"} tone={profile?.accent} size="xs" />
                        <span className="min-w-20 flex-1 truncate text-sm font-semibold">
                          {profile?.displayName ?? "Traveller"}
                          {id === me.id ? " (you)" : ""}
                        </span>
                        {mode === "exact" ? (
                          <span className="flex items-center gap-1.5">
                            <Input
                              aria-label={`Exact amount for ${profile?.displayName ?? "traveller"}`}
                              inputMode="decimal"
                              value={exactInputs[id] ?? ""}
                              onChange={(e) => setExactInputs((prev) => ({ ...prev, [id]: e.target.value }))}
                              className="h-9 w-24 text-right font-mono text-sm"
                              placeholder="0.00"
                            />
                            <span className="font-mono text-[10px] font-semibold text-muted-foreground">{trip.currency}</span>
                          </span>
                        ) : null}
                        {mode === "shares" ? (
                          <span className="flex items-center gap-1.5">
                            <Input
                              aria-label={`Shares for ${profile?.displayName ?? "traveller"}`}
                              inputMode="decimal"
                              value={weightInputs[id] ?? "1"}
                              onChange={(e) => setWeightInputs((prev) => ({ ...prev, [id]: e.target.value }))}
                              className="h-9 w-20 text-right font-mono text-sm"
                            />
                            <span className="font-mono text-[10px] font-semibold text-muted-foreground">shares</span>
                          </span>
                        ) : null}
                        <span className="w-24 text-right font-mono text-sm font-bold">
                          {outcome.shares ? formatMoney(outcome.shares[id] ?? 0, trip.currency) : "—"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <div className="border-t-2 border-line/15 bg-muted/30 px-3.5 py-2.5 text-xs">
                  {mode === "equal" ? (
                    <p className="flex items-start gap-2 text-muted-foreground">
                      <Coins className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span>Split evenly between {selectedIds.length}. Any leftover cents rotate deterministically, so the same person isn’t always the one paying them.</span>
                    </p>
                  ) : mode === "exact" ? (
                    <p className={cn("flex items-start gap-2 font-semibold", remainingMinor === 0 ? "text-success" : "text-destructive")}>
                      {remainingMinor === 0 ? <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                      <span>
                        {outcome.error
                          ? outcome.error
                          : remainingMinor === 0
                            ? "Exact amounts add up to the total."
                            : remainingMinor! > 0
                              ? `${formatMoney(remainingMinor!, trip.currency)} left to assign.`
                              : `Over by ${formatMoney(Math.abs(remainingMinor!), trip.currency)}.`}
                      </span>
                    </p>
                  ) : (
                    <p className="flex items-start gap-2 text-muted-foreground">
                      <Coins className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span>Weighted by shares using the largest-remainder method: a 2-share person pays twice a 1-share person, and the total still matches to the cent.</span>
                    </p>
                  )}
                </div>
              </div>
            ) : null}
            {errors.split ? <FieldError>{errors.split}</FieldError> : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="exp-notes">Notes (optional)</Label>
            <Textarea id="exp-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={240} placeholder="Receipt reference, who had what…" aria-invalid={!!errors.notes || undefined} />
            {errors.notes ? <FieldError>{errors.notes}</FieldError> : null}
          </div>

          {canDelete && expense ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-dashed border-line/20 pt-3">
              {confirmDelete ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">Delete this expense for everyone?</span>
                  <Button type="button" size="sm" variant="destructive" disabled={remove.pending} onClick={() => void remove.run()}>
                    {remove.pending ? <Spinner className="size-3.5" /> : <Trash2 aria-hidden />} Yes, delete
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </Button>
                </div>
              ) : (
                <Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                  <Trash2 aria-hidden /> Delete expense
                </Button>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.pending || !!outcome.error || amountMinor === null}>
              {save.pending ? <Spinner className="size-4" /> : null}
              {save.pending ? "Saving…" : editing ? "Save changes" : "Add expense"}
            </Button>
          </DialogFooter>
        </form>
    </DialogContent>
  );
}
