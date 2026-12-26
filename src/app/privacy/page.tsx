import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppHeader } from "@/components/app-header";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How Quorum protects your account, trip rooms, phone number, and personal budgets.",
};

export default function PrivacyPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <AppHeader className="border-b border-line/60 bg-background/90" />

      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Back to home
        </Link>

        <header className="mt-8 border-b border-line/70 pb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            Legal & privacy
          </p>
          <h1 className="mt-2 font-sans text-4xl font-bold tracking-tight sm:text-5xl">
            Privacy Policy
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Last updated: December 26, 2026
          </p>
        </header>

        <div className="mt-10 space-y-10 text-[15px] leading-relaxed text-muted-foreground">
          <section className="space-y-3">
            <h2 className="text-xl font-bold tracking-tight text-foreground">1. Overview</h2>
            <p>
              Quorum is built for planning group trips privately with people you know. We collect only the information needed to run your trip rooms, let you invite friends safely, and keep shared itineraries and expenses accurate.
            </p>
          </section>

          <section className="space-y-3 border-t border-line/50 pt-8">
            <h2 className="text-xl font-bold tracking-tight text-foreground">2. Information you provide</h2>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong className="font-semibold text-foreground">Account details:</strong> your email address and sign-in provider details (such as Google OAuth when you choose it), managed through Supabase Auth cookie sessions.
              </li>
              <li>
                <strong className="font-semibold text-foreground">Optional profile details:</strong> display name, photo link, home city, food preference, travel interests, and an optional phone number.
              </li>
              <li>
                <strong className="font-semibold text-foreground">Trip data:</strong> trip names, destinations, dates, places, ideas, votes, itineraries, expenses, settlements, bookings, and friend requests.
              </li>
            </ul>
          </section>

          <section className="space-y-3 border-t border-line/50 pt-8">
            <h2 className="text-xl font-bold tracking-tight text-foreground">3. How your data stays private</h2>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong className="font-semibold text-foreground">Private trip rooms:</strong> Row-Level Security ensures only approved members of a trip can view or participate in it. Non-members cannot browse trips or list other users.
              </li>
              <li>
                <strong className="font-semibold text-foreground">Protected join codes:</strong> 8-character invite codes are stored separately from trip records and hashed for verification. Admins can disable or regenerate codes at any time, and repeated wrong attempts are rate-limited.
              </li>
              <li>
                <strong className="font-semibold text-foreground">Phone number privacy:</strong> optional phone numbers are stored in a private contact table, hidden by default, and shown only to accepted friends if you explicitly turn on phone sharing.
              </li>
              <li>
                <strong className="font-semibold text-foreground">Private budgets & bookings:</strong> personal trip budget limits and bookings marked private are visible strictly to you — never to trip admins, other members, voting tallies, or shared summaries.
              </li>
              <li>
                <strong className="font-semibold text-foreground">Mutual friendships:</strong> friend requests require sharing a trip first, and friendships are saved only after both people accept.
              </li>
            </ul>
          </section>

          <section className="space-y-3 border-t border-line/50 pt-8">
            <h2 className="text-xl font-bold tracking-tight text-foreground">4. Services we rely on</h2>
            <p>
              To provide maps, authentication, hosting, and storage, Quorum uses Supabase (database, authentication, and realtime updates), Vercel (hosting), and Geoapify with OpenFreeMap / OpenStreetMap data for Indian destinations and maps. We do not sell your personal information or run third-party advertising trackers.
            </p>
          </section>

          <section className="space-y-3 border-t border-line/50 pt-8">
            <h2 className="text-xl font-bold tracking-tight text-foreground">5. Your controls</h2>
            <p>
              You can update your profile, turn phone number visibility off, remove saved friends, leave trips, or delete your profile anytime from <Link href="/friends" className="font-semibold text-foreground underline underline-offset-4 hover:text-primary">My friends → Profile & privacy</Link>. If you delete your profile while you are the only admin on an active trip, we ask you to transfer ownership or delete that trip first so other members are not locked out.
            </p>
          </section>

          <section className="space-y-3 border-t border-line/50 pt-8">
            <h2 className="text-xl font-bold tracking-tight text-foreground">6. Changes to this policy</h2>
            <p>
              If we make meaningful changes to how your data is handled, we will update this page and the date at the top. Continued use of Quorum means you accept the updated policy.
            </p>
          </section>
        </div>
      </main>

      <footer className="border-t border-line/60 bg-background">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-muted-foreground sm:px-8">
          <p>© {new Date().getFullYear()} Quorum</p>
          <div className="flex items-center gap-5">
            <Link href="/" className="hover:text-foreground">Home</Link>
            <Link href="/trips" className="hover:text-foreground">My trips</Link>
            <Link href="/join" className="hover:text-foreground">Join trip</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
