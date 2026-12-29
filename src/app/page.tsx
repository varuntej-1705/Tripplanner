import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { resolveSignedInTodayPath } from "@/lib/intro.server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quorum — Plan together. Travel your way. Settle fairly.",
  description:
    "A group trip planner with a shared itinerary, idea voting, fair expense splitting, private budgets, a Plan B engine the group approves, and an offline guide to today.",
};

export default async function LandingPage() {
  // Signed-in users go straight to Today (or My trips when they have no trips yet).
  const todayPath = await resolveSignedInTodayPath();
  if (todayPath) {
    redirect(todayPath);
  }

  // Signed-out visitors always see the journey intro page when opening the app.
  redirect("/intro");
}
