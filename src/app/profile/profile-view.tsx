"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Compass, MapPin, Plus, ShieldCheck, UserRound, Users } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { TravelBadgePill } from "@/components/profile-fields";
import { ProfileEditorCard } from "@/components/profile/profile-editor";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe, useMyProfile } from "@/lib/hooks/provider";

const QUICK_LINKS = [
  {
    href: "/trips",
    label: "My trips",
    description: "Open your trip rooms, plans and recaps",
    icon: Compass,
  },
  {
    href: "/trips/new",
    label: "Plan a new trip",
    description: "Start a room and invite your crew",
    icon: Plus,
  },
  {
    href: "/friends",
    label: "Friends & privacy",
    description: "Requests, trip mates and phone sharing",
    icon: Users,
  },
] as const;

/** Top-level profile page: photo, badge, basics and quick links, all in one neat place. */
export function ProfileView() {
  const { data: me, isPending: mePending } = useMe();
  const profileQuery = useMyProfile(!!me);
  const profile = profileQuery.data ?? me;

  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:py-12">
        {mePending ? (
          <ProfileSkeleton />
        ) : !me ? (
          <Card className="mx-auto max-w-lg text-center" padding="lg">
            <div className="mx-auto flex size-14 -rotate-3 items-center justify-center rounded-2xl border-2 border-line bg-lime text-lime-foreground shadow-hard-sm">
              <UserRound className="size-6" aria-hidden />
            </div>
            <h1 className="mt-4 font-display text-3xl uppercase leading-none tracking-wide">
              Sign in to set up your profile
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Add a photo, pick a fun traveller badge, and tell your trip crew the basics.
            </p>
            <Button asChild className="mt-5">
              <Link href="/login?next=/profile">
                Sign in <ArrowRight aria-hidden />
              </Link>
            </Button>
          </Card>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="eyebrow text-primary">Your traveller card</p>
                <h1 className="mt-1 font-display text-4xl uppercase leading-[0.9] tracking-wide sm:text-5xl">
                  Profile
                </h1>
                {profile ? (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                      <UserRound className="size-4 text-primary" aria-hidden />
                      {profile.displayName}
                    </span>
                    {profile.homeCity ? (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3.5" aria-hidden /> {profile.homeCity}
                      </span>
                    ) : null}
                    {profile.travelBadge ? <TravelBadgePill badge={profile.travelBadge} /> : null}
                  </div>
                ) : null}
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/trips">
                  Back to my trips <ArrowRight aria-hidden />
                </Link>
              </Button>
            </div>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_290px]">
              <div className="min-w-0">
                {profileQuery.isPending ? (
                  <ProfileSkeleton />
                ) : profile ? (
                  <ProfileEditorCard
                    key={`${profile.id}:${profile.displayName}:${profile.avatarUrl ?? ""}:${profile.homeCity ?? ""}:${profile.bio ?? ""}:${profile.travelBadge ?? ""}:${profile.foodPreference ?? "any"}:${profile.showPhone ? "1" : "0"}:${profile.phoneNumber ?? ""}:${profile.accent}`}
                    profile={profile}
                  />
                ) : null}
              </div>

              <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
                <Card padding="sm" className="space-y-2">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                    Quick links
                  </p>
                  <ul className="space-y-1">
                    {QUICK_LINKS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            className="group flex items-start gap-3 rounded-2xl px-2.5 py-2.5 transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
                              <Icon className="size-4" aria-hidden />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-2 text-sm font-semibold text-foreground">
                                {item.label}
                                <ArrowRight
                                  className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                                  aria-hidden
                                />
                              </span>
                              <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                                {item.description}
                              </span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </Card>

                <div className="flex items-start gap-2.5 rounded-2xl border border-line/60 bg-muted/30 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <p>
                    Your phone number stays private unless you choose to share it with accepted friends. Trip mates
                    only see the name, photo and badge on your traveller card.
                  </p>
                </div>
              </aside>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <Skeleton className="h-48 w-full rounded-3xl" />
      <Skeleton className="h-40 w-full rounded-3xl" />
    </div>
  );
}
