"use client";

import * as React from "react";
import { GitBranch, MapPin, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { useTrip } from "@/components/trip/trip-context";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { formatMoney } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

interface Branch {
  id: string;
  label: string;
  plan: string;
  costEstimateInr: number;
  memberIds: string[];
}

interface SplitPlan {
  id: string;
  dayId: string;
  meetingPoint: string;
  regroupTime: string;
  branches: Branch[];
}

function keyFor(tripId: string, dayId: string): string {
  return `quorum-split-regroup-v1:${tripId}:${dayId}`;
}

export function SplitRegroupCard({ dayId }: { dayId: string }) {
  const { bundle, tripId, roster, profileOf } = useTrip();
  const { trip } = bundle;

  const [plans, setPlans] = React.useState<SplitPlan[]>([]);
  const [creating, setCreating] = React.useState(false);
  const [meetingPoint, setMeetingPoint] = React.useState("");
  const [regroupTime, setRegroupTime] = React.useState("18:00");
  const [branches, setBranches] = React.useState<Branch[]>(() => [
    { id: "a", label: "Group A", plan: "", costEstimateInr: 0, memberIds: [] },
    { id: "b", label: "Group B", plan: "", costEstimateInr: 0, memberIds: [] },
  ]);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(keyFor(tripId, dayId));
        setPlans(raw ? (JSON.parse(raw) as SplitPlan[]) : []);
      } catch {
        setPlans([]);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [tripId, dayId]);

  const persist = (next: SplitPlan[]) => {
    setPlans(next);
    try {
      window.localStorage.setItem(keyFor(tripId, dayId), JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const toggleMember = (branchIdx: number, userId: string) => {
    setBranches((prev) =>
      prev.map((b, i) => {
        if (i !== branchIdx) return { ...b, memberIds: b.memberIds.filter((id) => id !== userId) };
        const has = b.memberIds.includes(userId);
        return { ...b, memberIds: has ? b.memberIds.filter((id) => id !== userId) : [...b.memberIds, userId] };
      }),
    );
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingPoint.trim()) {
      toast.error("Enter a meeting point to regroup.");
      return;
    }
    const plan: SplitPlan = {
      id: `split-${Date.now()}`,
      dayId,
      meetingPoint: meetingPoint.trim().slice(0, 80),
      regroupTime: regroupTime || "18:00",
      branches: branches.map((b) => ({
        ...b,
        label: b.label.trim() || "Branch",
        plan: b.plan.trim(),
      })),
    };
    persist([plan, ...plans]);
    setMeetingPoint("");
    setCreating(false);
    toast.success("Split & Regroup saved!");
  };

  return (
    <Card padding="none" className="overflow-hidden border border-line/60">
      <div className="flex items-center justify-between gap-2 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
            <GitBranch className="size-4" aria-hidden />
          </span>
          <div>
            <p className="font-sans text-sm font-semibold text-foreground">Split &amp; Regroup</p>
            <p className="text-xs text-muted-foreground">Branch out, keep costs separate, meet back</p>
          </div>
        </div>
        <Button type="button" size="sm" variant={creating ? "ghost" : "outline"} onClick={() => setCreating((v) => !v)}>
          {creating ? "Cancel" : "Split"}
        </Button>
      </div>

      {creating ? (
        <form onSubmit={handleSave} className="space-y-4 border-t border-line/50 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="sr-meet">Regroup point</Label>
              <Input
                id="sr-meet"
                value={meetingPoint}
                onChange={(e) => setMeetingPoint(e.target.value)}
                placeholder="e.g. City Palace Gate"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sr-time">Regroup time</Label>
              <Input id="sr-time" type="time" value={regroupTime} onChange={(e) => setRegroupTime(e.target.value)} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {branches.map((b, idx) => (
              <div key={b.id} className="space-y-2.5 rounded-2xl border border-line/60 bg-muted/20 p-3">
                <Input
                  value={b.label}
                  onChange={(e) => setBranches((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                  placeholder={`Group ${idx + 1}`}
                  className="h-9 text-sm font-semibold"
                />
                <Input
                  value={b.plan}
                  onChange={(e) => setBranches((prev) => prev.map((x, i) => (i === idx ? { ...x, plan: e.target.value } : x)))}
                  placeholder="Activity (e.g. Shopping, café)"
                  className="h-9 text-xs"
                />
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={b.costEstimateInr || ""}
                  onChange={(e) =>
                    setBranches((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, costEstimateInr: Math.max(0, Number(e.target.value) || 0) } : x)),
                    )
                  }
                  placeholder="Est. branch cost (₹, optional)"
                  className="h-9 font-mono text-xs"
                />
                <div className="flex flex-wrap gap-1.5">
                  {roster.map(({ profile }) => {
                    const active = b.memberIds.includes(profile.id);
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => toggleMember(idx, profile.id)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border py-0.5 pl-0.5 pr-2 text-[11px]",
                          active ? "border-primary bg-primary/15 text-foreground" : "border-line/60 bg-card text-muted-foreground",
                        )}
                      >
                        <Avatar name={profile.displayName} tone={profile.accent} size="xs" />
                        <span>{profile.displayName.split(" ")[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <Button type="submit" size="sm" className="w-full sm:w-auto">
            <Plus className="size-3.5" aria-hidden /> Save split plan
          </Button>
        </form>
      ) : null}

      {plans.length > 0 ? (
        <div className="space-y-2.5 border-t border-line/50 p-4">
          {plans.map((p) => (
            <div key={p.id} className="space-y-2 rounded-2xl border border-line/60 bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <MapPin className="size-3.5 text-primary" aria-hidden />
                  Meet at {p.meetingPoint} · <span className="font-mono">{p.regroupTime}</span>
                </p>
                <button
                  type="button"
                  aria-label="Remove split plan"
                  onClick={() => persist(plans.filter((x) => x.id !== p.id))}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {p.branches.map((b) => (
                  <div key={b.id} className="rounded-xl bg-card px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{b.label}</span>
                      {b.costEstimateInr > 0 ? (
                        <span className="font-mono text-[11px] text-primary">
                          ~{formatMoney(b.costEstimateInr * 100, trip.currency, { withDecimals: false })}
                        </span>
                      ) : null}
                    </div>
                    {b.plan ? <p className="mt-0.5 text-muted-foreground">{b.plan}</p> : null}
                    {b.memberIds.length > 0 ? (
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Users className="size-3" aria-hidden />
                        {b.memberIds.map((id) => profileOf(id).displayName.split(" ")[0]).join(", ")}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}
