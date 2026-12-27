"use client";

import * as React from "react";
import {
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  EyeOff,
  HandCoins,
  Lock,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BudgetDialog } from "@/components/trip/money/budget-dialog";
import { ExpenseDialog } from "@/components/trip/money/expense-dialog";
import { RoadTripCalculatorCard } from "@/components/trip/money/road-trip-calculator";
import { SettlementDialog, type SettlementPreset } from "@/components/trip/money/settlement-dialog";
import { UpiSettingsCard } from "@/components/trip/money/upi-settings-card";
import { useTrip } from "@/components/trip/trip-context";
import { EXPENSE_CATEGORY_ICONS } from "@/components/trip/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar, Progress } from "@/components/ui/controls";
import { EmptyState, InlineAlert, Spinner } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction, useBackend } from "@/lib/hooks/provider";
import {
  computeBalances,
  computeSettleUp,
  formatMoney,
  formatSignedMoney,
  sharesByUser,
  totalSpentMinor,
} from "@/lib/domain/money";
import { canEditExpense } from "@/lib/domain/permissions";
import { formatInstantTime, formatShortDate, todayInTimezone } from "@/lib/domain/time";
import {
  EXPENSE_CATEGORY_LABELS,
  SPLIT_MODE_LABELS,
  type Expense,
  type ExpenseCategory,
} from "@/lib/data/types";
import { cn } from "@/lib/utils";

const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  food: "var(--primary)",
  transport: "var(--secondary)",
  stay: "var(--lime)",
  activity: "var(--sky)",
  shopping: "var(--sun)",
  other: "var(--muted-foreground)",
};

const CATEGORY_SHORT: Record<ExpenseCategory, string> = {
  food: "Food",
  transport: "Transport",
  stay: "Stay",
  activity: "Activities",
  shopping: "Shopping",
  other: "Other",
};

const ALL_CATEGORIES: ExpenseCategory[] = ["food", "transport", "stay", "activity", "shopping", "other"];

