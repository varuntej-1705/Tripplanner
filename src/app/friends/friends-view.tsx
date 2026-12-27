"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  Check,
  Compass,
  MapPin,
  Phone,
  UserMinus,
  UserPlus,
  Users,
  Utensils,
  X,
} from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { ProfileEditorCard } from "@/components/profile/profile-editor";
import { TravelBadgePill } from "@/components/profile-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/controls";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { FOOD_PREFERENCE_LABELS, type FriendSummary } from "@/lib/data/types";
import { formatDateRange } from "@/lib/domain/time";
import {
  useAction,
  useBackend,
  useFriendsDirectory,
  useMe,
  useMyProfile,
} from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

type TabKey = "friends" | "requests" | "profile";

export function FriendsView() {
  const { data: me, isPending: mePending } = useMe();
  const directoryQuery = useFriendsDirectory(!!me);
  const myProfileQuery = useMyProfile(!!me);
  const [tab, setTab] = React.useState<TabKey>("friends");

  const directory = directoryQuery.data;
  const requestCount =
    (directory?.incomingRequests.length ?? 0) + (directory?.incomingInvitations.length ?? 0);

  return (
    <div className="min-h-dvh">
      <AppHeader />

      <main id="main" className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:py-12">
        {mePending ? (
          <FriendsSkeleton />
        ) : !me ? (
          <Card className="mx-auto max-w-lg text-center" padding="lg">
            <div className="mx-auto flex size-14 -rotate-3 items-center justify-center rounded-2xl border-2 border-line bg-sky text-sky-foreground shadow-hard-sm">
              <Compass className="size-6" aria-hidden />
            </div>
            <h1 className="mt-4 font-display text-3xl uppercase leading-none tracking-wide">
              Sign in to see your friends
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Save people you travel with, check past trips together, and invite them to new trips.
            </p>
            <Button asChild className="mt-5">
              <Link href="/login?next=/friends">
                Sign in <ArrowRight aria-hidden />
              </Link>
            </Button>
          </Card>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow text-primary">People & profile</p>
                <h1 className="mt-1 font-display text-4xl uppercase leading-[0.9] tracking-wide sm:text-5xl">
                  My friends
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Friends sections">
              <TabButton active={tab === "friends"} onClick={() => setTab("friends")}>
                <Users className="size-4" aria-hidden />
                Friends
                {directory?.friends.length ? (
                  <span className="ml-1 font-mono text-[11px] opacity-80">({directory.friends.length})</span>
                ) : null}
              </TabButton>
              <TabButton active={tab === "requests"} onClick={() => setTab("requests")}>
                <UserPlus className="size-4" aria-hidden />
                Requests & invites
                {requestCount > 0 ? (
                  <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 font-mono text-[10px] font-bold text-primary-foreground">
                    {requestCount}
                  </span>
                ) : null}
              </TabButton>
              <TabButton active={tab === "profile"} onClick={() => setTab("profile")}>
                Profile & privacy
              </TabButton>
            </div>

            {tab === "friends" ? (
              directoryQuery.isPending ? (
                <FriendsSkeleton />
              ) : directoryQuery.isError ? (
                <ErrorState
                  title="Couldn’t load your friends"
                  description={directoryQuery.error instanceof Error ? directoryQuery.error.message : undefined}
                  onRetry={() => void directoryQuery.refetch()}
                />
              ) : !directory?.friends.length ? (
                <EmptyState
                  icon={<Users aria-hidden />}
                  title="No saved friends yet"
                  description="After you join a trip with someone, send them a friend request. Once they accept, they’ll show up here with your trips together."
                  action={
                    directory?.tripMates.length || requestCount > 0 ? (
                      <Button onClick={() => setTab("requests")}>
                        Open requests & trip mates <ArrowRight aria-hidden />
                      </Button>
                    ) : (
                      <Button asChild variant="outline">
                        <Link href="/trips">Go to my trips</Link>
                      </Button>
                    )
                  }
                />
              ) : (
                <ul className="grid gap-4 md:grid-cols-2">
                  {directory.friends.map((friend) => (
                    <li key={friend.friendshipId}>
                      <FriendCard friend={friend} />
                    </li>
                  ))}
                </ul>
              )
            ) : null}

            {tab === "requests" ? (
              directoryQuery.isPending ? (
                <FriendsSkeleton />
              ) : directoryQuery.isError ? (
                <ErrorState
                  title="Couldn’t load requests"
                  onRetry={() => void directoryQuery.refetch()}
                />
              ) : (
                <RequestsPanel directory={directory!} />
              )
            ) : null}

            {tab === "profile" ? (
              myProfileQuery.isPending ? (
                <FriendsSkeleton />
              ) : myProfileQuery.data ? (
                <ProfileEditorCard
                  key={`${myProfileQuery.data.id}:${myProfileQuery.data.displayName}:${myProfileQuery.data.homeCity ?? ""}:${myProfileQuery.data.bio ?? ""}:${myProfileQuery.data.travelBadge ?? ""}:${myProfileQuery.data.foodPreference ?? "any"}:${myProfileQuery.data.showPhone ? "1" : "0"}:${myProfileQuery.data.phoneNumber ?? ""}`}
                  profile={myProfileQuery.data}
                />
              ) : null
            ) : null}
          </div>
        )}
      </main>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 rounded-xl border-2 px-4 text-sm font-bold transition-[background-color,color,transform] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
        active
          ? "border-line bg-foreground text-background shadow-hard-xs"
          : "border-line/20 bg-card text-foreground hover:border-line/60",
      )}
    >
      {children}
    </button>
  );
}

