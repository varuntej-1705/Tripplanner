"use client";

import * as React from "react";
import { CheckCircle2, RefreshCw, ShieldAlert, Sparkles } from "lucide-react";
import { CHECK_UPDATE_EVENT, UPDATE_STATUS_EVENT, type UpdateStatusDetail } from "@/components/app-updater";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/feedback";
import { formatDateDMY } from "@/lib/domain/time";
import {
  APP_VERSION,
  BUILTIN_RELEASES,
  isNewerVersion,
  type AppRelease,
  type VersionCheckResponse,
} from "@/lib/version";

/** Displays the installed version, live update check button, and full release history. */
export function WhatsNewPanel() {
  const [releases, setReleases] = React.useState<AppRelease[]>(BUILTIN_RELEASES);
  const [deployedVersion, setDeployedVersion] = React.useState<string>(APP_VERSION);
  const [source, setSource] = React.useState<"supabase" | "builtin">("builtin");
  const [loading, setLoading] = React.useState(true);
  const [checking, setChecking] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  const loadReleases = React.useCallback(async (manual = false) => {
    if (manual) {
      setChecking(true);
      setStatusMessage(null);
      window.dispatchEvent(new Event(CHECK_UPDATE_EVENT));
    }
    try {
      const res = await fetch("/api/version", { cache: "no-store" });
      if (!res.ok) throw new Error("fetch_failed");
      const data = (await res.json()) as VersionCheckResponse;
      if (Array.isArray(data.releases) && data.releases.length > 0) {
        setReleases(data.releases);
      }
      setDeployedVersion(data.version || APP_VERSION);
      setSource(data.source);
      if (manual) {
        const hasUpdate =
          isNewerVersion(data.version, APP_VERSION) ||
          isNewerVersion(data.latest?.version ?? "", APP_VERSION);
        setStatusMessage(
          hasUpdate
            ? `Version v${data.version} is ready — use the update prompt to install.`
            : "You’re on the latest version.",
        );
      }
    } catch {
      if (manual) {
        setStatusMessage("Couldn’t check right now. Showing saved release notes.");
      }
    } finally {
      setLoading(false);
      if (manual) setChecking(false);
    }
  }, []);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadReleases(false);
    }, 0);
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent<UpdateStatusDetail>).detail;
      if (detail?.updateAvailable) {
        setStatusMessage(`Version v${detail.latestVersion} is ready to install.`);
      }
    };
    window.addEventListener(UPDATE_STATUS_EVENT, onStatus);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(UPDATE_STATUS_EVENT, onStatus);
    };
  }, [loadReleases]);

  const updateReady = isNewerVersion(deployedVersion, APP_VERSION);

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Installed version
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-2xl font-semibold text-foreground">v{APP_VERSION}</span>
            {updateReady ? (
              <Badge variant="default" className="font-mono text-[11px]">
                v{deployedVersion} available
              </Badge>
            ) : (
              <Badge variant="outline" className="font-mono text-[11px] text-success">
                Up to date
              </Badge>
            )}
          </div>
          {statusMessage ? (
            <p role="status" className="text-xs text-muted-foreground">
              {statusMessage}
            </p>
          ) : null}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={checking}
          onClick={() => void loadReleases(true)}
        >
          {checking ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" aria-hidden />}
          {checking ? "Checking…" : "Check for updates"}
        </Button>
      </Card>

      {loading ? (
        <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
          <Spinner className="size-3.5" /> Loading release history…
        </div>
      ) : (
        <ol className="space-y-3" aria-label="Release history">
          {releases.map((release) => {
            const isCurrent = release.version === APP_VERSION;
            return (
              <li key={release.version}>
                <Card
                  className={
                    isCurrent
                      ? "space-y-3 border-primary/50 bg-card"
                      : "space-y-3"
                  }
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-foreground">
                          v{release.version}
                        </span>
                        {isCurrent ? (
                          <Badge variant="default" className="text-[11px]">
                            Current
                          </Badge>
                        ) : null}
                        {release.isMajor ? (
                          <Badge variant="secondary" className="gap-1 text-[11px]">
                            <Sparkles className="size-3" aria-hidden /> Major
                          </Badge>
                        ) : null}
                        {release.isRequired ? (
                          <Badge variant="destructive" className="gap-1 text-[11px]">
                            <ShieldAlert className="size-3" aria-hidden /> Required
                          </Badge>
                        ) : null}
                      </div>
                      <h3 className="font-sans text-base font-semibold text-foreground">
                        {release.title}
                      </h3>
                    </div>
                    <time className="font-mono text-xs text-muted-foreground">
                      {formatDateDMY(release.date)}
                    </time>
                  </div>

                  {release.changes.length > 0 ? (
                    <ul className="space-y-1.5 border-t border-line/60 pt-3">
                      {release.changes.map((line, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
                          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ol>
      )}

      {source === "builtin" ? (
        <p className="text-xs text-muted-foreground">
          Showing built-in release notes. New releases from the developer appear here automatically once deployed.
        </p>
      ) : null}
    </div>
  );
}
