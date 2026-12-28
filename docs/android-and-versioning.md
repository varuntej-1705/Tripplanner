# Quorum Versioning & Android Packaging Guide

This guide covers releasing new versions (`major.minor.patch`), managing `app_releases` in Supabase, building a signed Android APK & AAB with Bubblewrap (Trusted Web Activity), verifying `assetlinks.json`, backing up the signing key, and testing `1.0.0 → 1.1.0` on a real phone.

---

## 1. Versioning Rules

- **Start:** `1.0.0`
- **Minor (`1.1.0`):** new features or visible improvements
- **Patch (`1.1.1`):** bug fixes or styling tweaks
- **Major (`2.0.0`):** breaking or milestone updates (`is_major = true` shows the "What's new" popup once to existing users after updating)

Keep these files in sync on every release:
1. `package.json` → `"version"` (single source of truth for the web app and `/api/version`)
2. `public/sw.js` → `const VERSION = "quorum-v1.0.0"` (bump on every deploy so Chrome downloads a fresh waiting service worker)
3. `twa-manifest.json` → `"appVersionName"` and increment `"appVersionCode"` by `+1` whenever rebuilding the APK/AAB
4. Supabase `public.app_releases` → insert a row for the new version

---

## 2. Supabase `app_releases` Table

Run `supabase/migrations/0017-app-releases.sql` (or the updated `supabase/setup-all.sql`) in a **fresh blank SQL Editor tab** in Supabase.

Access rules:
- `anon` and `authenticated` roles can **only `SELECT`** release rows.
- `INSERT`, `UPDATE`, `DELETE`, and `TRUNCATE` are revoked from app clients — **only you (the developer)** can edit rows via Supabase SQL Editor or the `service_role` secret key.

Example SQL when shipping `1.1.0` (add a new feature release):
```sql
INSERT INTO public.app_releases (version, date, title, changes, is_major, is_required)
VALUES (
  '1.1.0',
  CURRENT_DATE,
  'Faster planning & map polish',
  '[
    "Added faster day switching in Plan.",
    "Improved offline Today loading on slow connections."
  ]'::jsonb,
  true,   -- pops up once in "What's new" after users update
  false   -- set true ONLY for security/breaking updates to hide "Later"
);
```

---

## 3. Deploy to Vercel First

Always deploy the web app **before** packaging Android with Bubblewrap:
1. Commit and push your changes (never commit `*.keystore`, `*.jks`, or passwords).
2. Verify these live URLs on `https://tripplanner-one-wheat.vercel.app`:
   - `/api/version` → returns `{ "version": "1.0.0", "releases": [...], "latest": {...} }` with `Cache-Control: no-store`
   - `/manifest.webmanifest` → `Content-Type: application/manifest+json`
   - `/sw.js` → `Cache-Control: no-cache, no-store, must-revalidate`
   - `/offline` → renders the offline fallback screen
   - `/.well-known/assetlinks.json` → `Content-Type: application/json`

---

## 4. Android Prerequisites (Windows)

Bubblewrap requires **JDK 17** and the **Android SDK** (this workspace currently only has JDK 8 and no `ANDROID_HOME`).

1. Install **Eclipse Temurin JDK 17** (LTS) or let Bubblewrap install it when prompted.
2. Install **Android Studio** (or Android Command-line Tools) so `ANDROID_HOME` is set (usually `%LOCALAPPDATA%\Android\Sdk`).
3. Verify in PowerShell:
   ```powershell
   java -version        # should show 17.x
   echo $env:ANDROID_HOME
   ```

---

## 5. Build the Signed APK and AAB with Bubblewrap

1. Open PowerShell in the repo root (where `twa-manifest.json` lives).
2. Run Bubblewrap to generate the Android project from `twa-manifest.json` (first time only — it will create `android.keystore` and ask you for passwords and key details):
   ```powershell
   npx @bubblewrap/cli update
   ```
   *(Or run `npm run twa:init` in an empty folder if starting fresh.)*