function FriendCard({ friend }: { friend: FriendSummary }) {
  const backend = useBackend();
  const [confirmRemove, setConfirmRemove] = React.useState(false);

  const remove = useAction(() => backend.respondFriendRequest(friend.friendshipId, "remove"), {
    success: `Removed ${friend.displayName.split(" ")[0]} from your friends`,
    queryKeys: [["friends"]],
    onSuccess: () => setConfirmRemove(false),
  });

  return (
    <Card className="flex h-full flex-col gap-4">
      <div className="flex items-start gap-3">
        <Avatar name={friend.displayName} tone={friend.accent} src={friend.avatarUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-lg font-extrabold leading-tight">{friend.displayName}</h2>
            {friend.travelBadge ? <TravelBadgePill badge={friend.travelBadge} /> : null}
          </div>
          {friend.bio ? (
            <p className="mt-1 text-xs leading-snug text-muted-foreground">{friend.bio}</p>
          ) : null}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {friend.homeCity ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" aria-hidden /> {friend.homeCity}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1">
              <Utensils className="size-3.5" aria-hidden /> {FOOD_PREFERENCE_LABELS[friend.foodPreference]}
            </span>
          </div>
          {friend.showPhone && friend.phoneNumber ? (
            <p className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold text-foreground">
              <Phone className="size-3.5 text-primary" aria-hidden /> {friend.phoneNumber}
            </p>
          ) : null}
        </div>
      </div>

      {friend.travelInterests.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {friend.travelInterests.map((tag) => (
            <Badge key={tag} variant="outline" className="text-[11px]">
              {tag}
            </Badge>
          ))}
        </div>
      ) : null}

      <div className="space-y-1.5 border-t-2 border-dashed border-line/15 pt-3">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Trips together ({friend.sharedTrips.length})
        </p>
        {friend.sharedTrips.length === 0 ? (
          <p className="text-xs text-muted-foreground">No active shared trips right now.</p>
        ) : (
          <ul className="space-y-1.5">
            {friend.sharedTrips.slice(0, 3).map((trip) => (
              <li key={trip.id}>
                <Link
                  href={`/trips/${trip.id}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line/15 bg-muted/35 px-2.5 py-1.5 text-xs transition-colors hover:border-line/60"
                >
                  <span className="truncate font-semibold">{trip.name}</span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                    {formatDateRange(trip.startDate, trip.endDate)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-auto flex items-center justify-end gap-2 pt-1">
        {confirmRemove ? (
          <>
            <span className="text-xs font-medium text-muted-foreground">Remove friend?</span>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={remove.pending}
              onClick={() => void remove.run()}
            >
              {remove.pending ? <Spinner className="size-3.5" /> : <UserMinus aria-hidden />}
              Remove
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(true)}>
            <UserMinus aria-hidden /> Remove
          </Button>
        )}
      </div>
    </Card>
  );
}

function RequestsPanel({
  directory,
}: {
  directory: NonNullable<ReturnType<typeof useFriendsDirectory>["data"]>;
}) {
  const backend = useBackend();
  const router = useRouter();

  const respondInvite = useAction(
    (id: string, action: "accept" | "decline") => backend.respondTripInvitation(id, action),
    {
      success: (_r, _id, action) => (action === "accept" ? "Joined trip!" : "Invitation declined"),
      invalidate: true,
      onSuccess: (res, _id, action) => {
        if (action === "accept" && res?.tripId) {
          router.push(`/trips/${res.tripId}`);
        }
      },
    },
  );

  const respondFriend = useAction(
    (id: string, action: "accept" | "decline" | "cancel") => backend.respondFriendRequest(id, action),
    {
      success: (_r, _id, action) =>
        action === "accept" ? "Friend saved!" : action === "decline" ? "Request declined" : "Request cancelled",
      queryKeys: [["friends"]],
    },
  );

  const sendReq = useAction((userId: string) => backend.sendFriendRequest(userId), {
    success: "Friend request sent",
    queryKeys: [["friends"]],
  });

  const allEmpty =
    directory.incomingInvitations.length === 0 &&
    directory.incomingRequests.length === 0 &&
    directory.outgoingRequests.length === 0 &&
    directory.tripMates.length === 0;

  if (allEmpty) {
    return (
      <EmptyState
        icon={<UserPlus aria-hidden />}
        title="All caught up"
        description="No pending invitations or friend requests right now. Join a trip to meet more travellers."
      />
    );
  }

  return (
    <div className="space-y-6">
      {directory.incomingInvitations.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="eyebrow text-primary">Trip invitations ({directory.incomingInvitations.length})</h2>
          <ul className="space-y-2.5">
            {directory.incomingInvitations.map((inv) => (
              <li key={inv.id}>
                <Card className="flex flex-wrap items-center gap-3">
                  <Avatar name={inv.inviterName} tone={inv.inviterAccent} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold leading-snug">{inv.tripName}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span>Invited by {inv.inviterName}</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3" aria-hidden /> {inv.destinationName}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="size-3" aria-hidden /> {formatDateRange(inv.startDate, inv.endDate)}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="lime"
                      disabled={respondInvite.pending}
                      onClick={() => void respondInvite.run(inv.id, "accept")}
                    >
                      <Check aria-hidden /> Accept & join
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={respondInvite.pending}
                      onClick={() => void respondInvite.run(inv.id, "decline")}
                    >
                      <X aria-hidden /> Decline
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {directory.incomingRequests.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="eyebrow text-primary">Friend requests ({directory.incomingRequests.length})</h2>
          <ul className="space-y-2.5">
            {directory.incomingRequests.map((req) => (
              <li key={req.id}>
                <Card className="flex flex-wrap items-center gap-3">
                  <Avatar name={req.user.displayName} tone={req.user.accent} src={req.user.avatarUrl} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold leading-snug">{req.user.displayName}</p>
                    <p className="text-xs text-muted-foreground">
                      {req.user.homeCity ? `${req.user.homeCity} · ` : ""}
                      {FOOD_PREFERENCE_LABELS[req.user.foodPreference]}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="lime"
                      disabled={respondFriend.pending}
                      onClick={() => void respondFriend.run(req.id, "accept")}
                    >
                      <Check aria-hidden /> Accept
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={respondFriend.pending}
                      onClick={() => void respondFriend.run(req.id, "decline")}
                    >
                      Decline
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {directory.tripMates.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="eyebrow text-muted-foreground">People from your trips</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {directory.tripMates.map((mate) => (
              <li key={mate.userId}>
                <Card className="flex items-center gap-3">
                  <Avatar name={mate.displayName} tone={mate.accent} src={mate.avatarUrl} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold leading-snug">{mate.displayName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {mate.sharedTripCount} shared {mate.sharedTripCount === 1 ? "trip" : "trips"} · {mate.latestTripName}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={sendReq.pending}
                    onClick={() => void sendReq.run(mate.userId)}
                  >
                    <UserPlus aria-hidden /> Add
                  </Button>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {directory.outgoingRequests.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="eyebrow text-muted-foreground">Sent requests ({directory.outgoingRequests.length})</h2>
          <ul className="space-y-2">
            {directory.outgoingRequests.map((req) => (
              <li key={req.id}>
                <Card className="flex flex-wrap items-center gap-3">
                  <Avatar name={req.user.displayName} tone={req.user.accent} src={req.user.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{req.user.displayName}</p>
                    <p className="text-xs text-muted-foreground">Waiting for them to accept</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={respondFriend.pending}
                    onClick={() => void respondFriend.run(req.id, "cancel")}
                  >
                    Cancel
                  </Button>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function FriendsSkeleton() {
  return (
    <div className="grid gap-4 md:grid-cols-2" aria-busy="true">
      <Skeleton className="h-44 rounded-2xl" />
      <Skeleton className="h-44 rounded-2xl" />
    </div>
  );
}
