import { LogoMark } from "@/components/brand";
import { Skeleton } from "@/components/ui/skeleton";

/** Route-level loading state: a branded shell that hints at the page shape. */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading" className="min-h-dvh">
      <div className="no-print sticky top-0 z-40 border-b-2 border-line bg-background/92">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <span className="inline-flex items-center gap-2.5">
            <LogoMark className="size-9 animate-pulse" />
            <span className="sr-only">Quorum is loading</span>
          </span>
          <Skeleton className="h-10 w-10 rounded-xl" />
        </div>
      </div>
      <main id="main" className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6">
        <div className="space-y-3">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-12 w-72 max-w-full rounded-xl" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-3 rounded-2xl border-2 border-line/20 bg-card p-5">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-9 w-4/5 rounded-lg" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-2/3" />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
