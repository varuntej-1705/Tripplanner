"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  Compass,
  Eye,
  MapPin,
  Plus,
  Search,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppHeader } from "@/components/app-header";
import { CityBookDialog, type CityBookAddPayload } from "@/components/city-book";
import { PlacesExplorer } from "@/components/places-explorer";
import { TripShareCard } from "@/components/trip/trip-share-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InlineAlert, Spinner } from "@/components/ui/feedback";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { COVER_OPTIONS, coverOf } from "@/lib/cover";
import { CURRENCIES, type CreateTripInput, type Trip } from "@/lib/data/types";
import {
  CUSTOM_CITY,
  INDIA_STATES,
  INDIA_TIMEZONE,
  findCity,
  findState,
} from "@/lib/destinations";
import {
  addDays,
  countDaysInclusive,
  formatDateRange,
  isValidISODate,
  todayInTimezone,
} from "@/lib/domain/time";
import { useAction, useBackend, useFriendsDirectory, useMe, useOnline } from "@/lib/hooks/provider";
import { Avatar } from "@/components/ui/controls";
import type {
  CityBoundary,
  CityResolveResponse,
  CitySearchResponse,
  DiscoveredPlace,
} from "@/lib/places-types";
import { cn } from "@/lib/utils";

const THRESHOLDS = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9];
const STATES_ONLY = INDIA_STATES.filter((s) => s.kind === "state");
const UTS_ONLY = INDIA_STATES.filter((s) => s.kind === "ut");