export default function MoneyPage() {
  const backend = useBackend();
  const { bundle, me, myRole, roster, nameOf, dayById, profileOf } = useTrip();
  const { trip, expenses, expenseParticipants, settlements, reminders = [], myBudget, items } = bundle;

  const [expenseOpen, setExpenseOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Expense | null>(null);
  const [budgetOpen, setBudgetOpen] = React.useState(false);
  const [settlementOpen, setSettlementOpen] = React.useState(false);
  const [settlementPreset, setSettlementPreset] = React.useState<SettlementPreset | null>(null);
  const [categoryFilter, setCategoryFilter] = React.useState<"all" | ExpenseCategory>("all");
  const [query, setQuery] = React.useState("");
  const [confirmSettlement, setConfirmSettlement] = React.useState<string | null>(null);
  const [rejectingId, setRejectingId] = React.useState<string | null>(null);
  const [rejectReason, setRejectReason] = React.useState("");
  const [moneyTab, setMoneyTab] = React.useState<"expenses" | "settle" | "settings">("expenses");
  const [nowMs, setNowMs] = React.useState(0);

  React.useEffect(() => {
    const first = window.setTimeout(() => setNowMs(Date.now()), 0);
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);

  const memberIds = roster.map((r) => r.profile.id);
  const balances = React.useMemo(
    () => computeBalances(memberIds, expenses, expenseParticipants, settlements),
    [memberIds, expenses, expenseParticipants, settlements],
  );
  const transfers = React.useMemo(() => computeSettleUp(balances), [balances]);

  const total = totalSpentMinor(expenses);
  const shareMap = React.useMemo(() => sharesByUser(expenseParticipants), [expenseParticipants]);
  const myShare = shareMap[me.id] ?? 0;
  const myBalance = balances.find((b) => b.userId === me.id);
  const myPaid = myBalance?.paidMinor ?? 0;
  const myNet = myBalance?.netMinor ?? 0;

  const sortedExpenses = React.useMemo(
    () => [...expenses].sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.createdAt.localeCompare(a.createdAt)),
    [expenses],
  );
  const filtered = sortedExpenses.filter((e) => {
    if (categoryFilter !== "all" && e.category !== categoryFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return e.title.toLowerCase().includes(q) || nameOf(e.paidBy).toLowerCase().includes(q);
  });

  /* ── Charts ─────────────────────────────────────────────────────────── */
  const categoryData = ALL_CATEGORIES.map((c) => ({
    key: c,
    name: CATEGORY_SHORT[c],
    total: expenses.filter((e) => e.category === c).reduce((acc, e) => acc + e.amountMinor, 0),
    fill: CATEGORY_COLORS[c],
  })).filter((d) => d.total > 0);

  const dayData = React.useMemo(() => {
    const dates = Array.from(new Set(expenses.map((e) => e.spentOn))).sort();
    const expenseDates = new Map(expenses.map((e) => [e.id, e.spentOn]));
    const spentByDay = new Map<string, { total: number; mine: number }>();
    for (const d of dates) spentByDay.set(d, { total: 0, mine: 0 });
    for (const e of expenses) {
      const row = spentByDay.get(e.spentOn)!;
      row.total += e.amountMinor;
    }
    for (const p of expenseParticipants) {
      const d = expenseDates.get(p.expenseId);
      if (d && p.userId === me.id) spentByDay.get(d)!.mine += p.shareMinor;
    }
    const tripDayIndex = new Map(sortedDayDates(bundle.days).map((date, i) => [date, i + 1] as const));
    return dates.map((d) => ({
      date: d,
      name: tripDayIndex.has(d) ? `Day ${tripDayIndex.get(d)}` : formatShortDate(d),
      full: formatShortDate(d),
      total: spentByDay.get(d)!.total,
      mine: spentByDay.get(d)!.mine,
    }));
  }, [expenses, expenseParticipants, me.id, bundle.days]);

  /* ── Budget ─────────────────────────────────────────────────────────── */
  const budgetLimit = myBudget?.limitMinor ?? 0;
  const budgetPct = myBudget && budgetLimit > 0 ? Math.round((myShare / budgetLimit) * 100) : 0;
  const budgetRemaining = Math.max(0, budgetLimit - myShare);
  const budgetAlertPct = myBudget?.alertThresholdPct ?? 80;
  const overBudget = !!myBudget && myShare > budgetLimit;
  const nearBudget = !!myBudget && !overBudget && budgetPct >= budgetAlertPct;

  const deleteSettlement = useAction((id: string) => backend.deleteSettlement(id), {
    success: "Payment removed",
    onSuccess: () => setConfirmSettlement(null),
  });

  const respondSettlement = useAction(
    (id: string, decision: "confirm" | "reject", reason: string | null) =>
      backend.respondSettlement(id, decision, reason),
    {
      success: (_r, _id, decision) =>
        decision === "confirm" ? "Payment confirmed — balances updated" : "Payment rejected",
      onSuccess: () => {
        setRejectingId(null);
        setRejectReason("");
      },
    },
  );

  const sendReminder = useAction(
    (fromUserId: string, amountMinor: number) => backend.sendSettlementReminder(trip.id, fromUserId, amountMinor),
    { success: "Gentle reminder sent" },
  );

  const confirmedCount = settlements.filter((s) => (s.status ?? "confirmed") === "confirmed").length;
  const pendingSettlements = settlements.filter((s) => s.status === "pending");
  const pendingForMe = pendingSettlements.filter((s) => s.toUser === me.id).length;

  const openAdd = () => {
    setEditing(null);
    setExpenseOpen(true);
  };
  const openEdit = (e: Expense) => {
    setEditing(e);
    setExpenseOpen(true);
  };
  const openSettlement = (preset: SettlementPreset | null) => {
    setSettlementPreset(preset);
    setSettlementOpen(true);
  };

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-clip">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-sans text-2xl font-semibold tracking-tight text-foreground">Money</h1>
        {moneyTab === "expenses" ? (
          <Button onClick={openAdd}>
            <Plus aria-hidden /> Add expense
          </Button>
        ) : moneyTab === "settle" ? (
          <Button onClick={() => openSettlement(null)}>
            <HandCoins aria-hidden /> Settle up
          </Button>
        ) : null}
      </div>

      {/* Single compact balance summary (tap for breakdown) */}
      <Card padding="none" className="overflow-hidden">
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 hover:bg-muted/25">
            <div className="min-w-0">
              <p className="font-mono text-xs text-muted-foreground">
                {myNet > 0 ? "You’re owed" : myNet < 0 ? "You owe" : "Your balance"}
              </p>
              <p
                className={cn(
                  "mt-0.5 font-mono text-2xl font-semibold leading-tight tracking-tight",
                  myNet < 0 ? "text-primary" : "text-foreground",
                )}
              >
                {myNet === 0 ? "All settled" : formatMoney(Math.abs(myNet), trip.currency)}
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              {formatMoney(total, trip.currency)} total
              <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
            </span>
          </summary>
          <dl className="grid grid-cols-2 gap-3 border-t border-line/50 bg-muted/15 px-5 py-4 sm:grid-cols-4">
            <div>
              <dt className="font-mono text-[11px] text-muted-foreground">Group total</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold">{formatMoney(total, trip.currency)}</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] text-muted-foreground">Your share</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold">{formatMoney(myShare, trip.currency)}</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] text-muted-foreground">You paid</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold">{formatMoney(myPaid, trip.currency)}</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] text-muted-foreground">To settle</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold">
                {transfers.length === 0 ? "Done" : `${transfers.length} ${transfers.length === 1 ? "pay" : "pays"} · ${confirmedCount} done`}
              </dd>
            </div>
          </dl>
        </details>
      </Card>

      {/* Clean 3-tab switcher */}
      <div className="grid grid-cols-3 rounded-2xl border border-line/70 bg-muted/50 p-1" role="tablist" aria-label="Money sections">
        {(
          [
            { key: "expenses", label: "Expenses", count: expenses.length },
            { key: "settle", label: "Settle up", count: pendingForMe },
            { key: "settings", label: "Budget & UPI", count: 0 },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={moneyTab === item.key}
            onClick={() => setMoneyTab(item.key)}
            className={cn(
              "inline-flex h-9 items-center justify-center gap-1 rounded-xl px-2 text-xs font-medium transition-colors sm:text-[13px]",
              moneyTab === item.key
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="truncate">{item.label}</span>
            {item.key === "settle" && item.count > 0 ? (
              <span className="rounded-full bg-primary/20 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-primary">
                {item.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <RoadTripCalculatorCard />

      <div className="min-w-0 max-w-full space-y-6">
        <div className={cn("min-w-0 max-w-full space-y-6", moneyTab === "settings" && "hidden")}>
          {/* Settle-up */}
          <Card padding="none" className={cn("min-w-0 max-w-full overflow-hidden", moneyTab !== "settle" && "hidden")}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/50 px-5 pb-3.5 pt-4">
              <h2 className="font-sans text-base font-semibold text-foreground">Who pays whom</h2>
              <span className="font-mono text-xs text-muted-foreground">{roster.length} travellers</span>
            </div>
            <div className="space-y-4 px-5 py-4">
              {transfers.length === 0 ? (
                <div className="flex items-center gap-3 rounded-xl border-2 border-line/15 bg-lime/25 px-4 py-3.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border-2 border-line bg-lime text-lime-foreground shadow-hard-xs">
                    <Check className="size-4" aria-hidden />
                  </span>
                  <p className="text-sm font-semibold leading-snug">All square — no payments needed between the group right now.</p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {transfers.map((t) => {
                    const from = profileOf(t.fromUserId);
                    const to = profileOf(t.toUserId);
                    const iAmPayer = t.fromUserId === me.id;
                    const iAmPayee = t.toUserId === me.id;
                    const pendingRow = pendingSettlements.find(
                      (s) => s.fromUser === t.fromUserId && s.toUser === t.toUserId,
                    );
                    const hasPending = !!pendingRow;
                    const latestReminder = reminders.find(
                      (r) => r.fromUser === t.fromUserId && r.toUser === t.toUserId,
                    );
                    const reminderCoolingDown =
                      !!latestReminder &&
                      nowMs > 0 &&
                      nowMs - new Date(latestReminder.createdAt).getTime() < 24 * 60 * 60_000;
                    const hoursLeft =
                      latestReminder && nowMs > 0
                        ? Math.max(
                            1,
                            Math.ceil(
                              (24 * 60 * 60_000 - (nowMs - new Date(latestReminder.createdAt).getTime())) /
                                3_600_000,
                            ),
                          )
                        : 0;
                    return (
                      <li key={`${t.fromUserId}-${t.toUserId}`} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line/70 bg-muted/30 px-4 py-3">
                        <span className="flex items-center gap-2">
                          <Avatar name={from.displayName} tone={from.accent} size="sm" />
                          <span className="text-sm font-bold">{from.displayName.split(" ")[0]}</span>
                        </span>
                        <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-label="pays" />
                        <span className="flex items-center gap-2">
                          <Avatar name={to.displayName} tone={to.accent} size="sm" />
                          <span className="text-sm font-bold">{to.displayName.split(" ")[0]}</span>
                        </span>
                        <span className="ml-auto font-mono text-lg font-bold">{formatMoney(t.amountMinor, trip.currency)}</span>
                        {iAmPayer ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={hasPending}
                              disabled={deleteSettlement.pending}
                              aria-label={hasPending ? "Marked as paid — tap to undo" : "Not paid — tap to mark as paid"}
                              onClick={() => {
                                if (pendingRow) {
                                  void deleteSettlement.run(pendingRow.id);
                                } else {
                                  openSettlement({ fromUserId: t.fromUserId, toUserId: t.toUserId, amountMinor: t.amountMinor });
                                }
                              }}
                              className={cn(
                                "inline-flex h-8 items-center gap-2 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                                hasPending
                                  ? "border-sun/60 bg-sun/20 text-foreground"
                                  : "border-line/70 bg-card text-muted-foreground hover:border-primary/60 hover:text-foreground",
                              )}
                            >
                              {hasPending ? (
                                <Clock className="size-3.5 text-amber-600 dark:text-sun" aria-hidden />
                              ) : (
                                <Circle className="size-3.5 text-muted-foreground" aria-hidden />
                              )}
                              <span>{hasPending ? "Pending" : "Unpaid"}</span>
                              <span
                                aria-hidden
                                className={cn(
                                  "relative inline-flex h-4 w-7 items-center rounded-full transition-colors",
                                  hasPending ? "bg-sun" : "bg-muted",
                                )}
                              >
                                <span
                                  className={cn(
                                    "inline-block size-3 rounded-full bg-background transition-transform",
                                    hasPending ? "translate-x-3.5" : "translate-x-0.5",
                                  )}
                                />
                              </span>
                            </button>
                            {!hasPending ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => openSettlement({ fromUserId: t.fromUserId, toUserId: t.toUserId, amountMinor: t.amountMinor })}
                              >
                                <HandCoins aria-hidden /> Pay
                              </Button>
                            ) : null}
                          </div>
                        ) : iAmPayee ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {pendingRow ? (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={false}
                                disabled={respondSettlement.pending}
                                aria-label="Confirm payment received"
                                onClick={() => void respondSettlement.run(pendingRow.id, "confirm", null)}
                                className="inline-flex h-8 items-center gap-2 rounded-full border border-primary/50 bg-primary/15 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-primary/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                              >
                                <CheckCircle2 className="size-3.5 text-primary" aria-hidden />
                                <span>Mark paid</span>
                                <span aria-hidden className="relative inline-flex h-4 w-7 items-center rounded-full bg-primary/40">
                                  <span className="inline-block size-3 translate-x-0.5 rounded-full bg-background" />
                                </span>
                              </button>
                            ) : (
                              <>
                                <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line/60 bg-card px-2.5 text-xs text-muted-foreground">
                                  <Circle className="size-3.5" aria-hidden /> Unpaid
                                </span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={sendReminder.pending || reminderCoolingDown}
                                  onClick={() => void sendReminder.run(t.fromUserId, t.amountMinor)}
                                >
                                  <Bell aria-hidden />
                                  {reminderCoolingDown ? `${hoursLeft}h` : "Remind"}
                                </Button>
                              </>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-line/50 px-2.5 text-xs text-muted-foreground">
                            {hasPending ? (
                              <>
                                <Clock className="size-3.5 text-amber-600 dark:text-sun" aria-hidden /> Pending
                              </>
                            ) : (
                              <>
                                <Circle className="size-3.5" aria-hidden /> Unpaid
                              </>
                            )}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Balances — fits cleanly at 360px with zero page overflow */}
              <div className="w-full min-w-0 overflow-x-auto rounded-xl border border-line/60">
                <table className="w-full text-xs sm:text-sm">
                  <caption className="sr-only">Each traveller’s paid, share and net balance</caption>
                  <thead>
                    <tr className="border-b border-line/50 bg-muted/40 text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th scope="col" className="px-2.5 py-2 font-semibold sm:px-3.5">Traveller</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold sm:px-3.5">Paid</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold sm:px-3.5">Share</th>
                      <th scope="col" className="px-2.5 py-2 text-right font-semibold sm:px-3.5">Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/40">
                    {balances.map((b) => {
                      const p = profileOf(b.userId);
                      return (
                        <tr key={b.userId} className={b.userId === me.id ? "bg-primary/5" : undefined}>
                          <th scope="row" className="max-w-[7.5rem] px-2.5 py-2 text-left font-semibold sm:max-w-none sm:px-3.5 sm:py-2.5">
                            <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                              <Avatar name={p.displayName} tone={p.accent} size="xs" />
                              <span className="truncate">{p.displayName.split(" ")[0]}{b.userId === me.id ? " (you)" : ""}</span>
                            </span>
                          </th>
                          <td className="whitespace-nowrap px-2 py-2 text-right font-mono sm:px-3.5 sm:py-2.5">{formatMoney(b.paidMinor, trip.currency, { withDecimals: false })}</td>
                          <td className="whitespace-nowrap px-2 py-2 text-right font-mono sm:px-3.5 sm:py-2.5">{formatMoney(b.shareMinor, trip.currency, { withDecimals: false })}</td>
                          <td className={cn("whitespace-nowrap px-2.5 py-2 text-right font-mono font-bold sm:px-3.5 sm:py-2.5", b.netMinor > 0 ? "text-success" : b.netMinor < 0 ? "text-primary" : "text-muted-foreground")}>
                            {formatSignedMoney(b.netMinor, trip.currency)}
                            <span className="sr-only">{b.netMinor > 0 ? " — is owed" : b.netMinor < 0 ? " — owes" : " — settled"}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {settlements.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="eyebrow text-muted-foreground">Settlement history</p>
                    <p className="text-[11px] text-muted-foreground">Only confirmed payments reduce balances.</p>
                  </div>
                  <ul className="space-y-2.5">
                    {[...settlements].sort((a, b) => b.settledAt.localeCompare(a.settledAt)).map((s) => {
                      const status = s.status ?? "confirmed";
                      const isReceiver = s.toUser === me.id;
                      const isPayer = s.createdBy === me.id;
                      const canCancel = status === "pending" && isPayer;
                      const canOwnerUndo = status !== "pending" && myRole === "owner";
                      return (
                        <li key={s.id} className="space-y-2 rounded-2xl border border-line/70 bg-card px-4 py-3 text-sm">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                            <span className="font-semibold">{nameOf(s.fromUser)}</span>
                            <span className="text-muted-foreground">paid</span>
                            <span className="font-semibold">{nameOf(s.toUser)}</span>
                            <span className="font-mono font-bold">{formatMoney(s.amountMinor, trip.currency)}</span>
                            <Badge variant={status === "confirmed" ? "lime" : status === "rejected" ? "destructive" : "sun"} className="gap-1">
                              {status === "confirmed" ? (
                                <>
                                  <CheckCircle2 className="size-3" aria-hidden /> Paid
                                </>
                              ) : status === "rejected" ? (
                                <>
                                  <XCircle className="size-3" aria-hidden /> Rejected
                                </>
                              ) : (
                                <>
                                  <Clock className="size-3" aria-hidden /> Pending
                                </>
                              )}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {s.method === "cash" ? "Cash" : s.method.toUpperCase()} · {formatInstantTime(s.settledAt, trip.timezone)}
                              {s.upiRef ? ` · Ref: ${s.upiRef}` : ""}
                              {s.note ? ` · “${s.note}”` : ""}
                            </span>

                            {status === "pending" && isReceiver ? (
                              <span className="ml-auto flex flex-wrap items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={respondSettlement.pending}
                                  onClick={() => void respondSettlement.run(s.id, "confirm", null)}
                                >
                                  <Check aria-hidden /> Confirm
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={respondSettlement.pending}
                                  onClick={() => {
                                    setRejectingId(rejectingId === s.id ? null : s.id);
                                    setRejectReason("");
                                  }}
                                >
                                  <X aria-hidden /> Reject
                                </Button>
                              </span>
                            ) : canCancel || canOwnerUndo ? (
                              <span className="ml-auto">
                                {confirmSettlement === s.id ? (
                                  <span className="flex items-center gap-1.5">
                                    <Button type="button" size="sm" variant="destructive" disabled={deleteSettlement.pending} onClick={() => void deleteSettlement.run(s.id)}>
                                      {deleteSettlement.pending ? <Spinner className="size-3.5" /> : <Undo2 aria-hidden />} Remove
                                    </Button>
                                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmSettlement(null)}>
                                      Keep
                                    </Button>
                                  </span>
                                ) : (
                                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmSettlement(s.id)}>
                                    <Undo2 aria-hidden /> {canCancel ? "Cancel" : "Undo"}
                                  </Button>
                                )}
                              </span>
                            ) : null}
                          </div>

                          {status === "rejected" && s.rejectionReason ? (
                            <p className="text-xs text-destructive">Reason: {s.rejectionReason}</p>
                          ) : null}

                          {status === "pending" && isReceiver && rejectingId === s.id ? (
                            <div className="flex flex-wrap items-center gap-2 border-t border-line/50 pt-2">
                              <Input
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                placeholder="Optional reason (e.g. not received yet)"
                                maxLength={160}
                                className="h-9 flex-1 text-xs"
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                disabled={respondSettlement.pending}
                                onClick={() => void respondSettlement.run(s.id, "reject", rejectReason.trim() || null)}
                              >
                                Reject payment
                              </Button>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </div>
          </Card>

          {/* Expenses list */}
          <Card padding="none" className={cn("min-w-0 max-w-full overflow-hidden", moneyTab !== "expenses" && "hidden")}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-dashed border-line/30 px-4 pb-4 pt-5 sm:px-5">
              <div>
                <p className="eyebrow text-muted-foreground">Ledger</p>
                <h2 className="font-sans text-base font-semibold text-foreground">Expenses</h2>
              </div>
              <Button size="sm" onClick={openAdd}>
                <Plus aria-hidden /> Add expense
              </Button>
            </div>
            <div className="min-w-0 px-4 py-4 sm:px-5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative min-w-0 w-full flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input
                    aria-label="Search expenses"
                    placeholder="Search by title or who paid…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="w-full pl-9"
                  />
                </div>
                <Select value={categoryFilter} onValueChange={(v) => setCategoryFilter(v as "all" | ExpenseCategory)}>
                  <SelectTrigger aria-label="Filter by category" className="w-full sm:w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    {ALL_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {EXPENSE_CATEGORY_LABELS[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {expenses.length === 0 ? (
                <EmptyState
                  className="mt-4"
                  tone="dashed"
                  icon={<ReceiptText aria-hidden />}
                  title="No expenses yet"
                  description="Add the first thing someone paid for — the apartment, a taxi, the first round of pastéis. Only the people you tick will share it."
                  action={
                    <Button onClick={openAdd}>
                      <Plus aria-hidden /> Add the first expense
                    </Button>
                  }
                />
              ) : filtered.length === 0 ? (
                <EmptyState
                  className="mt-4"
                  tone="dashed"
                  icon={<Search aria-hidden />}
                  title="No expenses match"
                  description="Try a different search or category filter."
                  action={
                    <Button
                      variant="outline"
                      onClick={() => {
                        setQuery("");
                        setCategoryFilter("all");
                      }}
                    >
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <ul className="mt-4 space-y-3">
                  {filtered.map((e) => {
                    const Icon = EXPENSE_CATEGORY_ICONS[e.category];
                    const parts = expenseParticipants.filter((p) => p.expenseId === e.id);
                    const myPart = parts.find((p) => p.userId === me.id);
                    const payer = profileOf(e.paidBy);
                    const linkedItem = e.itineraryItemId ? items.find((i) => i.id === e.itineraryItemId) : undefined;
                    const editable = canEditExpense(e, me.id, myRole);
                    return (
                      <li key={e.id} className="rounded-2xl border-2 border-line bg-card p-4 shadow-hard-xs">
                        <div className="flex items-start gap-3">
                          <span className="flex size-11 shrink-0 -rotate-1 items-center justify-center rounded-xl border-2 border-line bg-muted text-foreground shadow-hard-xs">
                            <Icon className="size-5" aria-hidden />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                              <div className="min-w-0">
                                <h3 className="text-base font-extrabold leading-tight tracking-tight">{e.title}</h3>
                                <p className="mt-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                  {formatShortDate(e.spentOn)} · Paid by {payer.displayName.split(" ")[0]}
                                  {e.paidBy === me.id ? " (you)" : ""}
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="font-mono text-lg font-bold leading-none">{formatMoney(e.amountMinor, trip.currency)}</p>
                                {myPart ? (
                                  <p className="mt-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    Your share {formatMoney(myPart.shareMinor, trip.currency)}
                                  </p>
                                ) : (
                                  <p className="mt-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Not in this split</p>
                                )}
                              </div>
                            </div>

                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline">{EXPENSE_CATEGORY_LABELS[e.category]}</Badge>
                              <Badge variant="muted">{SPLIT_MODE_LABELS[e.splitMode]}</Badge>
                              {linkedItem ? (
                                <Badge variant="sky">
                                  {formatShortDate(dayById.get(linkedItem.dayId)?.date ?? "")} · {linkedItem.title}
                                  {linkedItem.status === "cancelled" ? " (cancelled)" : ""}
                                </Badge>
                              ) : null}
                            </div>

                            {e.notes ? <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{e.notes}</p> : null}

                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                              <details className="group min-w-0 flex-1">
                                <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-1 py-1 text-xs font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring">
                                  <span className="flex -space-x-1.5">
                                    {parts.slice(0, 5).map((p) => {
                                      const pp = profileOf(p.userId);
                                      return <Avatar key={p.userId} name={pp.displayName} tone={pp.accent} size="xs" className="ring-2 ring-card" />;
                                    })}
                                  </span>
                                  {parts.length} {parts.length === 1 ? "person" : "people"} · see split
                                  <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
                                </summary>
                                <ul className="mt-2 grid gap-1.5 rounded-xl border-2 border-line/15 bg-muted/30 p-2.5 sm:grid-cols-2">
                                  {parts.map((p) => {
                                    const pp = profileOf(p.userId);
                                    return (
                                      <li key={p.userId} className="flex items-center gap-2 text-xs">
                                        <Avatar name={pp.displayName} tone={pp.accent} size="xs" />
                                        <span className="min-w-0 flex-1 truncate font-semibold">{pp.displayName.split(" ")[0]}</span>
                                        {e.splitMode === "shares" && p.weight !== undefined ? (
                                          <span className="font-mono text-[10px] text-muted-foreground">{p.weight}×</span>
                                        ) : null}
                                        <span className="font-mono font-bold">{formatMoney(p.shareMinor, trip.currency)}</span>
                                      </li>
                                    );
                                  })}
                                </ul>
                              </details>
                              {editable ? (
                                <Button type="button" size="sm" variant="ghost" onClick={() => openEdit(e)}>
                                  <Pencil aria-hidden /> Edit
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Card>
        </div>

        {/* Budget & UPI tab */}
        <aside className={cn("grid min-w-0 max-w-full gap-6 lg:grid-cols-2 lg:items-start", moneyTab !== "settings" && "hidden")}>
          <div className="min-w-0 space-y-6">
            <UpiSettingsCard />
          </div>

          <div className="min-w-0 space-y-6">
          {/* Private budget */}
          <Card padding="none" className="overflow-hidden">
            <div className="relative border-b-2 border-line bg-foreground px-5 py-5 text-background">
              <div aria-hidden className="halftone absolute inset-0 opacity-[0.08]" />
              <div className="relative flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow flex items-center gap-1.5 text-lime"><EyeOff className="size-3.5" aria-hidden /> Only you can see this</p>
                  <h2 className="mt-1 font-sans text-base font-semibold text-background">Your private budget</h2>
                </div>
                <span className="flex size-10 shrink-0 rotate-2 items-center justify-center rounded-xl border-2 border-line bg-sun text-sun-foreground shadow-hard-sm">
                  <Lock className="size-5" aria-hidden />
                </span>
              </div>
              <p className="relative mt-2.5 text-xs leading-relaxed text-background/75">
                Your limit is kept apart from the shared ledger. Other members — owners included — can never see it or work it out from anything on this page.
              </p>
            </div>

            <div className="space-y-4 px-5 py-4">
              {myBudget ? (
                <>
                  <div>
                    <div className="flex items-end justify-between gap-3">
                      <p className="font-mono text-2xl font-semibold leading-none tracking-tight">{formatMoney(myShare, trip.currency)}</p>
                      <p className="text-right font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        of {formatMoney(myBudget.limitMinor, trip.currency)} budget
                      </p>
                    </div>
                    <Progress
                      value={Math.min(100, budgetPct)}
                      className="mt-3 h-4"
                      indicatorClassName={overBudget ? "bg-destructive" : nearBudget ? "bg-sun" : "bg-lime"}
                      aria-label="Private budget used"
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold">{budgetPct}% used</span>
                      <span className="text-muted-foreground">
                        {overBudget
                          ? `Over budget by ${formatMoney(myShare - myBudget.limitMinor, trip.currency)}`
                          : `${formatMoney(budgetRemaining, trip.currency)} left`}
                      </span>
                    </div>
                  </div>

                  {overBudget ? (
                    <InlineAlert tone="error" title="You’ve gone over your private budget">
                      Your share is {formatMoney(myShare - myBudget.limitMinor, trip.currency)} above your {formatMoney(myBudget.limitMinor, trip.currency)} limit. Nobody else is told — this alert is only for you.
                    </InlineAlert>
                  ) : nearBudget ? (
                    <InlineAlert tone="warning" title={`You’ve used ${budgetPct}% of your budget`}>
                      That’s past your {budgetAlertPct}% alert line. You have {formatMoney(budgetRemaining, trip.currency)} left of your private limit.
                    </InlineAlert>
                  ) : (
                    <InlineAlert tone="success" title="You’re inside your budget">
                      You’re at {budgetPct}% of your limit. We’ll nudge you privately at {budgetAlertPct}%.
                    </InlineAlert>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-xl border-2 border-line/15 bg-muted/35 px-3 py-2">
                      <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Alert line</p>
                      <p className="mt-0.5 text-sm font-bold">{formatMoney(Math.round((myBudget.limitMinor * budgetAlertPct) / 100), trip.currency)} ({budgetAlertPct}%)</p>
                    </div>
                    <div className="rounded-xl border-2 border-line/15 bg-muted/35 px-3 py-2">
                      <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Your share so far</p>
                      <p className="mt-0.5 text-sm font-bold">{formatMoney(myShare, trip.currency)}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setBudgetOpen(true)}>
                      <Pencil aria-hidden /> Edit budget
                    </Button>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                      <ShieldCheck className="size-3.5 text-success" aria-hidden /> Never shared, never in exports
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Set a personal ceiling for this trip and Quorum will privately track your share of the costs against it, with a nudge before you overshoot.
                  </p>
                  <Button type="button" className="w-full" onClick={() => setBudgetOpen(true)}>
                    <Lock aria-hidden /> Set my private budget
                  </Button>
                  <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
                    <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden /> Only your account can read it.</li>
                    <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden /> Never used in Plan B, votes or fairness.</li>
                    <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden /> Trip totals stay shared so the group can settle up.</li>
                  </ul>
                </>
              )}
            </div>
          </Card>

          {/* Charts tucked behind a calm toggle */}
          {expenses.length > 0 ? (
            <details className="group rounded-2xl border border-line/70 bg-card/60 px-4 py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-foreground hover:text-primary">
                <span>View spending breakdown</span>
                <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="mt-4 space-y-5 border-t border-line/40 pt-4">
                <div>
                  <h2 className="mb-3 font-sans text-sm font-semibold text-foreground">By category</h2>
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={categoryData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--line-soft)" />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)" }} tickLine={false} axisLine={{ stroke: "var(--line-soft)" }} interval={0} />
                        <YAxis width={58} tick={{ fontSize: 10, fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)" }} tickLine={false} axisLine={false} tickFormatter={(v) => formatMoney(Number(v), trip.currency, { withDecimals: false })} />
                        <Tooltip
                          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
                          contentStyle={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: 12, fontSize: 12, fontWeight: 500, color: "var(--card-foreground)" }}
                          formatter={(value) => [formatMoney(Number(value), trip.currency), "Spent"]}
                        />
                        <Bar dataKey="total" radius={[6, 6, 0, 0]}>
                          {categoryData.map((d) => (
                            <Cell key={d.key} fill={d.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="font-sans text-sm font-semibold text-foreground">By day</h2>
                    <div className="flex items-center gap-3 font-mono text-[10px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><span aria-hidden className="inline-block size-2 rounded-sm bg-secondary" /> Group</span>
                      <span className="inline-flex items-center gap-1"><span aria-hidden className="inline-block size-2 rounded-sm bg-primary" /> You</span>
                    </div>
                  </div>
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dayData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }} barGap={3}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--line-soft)" />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)" }} tickLine={false} axisLine={{ stroke: "var(--line-soft)" }} interval={0} />
                        <YAxis width={58} tick={{ fontSize: 10, fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)" }} tickLine={false} axisLine={false} tickFormatter={(v) => formatMoney(Number(v), trip.currency, { withDecimals: false })} />
                        <Tooltip
                          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
                          contentStyle={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: 12, fontSize: 12, fontWeight: 500, color: "var(--card-foreground)" }}
                          formatter={(value, name) => [formatMoney(Number(value), trip.currency), name === "total" ? "Group total" : "Your share"]}
                          labelFormatter={(_, payload) => payload?.[0]?.payload?.full ?? ""}
                        />
                        <Bar dataKey="total" fill="var(--secondary)" radius={[5, 5, 0, 0]} />
                        <Bar dataKey="mine" fill="var(--primary)" radius={[5, 5, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </details>
          ) : null}

          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <ReceiptText className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              All amounts are in {trip.currency}. Today is {formatShortDate(todayInTimezone(trip.timezone))} in {trip.destinationName.split(",")[0]}.
            </span>
          </p>
          </div>
        </aside>
      </div>

      <ExpenseDialog open={expenseOpen} onOpenChange={setExpenseOpen} expense={editing} />
      <BudgetDialog open={budgetOpen} onOpenChange={setBudgetOpen} />
      <SettlementDialog open={settlementOpen} onOpenChange={setSettlementOpen} preset={settlementPreset} />
    </div>
  );
}

function sortedDayDates(days: Array<{ date: string }>): string[] {
  return [...new Set(days.map((d) => d.date))].sort();
}
