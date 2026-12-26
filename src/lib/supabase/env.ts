/**
 * Public Supabase configuration shared by client, server, and Next.js Proxy.
 * Never read secret/service-role keys in this module.
 */

export function isSupabaseBackend(): boolean {
  const explicit = process.env.NEXT_PUBLIC_DATA_BACKEND?.trim().toLowerCase();
  if (explicit === "supabase") return true;
  if (explicit === "sample") return false;
  return isSupabaseConfigured();
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function supabaseEnv(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )?.trim();

  if (!url || !key) return null;
  if (/your-project|your-anon|your-key/i.test(url) || /your-anon|your-key/i.test(key)) {
    return null;
  }
  if (!isValidHttpUrl(url)) return null;
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  return supabaseEnv() !== null;
}

/** Allow only same-origin relative redirect paths (blocks protocol-relative and backslash tricks). */
export function safeNextPath(raw: string | null | undefined, fallback = "/trips"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  return raw;
}
