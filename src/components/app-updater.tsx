"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import { formatDateDMY } from "@/lib/domain/time";
import {
  APP_VERSION,
  hasUnsavedInput,
  isNewerVersion,
  majorReleaseToShow,
  type AppRelease,
  type VersionCheckResponse,
} from "@/lib/version";

const LAST_SEEN_MAJOR_KEY = "quorum-last-seen-major-version";
const DISMISSED_UPDATE_KEY = "quorum-dismissed-update-version";
const CHECK_INTERVAL_MS = 10 * 60 * 1000;

export const CHECK_UPDATE_EVENT = "quorum-check-update";
export const APPLY_UPDATE_EVENT = "quorum-apply-update";
export const UPDATE_STATUS_EVENT = "quorum-update-status";

export interface UpdateStatusDetail {
  checking: boolean;
  updateAvailable: boolean;
  latestVersion: string;
  isRequired: boolean;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore quota/privacy mode errors */
  }
}

function emitStatus(detail: UpdateStatusDetail) {
  window.dispatchEvent(new CustomEvent<UpdateStatusDetail>(UPDATE_STATUS_EVENT, { detail }));
}

/**
 * Registers the service worker, checks `/api/version` for newer deployments,
 * shows the safe "A new version is available" update prompt (with unsaved-input
 * protection and required-update lock), and displays major release notes once.
 */
