import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Landing } from "@/components/landing";
import { INTRO_SEEN_COOKIE } from "@/lib/intro";
import { resolveSignedInTodayPath } from "@/lib/intro.server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quorum — Plan together. Split fairly. Bend, don't break.",
  description:
    "A group trip planner with a shared itinerary, idea voting, fair expense splitting, private budgets, a Plan B engine the group approves, and an offline guide to today.",
};

export default async function LandingPage() {
  // Logged-in users go straight to Today (or My trips when they have no trips yet).
  const todayPath = await resolveSignedInTodayPath();
  if (todayPath) {
    redirect(todayPath);
  }

  // First-time signed-out visitors see the journey intro page before login.
  const cookieStore = await cookies();
  if (cookieStore.get(INTRO_SEEN_COOKIE)?.value !== "1") {
    redirect("/intro");
  }

  return <Landing />;
}
