import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { WhatsNewPanel } from "@/components/whats-new-panel";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "What’s new",
};

export default function WhatsNewPage() {
  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto w-full max-w-3xl space-y-5 px-4 py-8 safe-x sm:px-6 lg:py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-primary">
              Releases
            </p>
            <h1 className="mt-0.5 font-sans text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              What’s new
            </h1>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/trips">
              <ArrowLeft aria-hidden /> My trips
            </Link>
          </Button>
        </div>
        <WhatsNewPanel />
      </main>
    </div>
  );
}
