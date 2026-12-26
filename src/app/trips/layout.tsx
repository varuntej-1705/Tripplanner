import { redirect } from "next/navigation";
import { isSupabaseBackend, isSupabaseConfigured } from "@/lib/supabase/env";
import { getVerifiedClaims } from "@/lib/supabase/server";

// Never cache authenticated route renders across users.
export const dynamic = "force-dynamic";

export default async function TripsLayout({ children }: { children: React.ReactNode }) {
  // Sample mode stores identity in browser localStorage, not Supabase cookies.
  if (!isSupabaseBackend()) {
    return children;
  }

  if (!isSupabaseConfigured()) {
    redirect("/login?error=not_configured&next=/trips");
  }

  // Defense-in-depth server-side JWT check in addition to src/proxy.ts.
  const { claims } = await getVerifiedClaims();
  if (!claims) {
    redirect("/login?next=/trips");
  }

  return children;
}
