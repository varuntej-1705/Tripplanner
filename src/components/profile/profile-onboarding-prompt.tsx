"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, MapPin, ShieldCheck, Sparkles } from "lucide-react";
import { AvatarPhotoPicker, TravelBadgePicker } from "@/components/profile-fields";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/controls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import { FieldError, Input, Label } from "@/components/ui/input";
import { isValidAvatarUrl } from "@/lib/avatar-upload";
import {
  FOOD_PREFERENCE_LABELS,
  TRAVEL_INTERESTS,
  type FoodPreference,
  type Profile,
  type TravelBadge,
  type UpdateMyProfileInput,
} from "@/lib/data/types";
import { useAction, useBackend, useMe, useMyProfile } from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

const STORAGE_PREFIX = "quorum-profile-setup-v1:";
const EXCLUDED_PREFIXES = ["/login", "/auth", "/profile", "/privacy", "/offline"];

function hasSetupMarker(userId: string): boolean {
  try {
    return Boolean(window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`));
  } catch {
    return false;
  }
}

function setSetupMarker(userId: string, value: "done" | "skipped") {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, value);
  } catch {
    /* ignore storage errors */
  }
}

function isProfileIncomplete(profile: Profile): boolean {
  return !profile.homeCity?.trim();
}

/**
 * Prompts newly signed-in Supabase users (e.g. Google/Gmail sign-in) once
 * to complete a quick, mobile-friendly set of basic profile fields.
 */
export function ProfileOnboardingPrompt() {
  const backend = useBackend();
  const pathname = usePathname();
  const isSupabase = backend.kind === "supabase";
  const excluded = EXCLUDED_PREFIXES.some((prefix) => pathname?.startsWith(prefix));

  const { data: me } = useMe();
  const profileQuery = useMyProfile(isSupabase && !excluded && Boolean(me));
  const profile = profileQuery.data ?? null;

  const [open, setOpen] = React.useState(false);

  const shouldPrompt =
    isSupabase &&
    !excluded &&
    Boolean(profile) &&
    isProfileIncomplete(profile!);

  React.useEffect(() => {
    if (!shouldPrompt || !profile) {
      return;
    }
    if (hasSetupMarker(profile.id)) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (!hasSetupMarker(profile.id)) {
        document.body.dataset.profileOnboarding = "open";
        setOpen(true);
      }
    }, 650);

    return () => {
      window.clearTimeout(timer);
      if (document.body.dataset.profileOnboarding === "open") {
        delete document.body.dataset.profileOnboarding;
      }
    };
  }, [shouldPrompt, profile]);

  const closeWithMarker = (marker: "done" | "skipped") => {
    if (profile) setSetupMarker(profile.id, marker);
    delete document.body.dataset.profileOnboarding;
    setOpen(false);
  };

  if (!shouldPrompt || !profile || !open) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeWithMarker("skipped");
      }}
    >
      <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden rounded-t-3xl border border-line/80 bg-card p-0 sm:max-w-lg sm:rounded-3xl">
        <DialogHeader className="shrink-0 border-b border-line/60 px-5 pb-4 pt-5 text-left">
          <div className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary/12 px-2.5 py-1 text-[11px] font-semibold text-primary">
            <Sparkles className="size-3" aria-hidden />
            Quick setup
          </div>
          <DialogTitle className="mt-2 font-sans text-xl font-bold tracking-tight">
            Complete your profile
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
            Add a few basics so friends recognise you in trip rooms. Takes about 20 seconds.
          </DialogDescription>
        </DialogHeader>

        <OnboardingForm
          key={profile.id}
          profile={profile}
          backendKind={backend.kind}
          onSkip={() => closeWithMarker("skipped")}
          onSaved={() => closeWithMarker("done")}
        />
      </DialogContent>
    </Dialog>
  );
}

function OnboardingForm({
  profile,
  backendKind,
  onSkip,
  onSaved,
}: {
  profile: Profile;
  backendKind: "sample" | "supabase";
  onSkip: () => void;
  onSaved: () => void;
}) {
  const backend = useBackend();
  const [displayName, setDisplayName] = React.useState(profile.displayName || "");
  const [avatarUrl, setAvatarUrl] = React.useState(profile.avatarUrl ?? "");
  const [homeCity, setHomeCity] = React.useState(profile.homeCity ?? "");
  const [foodPreference, setFoodPreference] = React.useState<FoodPreference>(
    profile.foodPreference ?? "any",
  );
  const [travelBadge, setTravelBadge] = React.useState<TravelBadge | "">(
    profile.travelBadge ?? "",
  );
  const [interests, setInterests] = React.useState<string[]>(profile.travelInterests ?? []);
  const [phoneNumber, setPhoneNumber] = React.useState(profile.phoneNumber ?? "");
  const [showPhone, setShowPhone] = React.useState(Boolean(profile.showPhone));
  const [error, setError] = React.useState<string | null>(null);

  const save = useAction((input: UpdateMyProfileInput) => backend.saveMyProfile(input), {
    success: "Profile saved",
    invalidate: true,
    onSuccess: () => onSaved(),
  });

  const toggleInterest = (tag: string) => {
    setInterests((prev) => {
      if (prev.includes(tag)) return prev.filter((item) => item !== tag);
      if (prev.length >= 8) return prev;
      return [...prev, tag];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim();
    const cleanCity = homeCity.trim();
    if (!cleanName) {
      setError("Please enter your name.");
      return;
    }
    if (!cleanCity) {
      setError("Please add your home city.");
      return;
    }
    const cleanAvatar = avatarUrl.trim();
    if (cleanAvatar && !isValidAvatarUrl(cleanAvatar)) {
      setError("Please upload a valid JPG, PNG, or WebP photo.");
      return;
    }

    setError(null);
    await save.run({
      displayName: cleanName,
      avatarUrl: cleanAvatar,
      accent: profile.accent,
      homeCity: cleanCity,
      foodPreference,
      travelBadge,
      travelInterests: interests,
      phoneNumber: phoneNumber.trim(),
      showPhone,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <AvatarPhotoPicker
          name={displayName || profile.displayName}
          accent={profile.accent}
          avatarUrl={avatarUrl || null}
          badge={travelBadge}
          backendKind={backendKind}
          onChange={setAvatarUrl}
        />

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="onb-name">Name</Label>
            <Input
              id="onb-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
              maxLength={60}
              autoComplete="name"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="onb-city">Home city</Label>
            <div className="relative">
              <MapPin
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                id="onb-city"
                value={homeCity}
                onChange={(e) => setHomeCity(e.target.value)}
                placeholder="e.g. Bengaluru"
                maxLength={80}
                className="pl-9"
              />
            </div>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold leading-none">Food preference</legend>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {(Object.keys(FOOD_PREFERENCE_LABELS) as FoodPreference[]).map((key) => {
              const active = foodPreference === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFoodPreference(key)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-transparent bg-primary text-primary-foreground shadow-hard-xs"
                      : "border-line/70 bg-muted/40 text-foreground hover:bg-muted",
                  )}
                >
                  {FOOD_PREFERENCE_LABELS[key]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <TravelBadgePicker value={travelBadge} onChange={setTravelBadge} />

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold leading-none">
            Travel interests{" "}
            <span className="font-mono text-[11px] font-normal text-muted-foreground">
              (optional · {interests.length}/8)
            </span>
          </legend>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {TRAVEL_INTERESTS.map((tag) => {
              const active = interests.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleInterest(tag)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    active
                      ? "border-transparent bg-lime text-lime-foreground"
                      : "border-line/60 bg-card text-foreground hover:bg-muted/70",
                  )}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="space-y-3 rounded-2xl border border-line/60 bg-muted/30 p-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="onb-phone">Phone number (optional)</Label>
            <Input
              id="onb-phone"
              type="tel"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="+91 98765 43210"
              maxLength={24}
              autoComplete="tel"
            />
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-hidden />
              Private by default. Hidden unless you turn on sharing below.
            </p>
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="text-xs font-medium text-foreground">
              Show phone number to accepted friends
            </span>
            <Switch checked={showPhone} onCheckedChange={setShowPhone} />
          </label>
        </div>

        {error ? <FieldError>{error}</FieldError> : null}
        {save.error ? <FieldError>{save.error}</FieldError> : null}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line/60 bg-card px-5 py-3.5">
        <Button type="button" variant="ghost" size="sm" onClick={onSkip} disabled={save.pending}>
          Skip for now
        </Button>
        <Button type="submit" disabled={save.pending} className="min-w-[148px]">
          {save.pending ? <Spinner className="size-4" /> : null}
          {save.pending ? "Saving…" : "Save & continue"}
          {!save.pending ? <ArrowRight className="size-4" aria-hidden /> : null}
        </Button>
      </div>
    </form>
  );
}
