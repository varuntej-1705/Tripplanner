export const INTRO_SEEN_COOKIE = "quorum_intro_seen";
export const INTRO_SEEN_STORAGE_KEY = "quorum-intro-seen-v1";

/**
 * Records that the visitor has seen or skipped the pre-login intro page so
 * future visits to `/` go straight to the normal landing/login flow.
 */
export function markIntroSeen() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(INTRO_SEEN_STORAGE_KEY, "1");
  } catch {
    /* ignore private-mode storage limits */
  }
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${INTRO_SEEN_COOKIE}=1; path=/; max-age=31536000; SameSite=Lax${secure}`;
  } catch {
    /* ignore cookie restrictions */
  }
}
