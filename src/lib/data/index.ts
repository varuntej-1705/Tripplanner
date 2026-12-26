import type { Backend } from "./backend";
import { sampleBackend } from "./sample/backend";
import { remoteBackend } from "./remote/backend";

/**
 * Chooses the data backend. `NEXT_PUBLIC_DATA_BACKEND=sample` (default) runs entirely
 * in the browser with clearly labelled demo data. `supabase` talks to Server Actions.
 *
 * UI code must never import this module directly — use the hooks in `@/lib/hooks`.
 */
export type DataBackendKind = "sample" | "supabase";

export function backendKind(): DataBackendKind {
  return process.env.NEXT_PUBLIC_DATA_BACKEND === "supabase" ? "supabase" : "sample";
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
