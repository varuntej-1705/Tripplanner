"use client";

import * as React from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { Toaster, toast } from "sonner";
import { getBackend } from "@/lib/data";
import type { Backend } from "@/lib/data/backend";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type {
  FriendsDirectory,
  InvitePreview,
  JoinRequest,
  PayeeUpiInfo,
  Profile,
  TripBundle,
  TripJoinCodeInfo,
  TripSummary,
  UserUpiInfo,
} from "@/lib/data/types";

/**
 * Client-side data layer. Components use these hooks only — never a backend
 * implementation, localStorage or fetch directly.
 */

export function useBackend(): Backend {
  return getBackend();
}

export function useMe() {
  const backend = useBackend();
  return useQuery<Profile | null>({
    queryKey: ["me"],
    queryFn: () => backend.getCurrentUser(),
    staleTime: 10_000,
  });
}

/** Sample mode only: the demo identities available for the "Preview as" switcher. */
export function useProfiles() {
  const backend = useBackend();
  return useQuery<Profile[]>({
    queryKey: ["profiles"],
    queryFn: () => backend.listProfiles(),
    enabled: backend.kind === "sample",
    staleTime: Infinity,
  });
}

export function useTrips() {
  const backend = useBackend();
  return useQuery<TripSummary[]>({
    queryKey: ["trips"],
    queryFn: () => backend.listTrips(),
  });
}

export function useTripBundle(tripId: string | undefined) {
  const backend = useBackend();
  return useQuery<TripBundle>({
    queryKey: ["trip", tripId],
    queryFn: () => backend.getTripBundle(tripId as string),
    enabled: !!tripId,
    retry: (count, error) => {
      // Don't retry clear permission / not-found errors.
      const msg = error instanceof Error ? error.message : "";
      if (/not a member|no longer exists|sign in/i.test(msg)) return false;
      return count < 2;
    },
  });
}

export function useInvitePreview(token: string | undefined) {
  const backend = useBackend();
  return useQuery<InvitePreview | null>({
    queryKey: ["invite", token],
    queryFn: () => backend.getInvitePreview(token as string),
    enabled: !!token,
    retry: false,
  });
}

export function useMyProfile(enabled = true) {
  const backend = useBackend();
  return useQuery<Profile | null>({
    queryKey: ["myProfile"],
    queryFn: () => backend.getMyProfile(),
    enabled,
  });
}

export function useTripJoinCode(tripId: string | undefined, enabled = true) {
  const backend = useBackend();
  return useQuery<TripJoinCodeInfo>({
    queryKey: ["joinCode", tripId],
    queryFn: () => backend.getTripJoinCode(tripId as string),
    enabled: !!tripId && enabled,
    retry: false,
  });
}

export function useJoinRequests(tripId: string | undefined, enabled = true) {
  const backend = useBackend();
  return useQuery<JoinRequest[]>({
    queryKey: ["joinRequests", tripId],
    queryFn: () => backend.listJoinRequests(tripId as string),
    enabled: !!tripId && enabled,
    retry: false,
  });
}

export function useFriendsDirectory(enabled = true) {
  const backend = useBackend();
  return useQuery<FriendsDirectory>({
    queryKey: ["friends"],
    queryFn: () => backend.getFriendsDirectory(),
    enabled,
    retry: false,
  });
}

export function useMyUpiId(enabled = true) {
  const backend = useBackend();
  return useQuery<UserUpiInfo | null>({
    queryKey: ["myUpi"],
    queryFn: () => backend.getMyUpiId(),
    enabled,
    retry: false,
  });
}

export function usePayeeUpi(tripId: string | undefined, payeeId: string | undefined, enabled = true) {
  const backend = useBackend();
  return useQuery<PayeeUpiInfo | null>({
    queryKey: ["payeeUpi", tripId, payeeId],
    queryFn: () => backend.getPayeeUpiForTrip(tripId as string, payeeId as string),
    enabled: !!tripId && !!payeeId && enabled,
    retry: false,
  });
}

