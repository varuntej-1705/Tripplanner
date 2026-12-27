"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Save, Trash2 } from "lucide-react";
import { ACCENT_SWATCHES } from "@/components/app-header";
import { AvatarPhotoPicker, TravelBadgePicker } from "@/components/profile-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/controls";
import { InlineAlert, Spinner } from "@/components/ui/feedback";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ACCENT_KEYS,
  FOOD_PREFERENCE_LABELS,
  TRAVEL_INTERESTS,
  type FoodPreference,
  type Profile,
  type TravelBadge,
  type UpdateMyProfileInput,
} from "@/lib/data/types";
import { isValidAvatarUrl } from "@/lib/avatar-upload";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

export function ProfileEditorCard({ profile }: { profile: Profile }) {
  const backend = useBackend();
  const router = useRouter();
  const [displayName, setDisplayName] = React.useState(profile.displayName);
  const [avatarUrl, setAvatarUrl] = React.useState(profile.avatarUrl ?? "");
  const [accent, setAccent] = React.useState(profile.accent);
  const [homeCity, setHomeCity] = React.useState(profile.homeCity ?? "");
  const [bio, setBio] = React.useState(profile.bio ?? "");
  const [travelBadge, setTravelBadge] = React.useState<TravelBadge | "">(profile.travelBadge ?? "");
  const [foodPreference, setFoodPreference] = React.useState<FoodPreference>(profile.foodPreference ?? "any");
  const [interests, setInterests] = React.useState<string[]>(profile.travelInterests ?? []);
  const [phoneNumber, setPhoneNumber] = React.useState(profile.phoneNumber ?? "");
  const [showPhone, setShowPhone] = React.useState(Boolean(profile.showPhone));
  const [error, setError] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const save = useAction((input: UpdateMyProfileInput) => backend.saveMyProfile(input), {
    success: "Profile saved",
    invalidate: true,
  });

  const deleteProfile = useAction(() => backend.deleteMyProfile(), {
    success: "Profile deleted",
    invalidate: true,
    onSuccess: () => {
      router.push("/");
      router.refresh();
    },
  });

  const toggleInterest = (tag: string) => {
    setInterests((prev) => {
      if (prev.includes(tag)) return prev.filter((x) => x !== tag);
      if (prev.length >= 8) return prev;
      return [...prev, tag];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      setError("Enter your name.");
      return;
    }
    const url = avatarUrl.trim();
    if (url && !isValidAvatarUrl(url)) {
      setError("Please upload a valid JPG, PNG, or WebP photo.");
      return;
    }
    setError(null);
    await save.run({
      displayName: trimmed,
      avatarUrl: url,
      accent,
      homeCity: homeCity.trim(),
      bio: bio.trim(),
      travelBadge,
      foodPreference,
      travelInterests: interests,
      phoneNumber: phoneNumber.trim(),
      showPhone,
    });
  };

  return (
    <div className="space-y-6">
      <Card>
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <div className="space-y-4 border-b border-line/60 pb-5">
            <div>
              <h2 className="font-sans text-2xl font-bold tracking-tight">Your profile</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Shown only to people you share a trip or friendship with.
              </p>
            </div>
            <AvatarPhotoPicker
              name={displayName || profile.displayName}
              accent={accent}
              avatarUrl={avatarUrl || null}
              badge={travelBadge}
              backendKind={backend.kind}
              onChange={setAvatarUrl}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="prof-name" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">Name</Label>
              <Input
                id="prof-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={60}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prof-city" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">Home city</Label>
              <Input
                id="prof-city"
                value={homeCity}
                onChange={(e) => setHomeCity(e.target.value)}
                placeholder="e.g. Bengaluru"
                maxLength={80}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="prof-bio" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">Short bio (optional)</Label>
              <Input
                id="prof-bio"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="e.g. Window seat always"
                maxLength={120}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prof-food" className="font-sans text-xs font-medium normal-case tracking-normal text-muted-foreground">Food preference</Label>
              <Select value={foodPreference} onValueChange={(v) => setFoodPreference(v as FoodPreference)}>
                <SelectTrigger id="prof-food">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(FOOD_PREFERENCE_LABELS) as FoodPreference[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {FOOD_PREFERENCE_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <TravelBadgePicker value={travelBadge} onChange={setTravelBadge} />

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold leading-none">
              Travel interests <span className="font-mono text-[11px] font-normal text-muted-foreground">({interests.length}/8)</span>
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {TRAVEL_INTERESTS.map((tag) => {
                const active = interests.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleInterest(tag)}
                    className={cn(
                      "rounded-full border-2 px-3 py-1 text-xs font-semibold transition-colors",
                      active
                        ? "border-line bg-lime text-lime-foreground"
                        : "border-line/20 bg-card hover:border-line/60",
                    )}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold leading-none">Avatar colour</legend>
            <div className="flex flex-wrap gap-2">
              {ACCENT_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-label={`Use ${key} colour`}
                  aria-pressed={accent === key}
                  onClick={() => setAccent(key)}
                  className={cn(
                    "flex size-9 items-center justify-center rounded-full border-2 border-line shadow-hard-xs",
                    ACCENT_SWATCHES[key],
                    accent === key && "outline-3 outline-offset-2 outline-ring",
                  )}
                >
                  {accent === key ? <Check className="size-4 text-foreground mix-blend-difference" aria-hidden /> : null}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="space-y-3 rounded-xl border-2 border-dashed border-line/25 bg-muted/25 p-4">
            <div className="space-y-1.5">
              <Label htmlFor="prof-phone">Phone number (optional)</Label>
              <Input
                id="prof-phone"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+91 98765 43210"
                maxLength={24}
              />
              <FieldHint>Stored privately. Hidden unless you turn on sharing below.</FieldHint>
            </div>
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <span>
                <span className="block text-sm font-semibold">Show phone number to friends</span>
                <span className="block text-xs text-muted-foreground">
                  Off by default. Only accepted friends see your number when turned on.
                </span>
              </span>
              <Switch checked={showPhone} onCheckedChange={setShowPhone} />
            </label>
          </div>

          {error ? <FieldError>{error}</FieldError> : null}
          {save.error ? <FieldError>{save.error}</FieldError> : null}

          <Button type="submit" disabled={save.pending}>
            {save.pending ? <Spinner className="size-4" /> : <Save aria-hidden />}
            {save.pending ? "Saving…" : "Save profile"}
          </Button>
        </form>
      </Card>

      <Card className="space-y-3 border-destructive/50">
        <h3 className="font-display text-2xl uppercase leading-none tracking-wide text-destructive">
          Delete profile
        </h3>
        <p className="text-sm text-muted-foreground">
          Removes your phone number, friends, and personal details. If you’re the only admin on a trip, transfer ownership or delete that trip first.
        </p>
        {deleteProfile.error ? (
          <InlineAlert tone="error" title="Couldn’t delete profile">
            {deleteProfile.error}
          </InlineAlert>
        ) : null}
        {confirmDelete ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={deleteProfile.pending}
              onClick={() => void deleteProfile.run()}
            >
              {deleteProfile.pending ? <Spinner className="size-3.5" /> : <Trash2 aria-hidden />}
              Yes, delete my profile
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden /> Delete profile
          </Button>
        )}
      </Card>
    </div>
  );
}
