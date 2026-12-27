"use client";

import * as React from "react";
import { Download, MoreVertical, PlusSquare, Share, WifiOff, X } from "lucide-react";
import { LogoMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useOnline } from "@/lib/hooks/provider";

const INSTALL_DISMISSED_KEY = "quorum-install-dismissed-at";
const DISMISS_COOLDOWN_MS = 3 * 24 * 60 * 60_000; // 3 days

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return true;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/i.test(navigator.userAgent);
}

function isMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
}

function wasRecentlyDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(INSTALL_DISMISSED_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

/** Mobile-friendly popup inviting visitors to install Quorum to their home screen. */
export function InstallAppPrompt() {
  const [open, setOpen] = React.useState(false);
  const [deferredPrompt, setDeferredPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = React.useState(false);
  const [installing, setInstalling] = React.useState(false);
  const [showManualSteps, setShowManualSteps] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (isStandaloneMode() || wasRecentlyDismissed()) return;

    const iosDevice = isIosDevice();
    const mobile = isMobileDevice();
    let timer: number | null = null;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      if (
        !wasRecentlyDismissed() &&
        !isStandaloneMode() &&
        document.body.dataset.profileOnboarding !== "open"
      ) {
        setOpen(true);
      }
    };

    const onAppInstalled = () => {
      setOpen(false);
      setDeferredPrompt(null);
      try {
        window.localStorage.removeItem(INSTALL_DISMISSED_KEY);
      } catch {
        /* ignore */
      }
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    if (mobile) {
      timer = window.setTimeout(() => {
        if (
          !isStandaloneMode() &&
          !wasRecentlyDismissed() &&
          document.body.dataset.profileOnboarding !== "open"
        ) {
          setIos(iosDevice);
          setOpen(true);
        }
      }, 1200);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const dismiss = () => {
    setOpen(false);
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) {
      setShowManualSteps(true);
      return;
    }
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setOpen(false);
        setDeferredPrompt(null);
      } else {
        dismiss();
      }
    } finally {
      setInstalling(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) dismiss(); }}>
      <DialogContent className="gap-5 rounded-t-3xl border border-line/80 bg-card px-6 pb-7 pt-6 sm:max-w-sm sm:rounded-3xl sm:p-7">
        <DialogHeader className="items-center pr-0 pt-3 text-center">
          <div className="relative mb-1 flex size-16 items-center justify-center rounded-2xl border border-line/60 bg-muted">
            <LogoMark className="size-9" />
            <span
              aria-hidden
              className="absolute -bottom-1.5 -right-1.5 flex size-7 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-sm"
            >
              <Download className="size-3.5" />
            </span>
          </div>
          <DialogTitle className="font-brand text-2xl font-bold leading-tight tracking-[-0.03em]">
            Install Quorum<span className="text-primary">.</span>
          </DialogTitle>
          <DialogDescription className="max-w-xs text-center text-sm leading-relaxed text-muted-foreground">
            Add Quorum to your home screen for quick launch, full-screen view, and offline trip access.
          </DialogDescription>
        </DialogHeader>

        {ios ? (
          <div className="space-y-4">
            <ol className="space-y-2.5 rounded-2xl border border-line/50 bg-muted/40 p-4 text-left text-sm text-foreground">
              <li className="flex items-center gap-3">
                <Share className="size-4 shrink-0 text-primary" aria-hidden />
                <span>Tap <strong>Share</strong> in Safari’s toolbar.</span>
              </li>
              <li className="flex items-center gap-3">
                <PlusSquare className="size-4 shrink-0 text-amber-600 dark:text-sun" aria-hidden />
                <span>Choose <strong>Add to Home Screen</strong>.</span>
              </li>
            </ol>
            <Button type="button" className="w-full" onClick={dismiss}>
              <Download className="size-4" aria-hidden /> Got it
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled={installing}
              onClick={() => void handleInstall()}
            >
              <Download className="size-4" aria-hidden />
              {installing ? "Opening installer…" : "Install app"}
            </Button>

            {showManualSteps && !deferredPrompt ? (
              <div className="flex items-start gap-2.5 rounded-2xl border border-line/50 bg-muted/40 p-3.5 text-left text-xs leading-relaxed text-foreground">
                <MoreVertical className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <span>
                  Open your browser menu (<strong>⋮</strong>) and tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </span>
              </div>
            ) : null}

            <Button type="button" variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={dismiss}>
              Not now
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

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
