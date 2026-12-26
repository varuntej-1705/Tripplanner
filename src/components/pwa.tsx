"use client";

import * as React from "react";
import { WifiOff, X } from "lucide-react";
import { useOnline } from "@/lib/hooks/provider";

/** Registers the hand-written service worker in production builds. */
export function ServiceWorkerRegistrar() {
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        /* Offline support is a progressive enhancement; ignore registration failures. */
      });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}

/** Slim bar that tells the user when they're offline. Disappears again on reconnect. */
export function OfflineBanner() {
  const online = useOnline();
  const [dismissed, setDismissed] = React.useState(false);
  React.useEffect(() => {
    // Bring the notice back the next time the connection drops.
    const onOffline = () => setDismissed(false);
    window.addEventListener("offline", onOffline);
    return () => window.removeEventListener("offline", onOffline);
  }, []);
  if (online || dismissed) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print sticky top-0 z-[80] flex items-center justify-center gap-2 border-b-2 border-line bg-sun px-4 py-2 text-center font-mono text-xs font-semibold uppercase tracking-wider text-sun-foreground"
    >
      <WifiOff className="size-4 shrink-0" aria-hidden />
      <span>You&apos;re offline. Today&apos;s plan still works — changes will wait for a connection.</span>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss offline notice"
        className="ml-1 rounded-md border border-line/40 p-0.5 hover:bg-sun-foreground/10"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}