export function AppUpdater() {
  const [registration, setRegistration] = React.useState<ServiceWorkerRegistration | null>(null);
  const [waitingWorker, setWaitingWorker] = React.useState<ServiceWorker | null>(null);
  const [remoteVersion, setRemoteVersion] = React.useState<string | null>(null);
  const [remoteRelease, setRemoteRelease] = React.useState<AppRelease | null>(null);
  const [dismissedVersion, setDismissedVersion] = React.useState<string | null>(null);
  const [updating, setUpdating] = React.useState(false);
  const [unsavedConfirm, setUnsavedConfirm] = React.useState(false);
  const [majorToShow, setMajorToShow] = React.useState<AppRelease | null>(null);
  const reloadingRef = React.useRef(false);

  const checkVersion = React.useCallback(
    async (reg?: ServiceWorkerRegistration | null) => {
      emitStatus({
        checking: true,
        updateAvailable: Boolean(waitingWorker),
        latestVersion: remoteVersion ?? APP_VERSION,
        isRequired: Boolean(remoteRelease?.isRequired),
      });

      const targetReg = reg ?? registration;
      if (targetReg) {
        void targetReg.update().catch(() => undefined);
        if (targetReg.waiting) {
          setWaitingWorker(targetReg.waiting);
        }
      }

      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as VersionCheckResponse;
        const newerByDeploy = isNewerVersion(data.version, APP_VERSION);
        const newerByRelease = isNewerVersion(data.latest?.version ?? "", APP_VERSION);
        const nextVersion = newerByDeploy
          ? data.version
          : newerByRelease
            ? data.latest.version
            : data.version;

        setRemoteVersion(nextVersion);
        const matchingRelease =
          data.releases.find((r) => r.version === nextVersion) ?? data.latest ?? null;
        setRemoteRelease(matchingRelease);

        const available = newerByDeploy || newerByRelease || Boolean(targetReg?.waiting);
        emitStatus({
          checking: false,
          updateAvailable: available,
          latestVersion: nextVersion,
          isRequired: Boolean(matchingRelease?.isRequired && available),
        });

        // Show major update notes ONCE after arriving on a new major version.
        if (typeof window !== "undefined") {
          const seen = readStorage(LAST_SEEN_MAJOR_KEY);
          if (!seen) {
            // Seed silently on first visit so brand-new installs don't get hit with a popup.
            writeStorage(LAST_SEEN_MAJOR_KEY, APP_VERSION);
          } else {
            const candidate = majorReleaseToShow(data.releases, APP_VERSION, seen);
            if (candidate && document.body.dataset.profileOnboarding !== "open") {
              setMajorToShow(candidate);
            }
          }
        }
      } catch {
        emitStatus({
          checking: false,
          updateAvailable: Boolean(targetReg?.waiting),
          latestVersion: remoteVersion ?? APP_VERSION,
          isRequired: Boolean(remoteRelease?.isRequired),
        });
      }
    },
    [registration, remoteRelease, remoteVersion, waitingWorker],
  );

  // Register SW in production builds and watch for waiting updates.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const savedDismiss = window.setTimeout(() => {
      setDismissedVersion(readStorage(DISMISSED_UPDATE_KEY));
    }, 0);

    let activeReg: ServiceWorkerRegistration | null = null;
    const onControllerChange = () => {
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    const registerSw = async () => {
      if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) {
        return;
      }
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      try {
        const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        activeReg = reg;
        setRegistration(reg);
        if (reg.waiting) {
          setWaitingWorker(reg.waiting);
        }
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              setWaitingWorker(reg.waiting ?? installing);
            }
          });
        });
      } catch {
        /* Offline support is progressive enhancement; ignore registration failures. */
      }
    };

    if (document.readyState === "complete") {
      void registerSw();
    } else {
      window.addEventListener("load", () => void registerSw(), { once: true });
    }

    const initialTimer = window.setTimeout(() => {
      void checkVersion(activeReg);
    }, 1500);

    const interval = window.setInterval(() => {
      void checkVersion(activeReg);
    }, CHECK_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void checkVersion(activeReg);
      }
    };
    const onOnline = () => void checkVersion(activeReg);
    const onManualCheck = () => void checkVersion(activeReg);

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener(CHECK_UPDATE_EVENT, onManualCheck);

    return () => {
      window.clearTimeout(savedDismiss);
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener(CHECK_UPDATE_EVENT, onManualCheck);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      }
    };
    // Run registration once on mount; checkVersion uses current refs/events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const targetVersion =
    remoteVersion && isNewerVersion(remoteVersion, APP_VERSION)
      ? remoteVersion
      : waitingWorker
        ? remoteVersion && remoteVersion !== APP_VERSION
          ? remoteVersion
          : "new"
        : null;

  const isRequired = Boolean(targetVersion && remoteRelease?.isRequired);
  const showPrompt =
    Boolean(targetVersion) &&
    (isRequired || dismissedVersion !== targetVersion);

  const performReloadUpdate = React.useCallback(() => {
    setUpdating(true);
    setUnsavedConfirm(false);

    if (waitingWorker) {
      try {
        waitingWorker.postMessage({ type: "SKIP_WAITING" });
      } catch {
        /* fallback reload below */
      }
      // Fallback reload in case controllerchange doesn't fire (e.g. SW already took over).
      window.setTimeout(() => {
        if (!reloadingRef.current) {
          reloadingRef.current = true;
          window.location.reload();
        }
      }, 2200);
      return;
    }

    reloadingRef.current = true;
    window.location.reload();
  }, [waitingWorker]);

  const handleUpdateClick = React.useCallback(() => {
    if (hasUnsavedInput()) {
      setUnsavedConfirm(true);
      return;
    }
    performReloadUpdate();
  }, [performReloadUpdate]);

  React.useEffect(() => {
    const onApply = () => handleUpdateClick();
    window.addEventListener(APPLY_UPDATE_EVENT, onApply);
    return () => window.removeEventListener(APPLY_UPDATE_EVENT, onApply);
  }, [handleUpdateClick]);

  const handleLaterClick = () => {
    if (!targetVersion || isRequired) return;
    writeStorage(DISMISSED_UPDATE_KEY, targetVersion);
    setDismissedVersion(targetVersion);
    setUnsavedConfirm(false);
  };

  const dismissMajorModal = () => {
    if (majorToShow) {
      writeStorage(LAST_SEEN_MAJOR_KEY, majorToShow.version);
    }
    setMajorToShow(null);
  };

  return (
    <>
      {showPrompt ? (
        <div
          role={isRequired ? "alertdialog" : "status"}
          aria-live="polite"
          aria-label="App update available"
          className="no-print fixed inset-x-3 bottom-20 z-[70] mx-auto max-w-md rounded-2xl border border-primary/40 bg-card/98 p-4 shadow-hard-lg backdrop-blur-md md:bottom-5 md:left-auto md:right-5 md:mx-0"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              {unsavedConfirm ? (
                <AlertTriangle className="size-4" aria-hidden />
              ) : (
                <RefreshCw className="size-4" aria-hidden />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">
                {unsavedConfirm ? "Unsaved changes on this page" : "A new version is available"}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {unsavedConfirm
                  ? "Save your input first so nothing is lost, or reload anyway to finish updating."
                  : targetVersion && targetVersion !== "new"
                    ? `Quorum v${targetVersion}${remoteRelease?.title ? ` — ${remoteRelease.title}` : ""}`
                    : "Tap Update now to load the latest version safely."}
              </p>
              {isRequired && !unsavedConfirm ? (
                <p className="mt-1 font-mono text-[10px] font-medium text-destructive">
                  Required update to continue safely
                </p>
              ) : null}
            </div>
          </div>

          <div className="mt-3.5 flex items-center justify-end gap-2">
            {unsavedConfirm ? (
              <>
                <Button type="button" variant="ghost" size="sm" onClick={() => setUnsavedConfirm(false)}>
                  Stay & save
                </Button>
                <Button type="button" size="sm" disabled={updating} onClick={performReloadUpdate}>
                  {updating ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" aria-hidden />}
                  {updating ? "Updating…" : "Reload anyway"}
                </Button>
              </>
            ) : (
              <>
                {!isRequired ? (
                  <Button type="button" variant="ghost" size="sm" onClick={handleLaterClick} disabled={updating}>
                    Later
                  </Button>
                ) : null}
                <Button type="button" size="sm" disabled={updating} onClick={handleUpdateClick}>
                  {updating ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" aria-hidden />}
                  {updating ? "Updating…" : "Update now"}
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* Major update "What's new" popup — shown once per major version */}
      <Dialog
        open={Boolean(majorToShow) && !showPrompt}
        onOpenChange={(next) => {
          if (!next) dismissMajorModal();
        }}
      >
        <DialogContent className="rounded-3xl border border-line/80 bg-card p-6 sm:max-w-md">
          <DialogHeader className="text-left">
            <div className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-primary">
              <Sparkles className="size-3" aria-hidden />
              What’s new · v{majorToShow?.version}
            </div>
            <DialogTitle className="mt-2 font-sans text-xl font-bold tracking-tight">
              {majorToShow?.title}
            </DialogTitle>
            {majorToShow?.date ? (
              <DialogDescription className="font-mono text-xs text-muted-foreground">
                Released {formatDateDMY(majorToShow.date)}
              </DialogDescription>
            ) : null}
          </DialogHeader>

          <ul className="space-y-2 py-2">
            {(majorToShow?.changes ?? []).map((item, idx) => (
              <li key={idx} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <DialogFooter>
            <Button type="button" className="w-full sm:w-auto" onClick={dismissMajorModal}>
              Got it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