export function NewTripView() {
  const backend = useBackend();
  const queryClient = useQueryClient();
  const online = useOnline();
  const router = useRouter();
  const { data: me, isPending: mePending } = useMe();

  const [today, setToday] = React.useState<string | null>(null);

  const [name, setName] = React.useState("");
  const [stateKey, setStateKey] = React.useState("rajasthan");
  const [cityKey, setCityKey] = React.useState("jaipur");
  const [customCityQuery, setCustomCityQuery] = React.useState("");
  const [cityMatches, setCityMatches] = React.useState<CityBoundary[]>([]);
  const [searchingCities, setSearchingCities] = React.useState(false);
  const [citySearchError, setCitySearchError] = React.useState<string | null>(null);
  const [selectedCustomCity, setSelectedCustomCity] = React.useState<CityBoundary | null>(null);

  const [resolvedCity, setResolvedCity] = React.useState<CityBoundary | null>(null);
  const [resolvingCity, setResolvingCity] = React.useState(false);
  const [resolveNotice, setResolveNotice] = React.useState<string | null>(null);

  const [selectedPlaces, setSelectedPlaces] = React.useState<DiscoveredPlace[]>([]);
  const [selectedFriendIds, setSelectedFriendIds] = React.useState<string[]>([]);
  const [savingPlaces, setSavingPlaces] = React.useState(false);
  const [createdRoom, setCreatedRoom] = React.useState<{
    trip: Trip;
    invitedCount: number;
    savedPlacesCount: number;
  } | null>(null);
  const friendsQuery = useFriendsDirectory(!!me);
  const savedFriends = friendsQuery.data?.friends ?? [];

  const [startDateInput, setStartDateInput] = React.useState<string | null>(null);
  const [endDateInput, setEndDateInput] = React.useState<string | null>(null);
  const [currency, setCurrency] = React.useState("INR");
  const [approvalThreshold, setApprovalThreshold] = React.useState(0.5);
  const [cover, setCover] = React.useState("persimmon");
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [cityBookOpen, setCityBookOpen] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    const id = window.setTimeout(() => {
      setToday(todayInTimezone(INDIA_TIMEZONE));
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const selectedState = findState(stateKey);
  const presetCity = cityKey === CUSTOM_CITY ? undefined : findCity(stateKey, cityKey);
  const isCustomCity = cityKey === CUSTOM_CITY;

  const activeCityName = isCustomCity ? selectedCustomCity?.name ?? "" : presetCity?.name ?? "";

  // Resolve exact Geoapify city boundary whenever the selected Indian state + preset city changes.
  React.useEffect(() => {
    if (!me || !selectedState || isCustomCity || !presetCity) return;
    let cancelled = false;
    const fallback: CityBoundary = {
      name: presetCity.name,
      state: selectedState.name,
      lat: presetCity.lat,
      lng: presetCity.lng,
      placeId: null,
      bbox: null,
      boundaryMode: "circle",
    };

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!online) {
        setResolvedCity(fallback);
        setResolvingCity(false);
        setResolveNotice(null);
        return;
      }

      setResolvingCity(true);
      setResolveNotice(null);
      const params = new URLSearchParams({
        mode: "resolve",
        state: selectedState.name,
        city: presetCity.name,
      });

      void fetch(`/api/places?${params.toString()}`, { cache: "no-store" })
        .then(async (res) => {
          const data = (await res.json()) as CityResolveResponse & { message?: string };
          if (cancelled) return;
          if (!res.ok || !data.city) {
            setResolvedCity(fallback);
            setResolveNotice(
              data.message || `Using approximate area around ${presetCity.name}, ${selectedState.name}.`,
            );
            return;
          }
          setResolvedCity(data.city);
        })
        .catch(() => {
          if (cancelled) return;
          setResolvedCity(fallback);
          setResolveNotice(`Using approximate area around ${presetCity.name}, ${selectedState.name}.`);
        })
        .finally(() => {
          if (!cancelled) setResolvingCity(false);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [me, selectedState, isCustomCity, presetCity, online]);

  const activeCityBoundary = isCustomCity ? selectedCustomCity : resolvedCity;
  const startDate = startDateInput ?? (today ? addDays(today, 14) : "");
  const endDate = endDateInput ?? (today ? addDays(today, 17) : "");

  const createTrip = useAction(
    (input: CreateTripInput) => backend.createTrip(input),
    {
      invalidate: false,
    },
  );

  const clearError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleStateChange = (nextStateKey: string) => {
    setStateKey(nextStateKey);
    const nextState = findState(nextStateKey);
    const firstCity = nextState?.cities[0]?.key ?? CUSTOM_CITY;
    setCityKey(firstCity);
    setSelectedCustomCity(null);
    setCustomCityQuery("");
    setCityMatches([]);
    setCitySearchError(null);
    setResolvedCity(null);
    setResolveNotice(null);
    setSelectedPlaces([]);
    clearError("state");
    clearError("city");
  };

  const handleCityChange = (nextCityKey: string) => {
    setCityKey(nextCityKey);
    setSelectedCustomCity(null);
    setCityMatches([]);
    setCitySearchError(null);
    setResolvedCity(null);
    setResolveNotice(null);
    setSelectedPlaces([]);
    clearError("city");
  };

  const handleSearchCustomCity = async () => {
    if (!selectedState) return;
    const query = customCityQuery.trim();
    if (query.length < 2) {
      setCitySearchError("Type at least 2 letters to search cities or towns.");
      return;
    }
    setSearchingCities(true);
    setCitySearchError(null);
    try {
      const params = new URLSearchParams({
        mode: "cities",
        state: selectedState.name,
        q: query,
      });
      const res = await fetch(`/api/places?${params.toString()}`, { cache: "no-store" });
      const data = (await res.json()) as CitySearchResponse & { message?: string };
      if (!res.ok) throw new Error(data.message || "Couldn’t search cities right now.");
      setCityMatches(data.cities);
      if (data.cities.length === 0) {
        setCitySearchError(`No cities matching “${query}” found in ${selectedState.name}.`);
      }
    } catch (err) {
      setCitySearchError(err instanceof Error ? err.message : "Couldn’t search cities right now.");
    } finally {
      setSearchingCities(false);
    }
  };

  const handleTogglePlace = (place: DiscoveredPlace) => {
    setSelectedPlaces((prev) => {
      if (prev.some((p) => p.id === place.id)) {
        return prev.filter((p) => p.id !== place.id);
      }
      return [...prev, place];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};

    const trimmedName = name.trim();
    if (trimmedName.length < 2) nextErrors.name = "Trip name needs at least 2 characters.";
    else if (trimmedName.length > 80) nextErrors.name = "Keep the trip name to 80 characters or fewer.";

    if (!selectedState) nextErrors.state = "Pick an Indian state or union territory.";

    const targetLat = activeCityBoundary?.lat ?? presetCity?.lat ?? Number.NaN;
    const targetLng = activeCityBoundary?.lng ?? presetCity?.lng ?? Number.NaN;
    if (!activeCityName || !Number.isFinite(targetLat) || !Number.isFinite(targetLng)) {
      nextErrors.city = isCustomCity
        ? "Search and pick a city or town from the results below."
        : "Pick a city or town.";
    }

    if (!isValidISODate(startDate)) nextErrors.startDate = "Pick a valid start date.";
    if (!isValidISODate(endDate)) nextErrors.endDate = "Pick a valid end date.";
    if (isValidISODate(startDate) && isValidISODate(endDate)) {
      if (endDate < startDate) {
        nextErrors.endDate = "The end date must be on or after the start date.";
      } else if (countDaysInclusive(startDate, endDate) > 45) {
        nextErrors.endDate = "Trips can be at most 45 days long.";
      }
    }

    if (!/^[A-Z]{3}$/.test(currency)) nextErrors.currency = "Pick a currency.";
    if (!(approvalThreshold >= 0.5 && approvalThreshold <= 0.9)) {
      nextErrors.approvalThreshold = "The approval threshold must be between 50% and 90%.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !selectedState) return;

    const destinationName = `${activeCityName}, ${selectedState.name}`;
    const trip = await createTrip.run({
      name: trimmedName,
      destinationName,
      destinationLat: targetLat,
      destinationLng: targetLng,
      timezone: INDIA_TIMEZONE,
      startDate,
      endDate,
      currency,
      approvalThreshold,
      cover,
    });

    if (!trip?.id) return;

    // Send optional in-app invitations to selected saved friends (they choose whether to join).
    let invitedCount = 0;
    if (selectedFriendIds.length > 0) {
      for (const friendId of selectedFriendIds) {
        try {
          await backend.inviteFriendToTrip(trip.id, friendId);
          invitedCount++;
        } catch {
          /* continue inviting remaining friends */
        }
      }
    }

    // Save selected places sequentially as ideas inside the new trip.
    let savedPlacesCount = 0;
    if (selectedPlaces.length > 0) {
      setSavingPlaces(true);
      let failed = 0;
      for (const place of selectedPlaces) {
        try {
          await backend.addSuggestion({
            tripId: trip.id,
            name: place.name.slice(0, 80),
            category: place.category,
            address: place.address ? place.address.slice(0, 160) : null,
            lat: place.lat,
            lng: place.lng,
            externalUrl: place.website ? place.website.slice(0, 500) : null,
            indoor: place.indoor,
            pitch: place.subtitle ? `Added from ${place.subtitle} in ${activeCityName}` : null,
          });
          savedPlacesCount++;
        } catch {
          failed++;
        }
      }
      setSavingPlaces(false);
      if (failed > 0) {
        toast.warning(`Trip created, though ${failed} selected ${failed === 1 ? "place" : "places"} couldn’t be saved.`);
      } else {
        toast.success("Trip created — share your code & link below");
      }
    } else if (invitedCount > 0) {
      toast.success(`Trip created — invited ${invitedCount} ${invitedCount === 1 ? "friend" : "friends"}`);
    } else {
      toast.success("Trip created — share your code & link below");
    }

    await queryClient.invalidateQueries();
    setCreatedRoom({ trip, invitedCount, savedPlacesCount });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const activeCover = coverOf(cover);
  const previewDestination =
    activeCityName && selectedState
      ? `${activeCityName}, ${selectedState.name}`
      : selectedState?.name || "Choose a state & city";
  const datesValid = isValidISODate(startDate) && isValidISODate(endDate) && endDate >= startDate;
  const dayCount = datesValid ? countDaysInclusive(startDate, endDate) : null;
  const selectedCurrency = CURRENCIES.find((c) => c.code === currency);
  const isBusy = createTrip.pending || savingPlaces;

  return (
    <div className="min-h-dvh">
      <AppHeader />

      <main id="main" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
        {mePending ? (
          <NewTripSkeleton />
        ) : !me ? (
          <Card className="mx-auto max-w-lg text-center" padding="lg">
            <div className="mx-auto flex size-14 -rotate-3 items-center justify-center rounded-2xl border-2 border-line bg-lime text-lime-foreground shadow-hard-sm">
              <Compass className="size-6" aria-hidden />
            </div>
            <h1 className="mt-4 font-display text-3xl uppercase leading-none tracking-wide">
              Sign in first
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Trips belong to a person, so pick who you are before creating one.
            </p>
            <Button asChild className="mt-5">
              <Link href="/login?next=/trips/new">
                Sign in <ArrowRight aria-hidden />
              </Link>
            </Button>
          </Card>
        ) : createdRoom ? (
          <div className="mx-auto max-w-2xl space-y-6">
            <div className="space-y-3 text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-hard-sm">
                <Check className="size-7" strokeWidth={2.5} aria-hidden />
              </div>
              <h1 className="font-sans text-3xl font-bold tracking-tight sm:text-4xl">
                {createdRoom.trip.name} is ready
              </h1>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
                Share the code, link, or QR code below so your friends can join {createdRoom.trip.destinationName}.
              </p>
              {createdRoom.invitedCount > 0 || createdRoom.savedPlacesCount > 0 ? (
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {createdRoom.invitedCount > 0 ? (
                    <Badge variant="secondary">
                      Invited {createdRoom.invitedCount} {createdRoom.invitedCount === 1 ? "friend" : "friends"}
                    </Badge>
                  ) : null}
                  {createdRoom.savedPlacesCount > 0 ? (
                    <Badge variant="sun">
                      Saved {createdRoom.savedPlacesCount} {createdRoom.savedPlacesCount === 1 ? "place" : "places"}
                    </Badge>
                  ) : null}
                </div>
              ) : null}
            </div>

            <TripShareCard tripId={createdRoom.trip.id} tripName={createdRoom.trip.name} />

            <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
              <Button size="lg" onClick={() => router.push(`/trips/${createdRoom.trip.id}`)}>
                Enter trip room <ArrowRight aria-hidden />
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/trips">Back to my trips</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            <div>
              <Link
                href="/trips"
                className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" aria-hidden /> Back to trips
              </Link>
              <div className="mt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs text-primary">New trip · India</p>
                  <h1 className="mt-0.5 font-sans text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                    Start a trip
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  aria-label="Preview trip card"
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line/60 bg-card px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:hidden"
                >
                  <span className={cn("size-2 shrink-0 rounded-full", activeCover.bg)} aria-hidden />
                  <Eye className="size-3.5" aria-hidden />
                  <span>Preview</span>
                </button>
              </div>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                Pick an Indian state or union territory, choose a city or town, and browse places within that city’s boundary right before creating your trip.
              </p>
            </div>

            {!online ? (
              <InlineAlert tone="warning" title="You’re offline">
                Creating a trip and browsing live places need a connection. Reconnect when you’re ready.
              </InlineAlert>
            ) : null}

            <div className="grid gap-6 lg:grid-cols-[1.25fr_0.75fr] lg:items-start">
              <Card padding="none">
                <form id="new-trip-form" onSubmit={handleSubmit} className="space-y-5 px-5 py-6 sm:px-6" noValidate>
                  <div className="space-y-1.5">
                    <Label htmlFor="trip-name">Trip name</Label>
                    <Input
                      id="trip-name"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        clearError("name");
                      }}
                      placeholder="Heritage weekend in Jaipur"
                      maxLength={80}
                      autoComplete="off"
                      aria-invalid={!!errors.name || undefined}
                      aria-describedby={errors.name ? "trip-name-error" : undefined}
                    />
                    {errors.name ? <FieldError id="trip-name-error">{errors.name}</FieldError> : null}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="trip-state">State / Union Territory</Label>
                      <Select value={stateKey} onValueChange={handleStateChange}>
                        <SelectTrigger id="trip-state" aria-invalid={!!errors.state || undefined}>
                          <SelectValue placeholder="Choose a state" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectLabel>States ({STATES_ONLY.length})</SelectLabel>
                            {STATES_ONLY.map((s) => (
                              <SelectItem key={s.key} value={s.key}>
                                {s.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                          <SelectGroup>
                            <SelectLabel>Union Territories ({UTS_ONLY.length})</SelectLabel>
                            {UTS_ONLY.map((s) => (
                              <SelectItem key={s.key} value={s.key}>
                                {s.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      {errors.state ? <FieldError>{errors.state}</FieldError> : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="trip-city">City / Town</Label>
                      <Select value={cityKey} onValueChange={handleCityChange} disabled={!selectedState}>
                        <SelectTrigger id="trip-city" aria-invalid={!!errors.city || undefined}>
                          <SelectValue placeholder="Choose a city" />
                        </SelectTrigger>
                        <SelectContent>
                          {(selectedState?.cities ?? []).map((city) => (
                            <SelectItem key={city.key} value={city.key}>
                              {city.name}
                            </SelectItem>
                          ))}
                          <SelectItem value={CUSTOM_CITY}>
                            Other city / town in {selectedState?.name ?? "state"}…
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      {errors.city ? (
                        <FieldError>{errors.city}</FieldError>
                      ) : resolvingCity ? (
                        <FieldHint>Finding city boundary…</FieldHint>
                      ) : resolveNotice ? (
                        <FieldHint>{resolveNotice}</FieldHint>
                      ) : (
                        <FieldHint>Timezone: {INDIA_TIMEZONE} (IST).</FieldHint>
                      )}
                    </div>
                  </div>

                  {isCustomCity && selectedState ? (
                    <div className="space-y-3 rounded-xl border-2 border-dashed border-line/30 bg-muted/25 p-4">
                      <Label htmlFor="custom-city-query">Search any city or town in {selectedState.name}</Label>
                      <div className="flex gap-2">
                        <Input
                          id="custom-city-query"
                          value={customCityQuery}
                          onChange={(e) => {
                            setCustomCityQuery(e.target.value);
                            setCitySearchError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleSearchCustomCity();
                            }
                          }}
                          placeholder={`e.g. a town in ${selectedState.name}`}
                          className="h-10"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          disabled={searchingCities || !online}
                          onClick={() => void handleSearchCustomCity()}
                        >
                          {searchingCities ? <Spinner className="size-4" /> : <Search className="size-4" aria-hidden />}
                          Find
                        </Button>
                      </div>
                      {citySearchError ? <FieldError>{citySearchError}</FieldError> : null}
                      {cityMatches.length > 0 ? (
                        <ul className="space-y-1.5">
                          {cityMatches.map((match, idx) => {
                            const active =
                              selectedCustomCity?.placeId === match.placeId &&
                              selectedCustomCity?.name === match.name;
                            return (
                              <li key={`${match.placeId ?? match.name}-${idx}`}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedCustomCity(match);
                                    setSelectedPlaces([]);
                                    clearError("city");
                                  }}
                                  className={cn(
                                    "flex w-full items-center justify-between gap-2 rounded-lg border-2 px-3 py-2 text-left text-sm transition-colors",
                                    active
                                      ? "border-line bg-lime text-lime-foreground"
                                      : "border-line/15 bg-card hover:border-line/50",
                                  )}
                                >
                                  <span>
                                    <strong className="font-bold">{match.name}</strong>
                                    <span className="ml-1.5 text-xs opacity-75">{match.state}</span>
                                  </span>
                                  {active ? <Check className="size-4 shrink-0" aria-hidden /> : null}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}

                  {activeCityName && selectedState ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                          <BookOpen className="size-4" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {activeCityName} City Book
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            Flip through famous landmarks & add picks to your trip
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setCityBookOpen(true)}
                      >
                        <BookOpen className="size-3.5" aria-hidden /> Open book
                      </Button>
                    </div>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="trip-start">Start date</Label>
                      <Input
                        id="trip-start"
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          const value = e.target.value;
                          setStartDateInput(value);
                          if (value && endDate && endDate < value) {
                            setEndDateInput(value);
                          }
                          clearError("startDate");
                          clearError("endDate");
                        }}
                        aria-invalid={!!errors.startDate || undefined}
                        aria-describedby={errors.startDate ? "trip-start-error" : undefined}
                      />
                      {errors.startDate ? (
                        <FieldError id="trip-start-error">{errors.startDate}</FieldError>
                      ) : null}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="trip-end">End date</Label>
                      <Input
                        id="trip-end"
                        type="date"
                        value={endDate}
                        min={startDate || undefined}
                        onChange={(e) => {
                          setEndDateInput(e.target.value);
                          clearError("endDate");
                        }}
                        aria-invalid={!!errors.endDate || undefined}
                        aria-describedby={errors.endDate ? "trip-end-error" : undefined}
                      />
                      {errors.endDate ? (
                        <FieldError id="trip-end-error">{errors.endDate}</FieldError>
                      ) : (
                        <FieldHint>Up to 45 days per trip.</FieldHint>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="trip-currency">Currency</Label>
                    <Select
                      value={currency}
                      onValueChange={(value) => {
                        setCurrency(value);
                        clearError("currency");
                      }}
                    >
                      <SelectTrigger id="trip-currency" aria-invalid={!!errors.currency || undefined}>
                        <SelectValue placeholder="Pick a currency" />
                      </SelectTrigger>
                      <SelectContent>
                        {CURRENCIES.map((c) => (
                          <SelectItem key={c.code} value={c.code}>
                            {c.code} — {c.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {errors.currency ? (
                      <FieldError>{errors.currency}</FieldError>
                    ) : (
                      <FieldHint>Defaults to INR for trips in India.</FieldHint>
                    )}
                  </div>

                  <fieldset className="space-y-2">
                    <legend className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold leading-none">
                      <span>Plan B approval threshold</span>
                      <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-primary">
                        {Math.round(approvalThreshold * 100)}% majority
                      </span>
                    </legend>
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Approval threshold">
                      {THRESHOLDS.map((t) => {
                        const active = approvalThreshold === t;
                        return (
                          <button
                            key={t}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => {
                              setApprovalThreshold(t);
                              clearError("approvalThreshold");
                            }}
                            className={cn(
                              "rounded-lg border-2 px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider transition-[transform,box-shadow,background-color] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                              active
                                ? "border-line bg-foreground text-background shadow-hard-xs"
                                : "border-line/20 bg-card hover:border-line/50 hover:bg-muted/50",
                            )}
                          >
                            {Math.round(t * 100)}%
                          </button>
                        );
                      })}
                    </div>
                    <FieldHint>How much of the group must approve before a Plan B updates the schedule.</FieldHint>
                    {errors.approvalThreshold ? <FieldError>{errors.approvalThreshold}</FieldError> : null}
                  </fieldset>

                  <fieldset className="space-y-2">
                    <legend className="text-sm font-semibold leading-none">Cover colour</legend>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cover colour">
                      {COVER_OPTIONS.map((c) => {
                        const active = cover === c.key;
                        return (
                          <button
                            key={c.key}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            aria-label={c.label}
                            title={c.label}
                            onClick={() => setCover(c.key)}
                            className={cn(
                              "relative flex size-10 items-center justify-center rounded-xl border-2 border-line shadow-hard-xs transition-transform hover:-translate-y-0.5 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                              c.bg,
                              c.fg,
                              active && "ring-4 ring-lime/80",
                            )}
                          >
                            {active ? <Check className="size-4" strokeWidth={3} aria-hidden /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  {savedFriends.length > 0 ? (
                    <fieldset className="space-y-2 rounded-xl border-2 border-dashed border-line/25 bg-muted/20 p-3.5">
                      <legend className="text-sm font-semibold leading-none">
                        Invite from friends <span className="font-normal text-muted-foreground">(optional)</span>
                      </legend>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {savedFriends.map((friend) => {
                          const checked = selectedFriendIds.includes(friend.userId);
                          return (
                            <button
                              key={friend.userId}
                              type="button"
                              aria-pressed={checked}
                              onClick={() =>
                                setSelectedFriendIds((prev) =>
                                  checked ? prev.filter((id) => id !== friend.userId) : [...prev, friend.userId],
                                )
                              }
                              className={cn(
                                "inline-flex items-center gap-2 rounded-full border-2 px-2.5 py-1 pr-3 text-xs font-semibold transition-colors",
                                checked
                                  ? "border-line bg-lime text-lime-foreground"
                                  : "border-line/20 bg-card hover:border-line/60",
                              )}
                            >
                              <Avatar name={friend.displayName} tone={friend.accent} src={friend.avatarUrl} size="xs" />
                              <span>{friend.displayName.split(" ")[0]}</span>
                              {checked ? <Check className="size-3.5" aria-hidden /> : null}
                            </button>
                          );
                        })}
                      </div>
                      <FieldHint>Selected friends get an in-app invitation and choose whether to join.</FieldHint>
                    </fieldset>
                  ) : null}

                  {selectedPlaces.length > 0 ? (
                    <div className="space-y-2 rounded-xl border-2 border-dashed border-line/30 bg-lime/10 p-3.5">
                      <p className="eyebrow text-foreground">
                        Selected places ({selectedPlaces.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedPlaces.map((place) => (
                          <Badge key={place.id} variant="outline" className="gap-1.5 bg-card pr-1">
                            <span className="max-w-44 truncate">{place.name}</span>
                            <button
                              type="button"
                              aria-label={`Remove ${place.name}`}
                              onClick={() => handleTogglePlace(place)}
                              className="rounded p-0.5 hover:bg-muted"
                            >
                              <X className="size-3" aria-hidden />
                            </button>
                          </Badge>
                        ))}
                      </div>
                      <FieldHint>These places are saved to your new trip’s Ideas board when you create it.</FieldHint>
                    </div>
                  ) : null}

                  {createTrip.error ? (
                    <InlineAlert tone="error" title="Couldn’t create the trip">
                      {createTrip.error}
                    </InlineAlert>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3 border-t-2 border-dashed border-line/20 pt-5">
                    <Button type="submit" size="lg" disabled={isBusy || !online}>
                      {isBusy ? <Spinner className="size-4" /> : <Plus aria-hidden />}
                      {savingPlaces
                        ? `Saving ${selectedPlaces.length} places…`
                        : createTrip.pending
                          ? "Creating trip…"
                          : selectedPlaces.length > 0
                            ? `Create trip with ${selectedPlaces.length} ${selectedPlaces.length === 1 ? "place" : "places"}`
                            : "Create trip"}
                    </Button>
                    <Button asChild variant="ghost">
                      <Link href="/trips">Cancel</Link>
                    </Button>
                  </div>
                </form>
              </Card>

              <aside className="hidden lg:sticky lg:top-24 lg:block" aria-label="Trip preview">
                <p className="mb-2 font-mono text-xs text-muted-foreground">Live preview</p>
                <div className="overflow-hidden rounded-2xl border border-line/80 bg-card shadow-lg">
                  <div
                    className={cn(
                      "relative overflow-hidden border-b border-line/60 px-5 pb-5 pt-4",
                      activeCover.bg,
                      activeCover.fg,
                    )}
                  >
                    <div aria-hidden className="halftone-soft absolute inset-0 opacity-25" />
                    <div className="relative">
                      <p className="font-mono text-[11px] font-medium opacity-80">
                        {datesValid ? formatDateRange(startDate, endDate) : "Pick your dates"}
                      </p>
                      <h2 className="mt-1.5 font-sans text-2xl font-bold leading-tight tracking-tight text-balance">
                        {name.trim() || "Your next India trip"}
                      </h2>
                      <p className="mt-2 flex items-center gap-1.5 text-sm font-medium">
                        <MapPin className="size-4 shrink-0" aria-hidden /> {previewDestination}
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3 p-5 text-sm">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden />
                      <span>
                        {dayCount ? `${dayCount} ${dayCount === 1 ? "day" : "days"}` : "Dates not set yet"} · IST
                      </span>
                    </div>
                    <dl className="grid grid-cols-3 gap-2.5 border-t border-line/40 pt-3">
                      <div>
                        <dt className="font-mono text-[11px] text-muted-foreground">Currency</dt>
                        <dd className="mt-0.5 font-semibold">
                          {selectedCurrency ? `${selectedCurrency.code} (${selectedCurrency.symbol})` : currency}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[11px] text-muted-foreground">Plan B</dt>
                        <dd className="mt-0.5 font-semibold">{Math.round(approvalThreshold * 100)}%</dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[11px] text-muted-foreground">Places</dt>
                        <dd className="mt-0.5 font-semibold">{selectedPlaces.length}</dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </aside>
            </div>

            <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
              <DialogContent className="gap-4 sm:max-w-sm lg:hidden">
                <DialogHeader>
                  <DialogTitle>Live card preview</DialogTitle>
                </DialogHeader>
                <div className="overflow-hidden rounded-2xl border border-line/80 bg-card shadow-sm">
                  <div
                    className={cn(
                      "relative overflow-hidden border-b border-line/60 px-5 pb-5 pt-4",
                      activeCover.bg,
                      activeCover.fg,
                    )}
                  >
                    <div aria-hidden className="halftone-soft absolute inset-0 opacity-25" />
                    <div className="relative">
                      <p className="font-mono text-[11px] font-medium opacity-80">
                        {datesValid ? formatDateRange(startDate, endDate) : "Pick your dates"}
                      </p>
                      <h2 className="mt-1.5 font-sans text-2xl font-bold leading-tight tracking-tight text-balance">
                        {name.trim() || "Your next India trip"}
                      </h2>
                      <p className="mt-2 flex items-center gap-1.5 text-sm font-medium">
                        <MapPin className="size-4 shrink-0" aria-hidden /> {previewDestination}
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3 p-5 text-sm">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden />
                      <span>
                        {dayCount ? `${dayCount} ${dayCount === 1 ? "day" : "days"}` : "Dates not set yet"} · IST
                      </span>
                    </div>
                    <dl className="grid grid-cols-3 gap-2.5 border-t border-line/40 pt-3">
                      <div>
                        <dt className="font-mono text-[11px] text-muted-foreground">Currency</dt>
                        <dd className="mt-0.5 font-semibold">
                          {selectedCurrency ? `${selectedCurrency.code} (${selectedCurrency.symbol})` : currency}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[11px] text-muted-foreground">Plan B</dt>
                        <dd className="mt-0.5 font-semibold">{Math.round(approvalThreshold * 100)}%</dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[11px] text-muted-foreground">Places</dt>
                        <dd className="mt-0.5 font-semibold">{selectedPlaces.length}</dd>
                      </div>
                    </dl>
                  </div>
                </div>
                <Button type="button" variant="outline" className="w-full" onClick={() => setPreviewOpen(false)}>
                  Keep editing
                </Button>
              </DialogContent>
            </Dialog>

            <section className="border-t-2 border-dashed border-line/25 pt-8" aria-label="Explore places in selected city">
              <PlacesExplorer
                city={activeCityBoundary}
                stateName={selectedState?.name ?? ""}
                selectedPlaces={selectedPlaces}
                onTogglePlace={handleTogglePlace}
                actionLabel="Save"
                selectedLabel="Saved"
                online={online}
              />
            </section>
          </div>
        )}
      </main>
      <CityBookDialog
        open={cityBookOpen}
        onOpenChange={setCityBookOpen}
        city={activeCityName || "Chennai"}
        state={selectedState?.name || "Tamil Nadu"}
        lat={activeCityBoundary?.lat ?? presetCity?.lat ?? null}
        lng={activeCityBoundary?.lng ?? presetCity?.lng ?? null}
        addedNames={new Set(selectedPlaces.map((p) => p.name.toLowerCase()))}
        onAddPlace={(payload: CityBookAddPayload) => {
          const fakeId = `book-${payload.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
          setSelectedPlaces((prev) => {
            if (prev.some((p) => p.name.toLowerCase() === payload.name.toLowerCase())) return prev;
            return [
              ...prev,
              {
                id: fakeId,
                name: payload.name,
                category: payload.category,
                rawCategories: [],
                address: payload.address,
                subtitle: `${activeCityName || "City Book"} landmark`,
                lat: payload.lat ?? activeCityBoundary?.lat ?? 13.0827,
                lng: payload.lng ?? activeCityBoundary?.lng ?? 80.2707,
                indoor: false,
                website: payload.externalUrl,
              },
            ];
          });
          toast.success(`Added ${payload.name} to your new trip`);
        }}
      />
    </div>
  );
}

function NewTripSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Checking sign-in status…</span>
      <Skeleton className="h-10 w-56" />
      <div className="grid gap-6 lg:grid-cols-[1.25fr_0.75fr]">
        <Skeleton className="h-[28rem] rounded-2xl" />
        <Skeleton className="h-60 rounded-2xl" />
      </div>
    </div>
  );
}
