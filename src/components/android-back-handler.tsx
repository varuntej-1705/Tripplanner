"use client";

import * as React from "react";

const HISTORY_FLAG = "__quorumDialogBack";

/**
 * Handles the Android hardware / gesture back button cleanly in standalone PWA
 * and Bubblewrap Trusted Web Activity (TWA) windows.
 *
 * When a modal/sheet (`[role="dialog"][data-state="open"]`) opens, pushes a
 * lightweight marker history entry so pressing Android Back closes the top
 * dialog (via Escape) instead of navigating away or exiting the app.
 */
export function AndroidBackHandler() {
  React.useEffect(() => {
    if (typeof window === "undefined") return;

    let pushedCount = 0;
    let ignoreNextPop = false;

    const openDialogCount = () =>
      document.querySelectorAll('[role="dialog"][data-state="open"]').length;

    const syncHistory = () => {
      const open = openDialogCount();
      if (open > pushedCount) {
        const diff = open - pushedCount;
        for (let i = 0; i < diff; i += 1) {
          window.history.pushState({ ...(window.history.state ?? {}), [HISTORY_FLAG]: true }, "");
          pushedCount += 1;
        }
      } else if (open < pushedCount) {
        // Dialog closed via UI button or Escape — pop our marker entries silently.
        const diff = pushedCount - open;
        pushedCount = open;
        if (window.history.state && window.history.state[HISTORY_FLAG]) {
          ignoreNextPop = true;
          window.history.go(-diff);
        }
      }
    };

    const onPopState = () => {
      if (ignoreNextPop) {
        ignoreNextPop = false;
        return;
      }
      const open = openDialogCount();
      if (open > 0) {
        pushedCount = Math.max(0, pushedCount - 1);
        // Let Radix Dialog handle Escape cleanly (restores focus & closes top layer only).
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      } else {
        pushedCount = 0;
      }
    };

    const observer = new MutationObserver(() => {
      syncHistory();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state", "role"],
    });

    window.addEventListener("popstate", onPopState);
    return () => {
      observer.disconnect();
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  return null;
}
