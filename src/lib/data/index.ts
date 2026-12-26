import { isSupabaseBackend } from "@/lib/supabase/env";
import type { Backend } from "./backend";
import { sampleBackend } from "./sample/backend";
import { remoteBackend } from "./remote/backend";

/**
 * Chooses the data backend via `isSupabaseBackend()`.
 * Explicit `NEXT_PUBLIC_DATA_BACKEND=sample` or `supabase` always wins;
 * when unset, falls back to `supabase` if Supabase env vars are configured.
 *
 * UI code must never import this module directly — use the hooks in `@/lib/hooks`.
 */
export type DataBackendKind = "sample" | "supabase";

export function backendKind(): DataBackendKind {
  return isSupabaseBackend() ? "supabase" : "sample";
}

export function getBackend(): Backend {
  if (backendKind() === "sample") return sampleBackend;
  return remoteBackend;
}

/** Used by the remote backend module to register itself without a circular import. */
export function registerRemoteBackend(backend: Backend): void {
  // remoteBackend is a default export from ./remote/backend; this hook keeps the
  // module graph consistent and lets the remote impl override if needed.
}