export interface ActionOptions<A extends unknown[], R> {
  /** Toast shown on success. */
  success?: string | ((result: R, ...args: A) => string | undefined);
  onSuccess?: (result: R, ...args: A) => void;
  /** Set to false to skip refetching queries (rarely needed). */
  invalidate?: boolean;
  queryKeys?: QueryKey[];
}

/**
 * Wraps a backend mutation with pending/error state, an error toast and query
 * invalidation. Resolves to `undefined` when the action failed (the error is
 * already surfaced to the user and in `error`).
 */
export function useAction<A extends unknown[], R>(
  action: (...args: A) => Promise<R>,
  options: ActionOptions<A, R> = {},
) {
  const queryClient = useQueryClient();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const ref = React.useRef({ action, options });
  // Keep the latest callback/options available to `run` without reading a ref during render.
  React.useEffect(() => {
    ref.current = { action, options };
  });

  const run = React.useCallback(
    async (...args: A): Promise<R | undefined> => {
      setPending(true);
      setError(null);
      try {
        const result = await ref.current.action(...args);
        const opts = ref.current.options;
        const message = typeof opts.success === "function" ? opts.success(result, ...args) : opts.success;
        if (message) toast.success(message);
        if (opts.invalidate !== false) {
          if (opts.queryKeys?.length) {
            for (const key of opts.queryKeys) await queryClient.invalidateQueries({ queryKey: key });
          } else {
            await queryClient.invalidateQueries();
          }
        }
        opts.onSuccess?.(result, ...args);
        return result;
      } catch (e) {
        const message = e instanceof Error && e.message ? e.message : "Something went wrong. Please try again.";
        setError(message);
        toast.error(message);
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [queryClient],
  );

  const reset = React.useCallback(() => setError(null), []);
  return { run, pending, error, reset };
}

export function useOnline(): boolean {
  const [online, setOnline] = React.useState(true);
  React.useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

const TOAST_CLASSNAMES = {
  toast:
    "!rounded-2xl !border !border-line/70 !bg-card/95 !backdrop-blur-md !text-card-foreground !shadow-[0_12px_32px_-12px_rgba(0,0,0,0.32)] !font-sans !text-[13px] !font-medium !px-4 !py-2.5 !gap-2.5",
  description: "!text-xs !text-muted-foreground",
  actionButton: "!rounded-full !bg-primary !px-3 !text-xs !font-semibold !text-primary-foreground",
  cancelButton: "!rounded-full !bg-muted !px-3 !text-xs !font-medium !text-foreground",
  error: "!border-destructive/40 !text-destructive",
  success: "!border-primary/35",
  warning: "!border-amber-500/40",
  info: "!border-line/80",
};

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5_000,
        refetchOnWindowFocus: true,
        retry: 1,
      },
    },
  });
}

/** Keeps the cache in sync with other tabs (sample mode) or Supabase Auth state changes. */
function BackendSubscription() {
  const backend = useBackend();
  const queryClient = useQueryClient();
  React.useEffect(() => {
    const cleanups: Array<() => void> = [];
    if (backend.subscribe) {
      cleanups.push(backend.subscribe(() => {
        void queryClient.invalidateQueries();
      }));
    }
    if (backend.kind === "supabase" && isSupabaseConfigured() && typeof window !== "undefined") {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data } = supabase.auth.onAuthStateChange(() => {
          void queryClient.invalidateQueries();
        });
        cleanups.push(() => data.subscription.unsubscribe());
      } catch {
        /* ignore if browser client cannot initialize */
      }
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [backend, queryClient]);
  return null;
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(makeQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <BackendSubscription />
      {children}
      <Toaster
        position="bottom-center"
        duration={2400}
        offset={20}
        mobileOffset={80}
        visibleToasts={2}
        toastOptions={{ classNames: TOAST_CLASSNAMES }}
        style={{ zIndex: 200 }}
      />
    </QueryClientProvider>
  );
}
