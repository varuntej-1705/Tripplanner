import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { IntroJourney } from "@/components/intro/intro-journey";
import { isSupabaseBackend } from "@/lib/supabase/env";
import { resolveSignedInTodayPath } from "@/lib/intro.server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quorum — Plan together. Travel your way. Settle fairly.",
  description:
    "One group trip told as a journey: private rooms with join codes, India places & City Book, voting, Plan B, Split & Regroup, UPI settle-up, chat, and offline Today.",
};

export default async function IntroPage({
  searchParams,
}: {
  searchParams: Promise<{ about?: string }>;
}) {
  const params = await searchParams;
  const isAbout = params.about === "1";
  const todayPath = await resolveSignedInTodayPath();

  // Signed-in users visiting `/intro` directly go to the landing page;
  // opening from Settings -> About (`?about=1`) always shows the intro page.
  if (todayPath && !isAbout) {
    redirect("/");
  }

  return (
    <IntroJourney
      isAbout={isAbout}
      isSignedIn={Boolean(todayPath)}
      isSample={!isSupabaseBackend()}
      backHref={todayPath ?? "/trips"}
    />
  );
}
