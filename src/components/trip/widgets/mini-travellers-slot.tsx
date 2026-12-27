"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Eye, Sparkles } from "lucide-react";
import { useTrip } from "@/components/trip/trip-context";
import { Skeleton } from "@/components/ui/skeleton";
import { isWidgetHidden } from "@/lib/domain/widgets";
import { useAction, useBackend } from "@/lib/hooks/provider";

// Lazy-load the animated widget so it never blocks the Today page's first paint.
const MiniTravellers = dynamic(
  () => import("@/components/trip/widgets/mini-travellers").then((m) => m.MiniTravellers),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[150px] w-full rounded-3xl" />,
  },
);

/** Today-page slot: renders Mini Travellers unless this traveller chose to hide it. */
export function MiniTravellersSlot() {
  const backend = useBackend();
  const { bundle, tripId } = useTrip();
  const hidden = isWidgetHidden(bundle.widgetPrefs, "mini_travellers");

  const show = useAction(() => backend.setWidgetHidden(tripId, "mini_travellers", false), {
    success: "Mini Travellers are back on the road!",
    invalidate: true,
  });

  if (!hidden) return <MiniTravellers />;

  return (
    <div className="flex justify-end">
      <button
        type="button"
        disabled={show.pending}
        onClick={() => void show.run()}
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
      >
        {show.pending ? <Sparkles className="size-3.5 animate-pulse" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
        Show Mini Travellers
      </button>
    </div>
  );
}