3. Build the signed **APK** and **AAB**:
   ```powershell
   npm run twa:build
   ```
   Bubblewrap outputs:
   - `app-release-signed.apk` — install directly on a real Android phone for testing
   - `app-release-bundle.aab` — upload to Google Play Console

> **Permissions note:** `next.config.ts` allows same-origin `camera=(self)` (for QR room scanning) and `geolocation=(self)` (for optional passport check-in, nearby essentials, and opt-in location sharing). Android prompts the user at runtime only when they tap those features.

---

## 6. Enable Full-Screen TWA (`assetlinks.json`)

Without verified Digital Asset Links, Android opens the app with a Chrome address bar at the top.

1. Read your signing key's SHA-256 fingerprint:
   ```powershell
   keytool -list -v -keystore android.keystore -alias quorum-upload-key
   ```
   Copy the `SHA256:` hex string (format: `AA:BB:CC:...`).
2. Paste it into `public/.well-known/assetlinks.json`, replacing `REPLACE_WITH_SHA256_CERT_FINGERPRINT`.
   - If you also publish via Google Play App Signing, add **both** the Play App Signing key SHA-256 and your local upload key SHA-256 to the `sha256_cert_fingerprints` array.
3. Redeploy to Vercel and verify:
   `https://tripplanner-one-wheat.vercel.app/.well-known/assetlinks.json`
4. Uninstall & reinstall the APK (or clear app storage) so Android re-verifies the domain. Quorum will now open **full screen** with no browser bar.

---

## 7. Back Up the Signing Key (Critical!)

If you lose `android.keystore` or its password, you **cannot** publish updates to the same Android package on phones or Play Store.

- **NEVER commit** `android.keystore`, `*.jks`, `signing.properties`, or passwords to Git (`.gitignore` already blocks them).
- Immediately save **two encrypted copies** outside this repo:
  1. Encrypted cloud drive (e.g., Google Drive / Proton Drive inside a password-protected archive)
  2. Offline USB drive or password manager file attachment
- Store the **keystore password**, **key alias** (`quorum-upload-key`), and **key password** in a password manager (Bitwarden / 1Password / Google Password Manager).

---

## 8. Real-Phone Test Checklist (`1.0.0 → 1.1.0`)

1. **Install `1.0.0`:**
   - Install `app-release-signed.apk` on your Android phone (or install PWA from Chrome).
   - Confirm full-screen launch (no Chrome URL bar after `assetlinks.json` is verified), splash screen, and app icon.
   - Check safe areas (top notch/status bar & bottom gesture bar) on Landing, Today, Plan, Money, and Trip.
   - Open a dialog (e.g., Add stop / Settle up) and press **Android Back** → dialog closes without exiting the app.
   - Test **Camera** (Join → Scan QR) and **Geolocation** (Trip → Vault → Nearby / Passport check-in) runtime prompts.
   - Turn on Airplane Mode → open `/offline` or revisit Today → confirm offline fallback and saved Today plan work.
2. **Test Update `1.0.0 → 1.1.0`:**
   - Bump `package.json` to `1.1.0` and `public/sw.js` `VERSION` to `quorum-v1.1.0`.
   - Insert `1.1.0` into `public.app_releases` (first with `is_major = true, is_required = false`).
   - Deploy to Vercel.
   - Open the already-installed `1.0.0` app on your phone:
     - Confirm **"A new version is available"** appears with **"Update now"** and **"Later"**.
     - Type text into an open form (e.g., Add stop / chat box) and tap **"Update now"** → confirm the unsaved-changes guard prevents silent data loss!
     - Tap **"Later"** → confirm the prompt hides for `1.1.0`.
     - Test setting `is_required = true` in `app_releases` → confirm **"Later"** is hidden!
     - Tap **"Update now"** → confirm the new SW activates and reloads to `v1.1.0`.
     - Confirm the **"What's new · v1.1.0"** popup appears **once** (reopening the app does not repeat it).
     - Open **Settings → What's new** (and `/whats-new` from profile menu) → confirm both `v1.1.0` (Current) and `v1.0.0` appear with Indian date formatting (`DD/MM/YYYY`).
