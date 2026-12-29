"use client";

import * as React from "react";
import { CheckCircle2, Download, RefreshCw, ShieldAlert, Sparkles } from "lucide-react";
import {
  APPLY_UPDATE_EVENT,
  CHECK_UPDATE_EVENT,
  UPDATE_STATUS_EVENT,
  type UpdateStatusDetail,
} from "@/components/app-updater";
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
import { cn } from "@/lib/utils";

/** Displays the installed version, update callout when behind, and full release timeline. */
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
      const nextRemote =
        isNewerVersion(data.version, data.latest?.version ?? "")
          ? data.version
          : data.latest?.version || data.version || APP_VERSION;
      setDeployedVersion(nextRemote);
      setSource(data.source);
      if (manual) {
        const hasUpdate = isNewerVersion(nextRemote, APP_VERSION);
        setStatusMessage(
          hasUpdate
            ? `Version v${nextRemote} is available. Tap Update now to install the latest release.`
            : `You’re running the latest version (v${APP_VERSION}).`,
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
      if (detail?.updateAvailable && detail.latestVersion) {
        setDeployedVersion((prev) =>
          isNewerVersion(detail.latestVersion, prev) ? detail.latestVersion : prev,
        );
        setStatusMessage(`Version v${detail.latestVersion} is ready to install.`);
      }
    };
    window.addEventListener(UPDATE_STATUS_EVENT, onStatus);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(UPDATE_STATUS_EVENT, onStatus);
    };
  }, [loadReleases]);

  const latestVersion = releases[0]?.version ?? deployedVersion;
  const targetUpdateVersion = isNewerVersion(deployedVersion, APP_VERSION)
    ? deployedVersion
    : isNewerVersion(latestVersion, APP_VERSION)
      ? latestVersion
      : null;
  const updateReady = Boolean(targetUpdateVersion);
  const latestRelease =
    releases.find((r) => r.version === targetUpdateVersion) ?? releases[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Top status summary */}
      <Card className={cn("space-y-4", updateReady && "border-primary/50")}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Installed version
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-2xl font-semibold tracking-tight text-foreground">
                v{APP_VERSION}
              </span>
              {updateReady ? (
                <Badge variant="default" className="font-mono text-[11px]">
                  v{targetUpdateVersion} available
                </Badge>
              ) : (
                <Badge variant="outline" className="font-mono text-[11px] text-success">
                  Up to date
                </Badge>
              )}
              <span className="font-mono text-xs text-muted-foreground">
                · {releases.length} {releases.length === 1 ? "release" : "releases"}
              </span>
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
        </div>

        {/* Dedicated update prompt whenever a newer version is available */}
        {updateReady && targetUpdateVersion ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/35 bg-primary/8 px-4 py-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-semibold text-foreground">
                Update to Quorum v{targetUpdateVersion}
              </p>
              <p className="text-xs text-muted-foreground">
                {latestRelease?.title
                  ? `${latestRelease.title} — reload safely without losing unsaved input.`
                  : "A newer version is ready. Reload safely without losing unsaved input."}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => window.dispatchEvent(new Event(APPLY_UPDATE_EVENT))}
              className="shrink-0"
            >
              <Download className="size-3.5" aria-hidden />
              Update now
            </Button>
          </div>
        ) : null}
      </Card>

      {/* Clean release timeline */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="font-sans text-sm font-semibold text-foreground">
            Release history
          </h2>
          <span className="font-mono text-[11px] text-muted-foreground">
            Latest: v{latestVersion}
          </span>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 px-1 py-4 text-xs text-muted-foreground">
            <Spinner className="size-3.5" /> Loading release history…
          </div>
        ) : (
          <ol className="relative space-y-4 pl-6 sm:pl-7" aria-label="Release history">
            {/* Subtle vertical timeline hairline */}
            <span
              aria-hidden
              className="pointer-events-none absolute bottom-5 left-[9px] top-4 w-px bg-line sm:left-[11px]"
            />

            {releases.map((release, idx) => {
              const isCurrent = release.version === APP_VERSION;
              const isLatest = idx === 0;
              return (
                <li key={release.version} className="relative">
                  {/* Timeline marker dot */}
                  <span
                    aria-hidden
                    className={cn(
                      "absolute -left-6 top-5 flex size-4 items-center justify-center rounded-full border-2 bg-background sm:-left-[27px]",
                      isLatest || isCurrent
                        ? "border-primary"
                        : release.isMajor
                          ? "border-secondary"
                          : "border-line",
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        isLatest || isCurrent
                          ? "bg-primary"
                          : release.isMajor
                            ? "bg-secondary"
                            : "bg-muted-foreground/50",
                      )}
                    />
                  </span>

                  <Card
                    className={cn(
                      "space-y-3",
                      isLatest && "border-primary/45 bg-card",
                      !isLatest && isCurrent && "border-primary/35",
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-sm font-semibold text-foreground">
                            v{release.version}
                          </span>
                          {isLatest ? (
                            <Badge variant="default" className="text-[10.5px]">
                              Latest
                            </Badge>
                          ) : null}
                          {isCurrent ? (
                            <Badge variant="outline" className="border-primary/40 text-[10.5px] text-primary">
                              Current
                            </Badge>
                          ) : null}
                          {release.isMajor ? (
                            <Badge variant="secondary" className="gap-1 text-[10.5px]">
                              <Sparkles className="size-3" aria-hidden /> Major
                            </Badge>
                          ) : (
                            <Badge variant="muted" className="text-[10.5px]">
                              Minor
                            </Badge>
                          )}
                          {release.isRequired ? (
                            <Badge variant="destructive" className="gap-1 text-[10.5px]">
                              <ShieldAlert className="size-3" aria-hidden /> Required
                            </Badge>
                          ) : null}
                        </div>
                        <h3 className="font-sans text-base font-semibold tracking-tight text-foreground">
                          {release.title}
                        </h3>
                      </div>

                      <time className="font-mono text-xs text-muted-foreground tabular-nums">
                        {formatDateDMY(release.date)}
                      </time>
                    </div>

                    {release.changes.length > 0 ? (
                      <ul className="space-y-1.5 border-t border-line/60 pt-3">
                        {release.changes.map((line, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground"
                          >
                            <CheckCircle2
                              className="mt-0.5 size-4 shrink-0 text-primary"
                              aria-hidden
                            />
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
      </div>

      <p className="px-1 text-xs text-muted-foreground">
        {source === "supabase"
          ? "Release notes are synced live with Quorum updates."
          : "Release notes stay available offline and update automatically with each deployment."}
      </p>
    </div>
  );
}
