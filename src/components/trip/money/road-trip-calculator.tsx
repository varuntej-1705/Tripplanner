"use client";

import * as React from "react";
import { Car, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { allocateEqual, formatMoney, parseAmountToMinor } from "@/lib/domain/money";
import { todayInTimezone } from "@/lib/domain/time";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

interface TollEntry {
  id: string;
  label: string;
  amount: string;
}

/**
 * Road trip cost calculator (India-first: km, km/L, ₹/L, manual tolls).
 * Computes fuel + manual tolls and lets the user log it directly as a split expense.
 */
export function RoadTripCalculatorCard() {
  const backend = useBackend();
  const { bundle, tripId, me, roster } = useTrip();
  const { trip } = bundle;

  const [open, setOpen] = React.useState(false);
  const [distanceKm, setDistanceKm] = React.useState("250");
  const [roundTrip, setRoundTrip] = React.useState(true);
  const [mileageKmpl, setMileageKmpl] = React.useState("16");
  const [fuelPrice, setFuelPrice] = React.useState("102");
  const [tolls, setTolls] = React.useState<TollEntry[]>([]);
  const [tollLabel, setTollLabel] = React.useState("");
  const [tollAmt, setTollAmt] = React.useState("");

  const distNum = Math.max(0, Number(distanceKm) || 0);
  const effectiveKm = roundTrip ? distNum * 2 : distNum;
  const mileageNum = Math.max(0.1, Number(mileageKmpl) || 0);
  const fuelNum = Math.max(0, Number(fuelPrice) || 0);

  const litresNeeded = effectiveKm > 0 && mileageNum > 0 ? effectiveKm / mileageNum : 0;
  const fuelMinor = Math.round(litresNeeded * fuelNum * 100);
  const tollsMinor = tolls.reduce((acc, t) => acc + (parseAmountToMinor(t.amount, trip.currency) ?? 0), 0);
  const totalMinor = fuelMinor + tollsMinor;
  const perPersonMinor = roster.length > 0 ? Math.round(totalMinor / roster.length) : totalMinor;

  const addExpense = useAction(
    async () => {
      if (totalMinor <= 0) throw new Error("Enter distance, mileage, and fuel price first.");
      const memberIds = roster.map((r) => r.profile.id);
      const today = todayInTimezone(trip.timezone);
      const sharesMap = allocateEqual(totalMinor, memberIds, `${tripId}:road:${today}:${totalMinor}`);
      await backend.saveExpense({
        tripId,
        title: `Road trip fuel & tolls (${Math.round(effectiveKm)} km)`,
        amountMinor: totalMinor,
        paidBy: me.id,
        category: "transport",
        itineraryItemId: null,
        splitMode: "equal",
        spentOn: today,
        notes: `${litresNeeded.toFixed(1)} L @ ₹${fuelNum.toFixed(2)}/L · Tolls: ${formatMoney(tollsMinor, trip.currency)}`,
        shares: memberIds.map((userId) => ({ userId, shareMinor: sharesMap[userId] ?? 0 })),
      });
    },
    {
      invalidate: true,
      success: "Road trip cost added to Expenses",
      onSuccess: () => setOpen(false),
    },
  );

  const addToll = () => {
    const cleanAmt = parseAmountToMinor(tollAmt, trip.currency);
    if (cleanAmt === null || cleanAmt <= 0) {
      toast.error("Enter a valid toll amount in ₹.");
      return;
    }
    setTolls((prev) => [
      ...prev,
      { id: `${Date.now()}-${prev.length}`, label: tollLabel.trim() || `Toll #${prev.length + 1}`, amount: tollAmt.trim() },
    ]);
    setTollLabel("");
    setTollAmt("");
  };

  return (
    <Card padding="none" className="min-w-0 max-w-full overflow-hidden border border-line/70">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/30"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Car className="size-4" aria-hidden />
          </span>
          <div>
            <p className="font-sans text-sm font-semibold text-foreground">Road trip cost calculator</p>
            <p className="font-mono text-[11px] text-muted-foreground">
              Fuel + manual tolls · ₹/person
            </p>
          </div>
        </div>
        <span className="font-mono text-xs font-semibold text-primary">
          {open ? "Hide" : formatMoney(perPersonMinor, trip.currency, { withDecimals: false }) + " pp"}
        </span>
      </button>

      {open ? (
        <div className="space-y-4 border-t border-line/50 p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="rt-dist">Distance (km)</Label>
              <Input id="rt-dist" type="number" inputMode="decimal" min={0} value={distanceKm} onChange={(e) => setDistanceKm(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rt-mileage">Mileage (km/L)</Label>
              <Input id="rt-mileage" type="number" inputMode="decimal" min={1} step={0.5} value={mileageKmpl} onChange={(e) => setMileageKmpl(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rt-fuel">Fuel (₹/L)</Label>
              <Input id="rt-fuel" type="number" inputMode="decimal" min={0} step={0.5} value={fuelPrice} onChange={(e) => setFuelPrice(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Direction</Label>
              <div className="grid h-11 grid-cols-2 rounded-xl border border-line/70 bg-muted/50 p-0.5">
                <button
                  type="button"
                  onClick={() => setRoundTrip(false)}
                  className={cn("rounded-lg text-[11px] font-medium", !roundTrip ? "bg-card text-foreground shadow-sm" : "text-muted-foreground")}
                >
                  One way
                </button>
                <button
                  type="button"
                  onClick={() => setRoundTrip(true)}
                  className={cn("rounded-lg text-[11px] font-medium", roundTrip ? "bg-card text-foreground shadow-sm" : "text-muted-foreground")}
                >
                  Return
                </button>
              </div>
            </div>
          </div>

          {/* Manual tolls */}
          <div className="space-y-2 rounded-xl border border-line/50 bg-muted/20 p-3">
            <p className="font-mono text-[11px] font-medium text-muted-foreground">Tolls (entered manually — never guessed)</p>
            <div className="flex flex-wrap gap-2">
              <Input
                value={tollLabel}
                onChange={(e) => setTollLabel(e.target.value)}
                placeholder="Toll plaza name"
                className="h-9 flex-1 text-sm"
              />
              <Input
                value={tollAmt}
                onChange={(e) => setTollAmt(e.target.value)}
                inputMode="decimal"
                placeholder="₹ amount"
                className="h-9 w-28 font-mono text-sm"
              />
              <Button type="button" size="sm" variant="outline" className="h-9" onClick={addToll}>
                <Plus className="size-3.5" aria-hidden /> Add
              </Button>
            </div>
            {tolls.length > 0 ? (
              <ul className="space-y-1.5 pt-1">
                {tolls.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 rounded-lg bg-card px-2.5 py-1.5 text-xs">
                    <span className="truncate font-medium">{t.label}</span>
                    <span className="flex items-center gap-2">
                      <span className="font-mono font-semibold">
                        {formatMoney(parseAmountToMinor(t.amount, trip.currency) ?? 0, trip.currency)}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${t.label}`}
                        onClick={() => setTolls((prev) => prev.filter((x) => x.id !== t.id))}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {/* Live estimate summary */}
          <dl className="grid grid-cols-2 gap-2.5 rounded-xl bg-muted/35 p-3 sm:grid-cols-4">
            <div>
              <dt className="font-mono text-[10px] text-muted-foreground">Distance</dt>
              <dd className="font-mono text-sm font-semibold">{Math.round(effectiveKm)} km</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] text-muted-foreground">Fuel ({litresNeeded.toFixed(1)} L)</dt>
              <dd className="font-mono text-sm font-semibold">{formatMoney(fuelMinor, trip.currency)}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] text-muted-foreground">Tolls</dt>
              <dd className="font-mono text-sm font-semibold">{formatMoney(tollsMinor, trip.currency)}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] text-muted-foreground">Per person ({roster.length})</dt>
              <dd className="font-mono text-sm font-bold text-primary">{formatMoney(perPersonMinor, trip.currency)}</dd>
            </div>
          </dl>

          <Button type="button" size="sm" disabled={totalMinor <= 0 || addExpense.pending} onClick={() => void addExpense.run()} className="w-full sm:w-auto">
            <Plus className="size-4" aria-hidden />
            {addExpense.pending ? "Adding…" : `Add ${formatMoney(totalMinor, trip.currency)} to Expenses`}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
