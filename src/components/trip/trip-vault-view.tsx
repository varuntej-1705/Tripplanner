"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Lock,
  MapPin,
  Paperclip,
  Pencil,
  Plus,
  ShieldCheck,
  Ticket,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { BookingDialog } from "@/components/trip/vault/booking-dialog";
import { useTrip } from "@/components/trip/trip-context";
import { BookingIcon, SegmentedControl } from "@/components/trip/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/controls";
import { EmptyState, InlineAlert, Spinner } from "@/components/ui/feedback";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { canEditBooking } from "@/lib/domain/permissions";
import { formatInstant } from "@/lib/domain/time";
import { ALLOWED_BOOKING_FILE_TYPES, MAX_UPLOAD_BYTES } from "@/lib/data/backend";
import { BOOKING_KIND_LABELS, type Booking, type BookingFile } from "@/lib/data/types";
import { cn } from "@/lib/utils";

type VaultFilter = "all" | "group" | "private";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function bookingWhen(b: Booking, timezone: string): string | null {
  if (!b.startsAt && !b.endsAt) return null;
  const start = b.startsAt ? formatInstant(b.startsAt, timezone) : null;
  const end = b.endsAt ? formatInstant(b.endsAt, timezone) : null;
  if (start && end) return `${start} → ${end}`;
  return start ?? end;
}

function mapLink(b: Booking): string | null {
  if (typeof b.lat === "number" && typeof b.lng === "number") {
    return `https://www.openstreetmap.org/?mlat=${b.lat}&mlon=${b.lng}#map=16/${b.lat}/${b.lng}`;
  }
  if (b.address) return `https://www.openstreetmap.org/search?query=${encodeURIComponent(b.address)}`;
  return null;
}

function sortBookings(list: Booking[]): Booking[] {
  return [...list].sort((a, b) => {
    const ta = a.startsAt ? new Date(a.startsAt).getTime() : Number.POSITIVE_INFINITY;
    const tb = b.startsAt ? new Date(b.startsAt).getTime() : Number.POSITIVE_INFINITY;
    if (ta !== tb) return ta - tb;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function VaultView({ embedded = false }: { embedded?: boolean }) {
  const { bundle } = useTrip();
  const { trip, bookings, bookingFiles } = bundle;

  const [filter, setFilter] = React.useState<VaultFilter>("all");
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Booking | null>(null);

  const shared = React.useMemo(() => sortBookings(bookings.filter((b) => b.visibility === "group")), [bookings]);
  const priv = React.useMemo(() => sortBookings(bookings.filter((b) => b.visibility === "private")), [bookings]);
  const fileCount = bookingFiles.length;

  const openAdd = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const openEdit = (b: Booking) => {
    setEditing(b);
    setDialogOpen(true);
  };

  const visible = filter === "group" ? shared : filter === "private" ? priv : [...sortBookings(shared), ...sortBookings(priv)];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        {embedded ? (
          <p className="font-mono text-xs text-muted-foreground">
            {bookings.length} {bookings.length === 1 ? "booking" : "bookings"} · {fileCount} {fileCount === 1 ? "file" : "files"}
          </p>
        ) : (
          <div className="min-w-0">
            <h1 className="font-sans text-2xl font-semibold tracking-tight">Vault</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">Tickets, stays, and saved files</p>
          </div>
        )}
        <Button size={embedded ? "sm" : "default"} onClick={openAdd}>
          <Plus aria-hidden /> Add booking
        </Button>
      </div>

      {/* Summary strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex items-center gap-3 rounded-2xl border-2 border-line bg-card px-4 py-3 shadow-hard-xs">
          <span className="flex size-10 shrink-0 -rotate-2 items-center justify-center rounded-xl border-2 border-line bg-sky text-sky-foreground shadow-hard-xs">
            <Users className="size-5" aria-hidden />
          </span>
          <div>
            <p className="font-mono text-2xl font-semibold leading-none">{shared.length}</p>
            <p className="mt-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Shared with the group</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border-2 border-line bg-card px-4 py-3 shadow-hard-xs">
          <span className="flex size-10 shrink-0 rotate-1 items-center justify-center rounded-xl border-2 border-line bg-sun text-sun-foreground shadow-hard-xs">
            <Lock className="size-5" aria-hidden />
          </span>
          <div>
            <p className="font-mono text-2xl font-semibold leading-none">{priv.length}</p>
            <p className="mt-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Private to you</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border-2 border-line bg-card px-4 py-3 shadow-hard-xs">
          <span className="flex size-10 shrink-0 -rotate-1 items-center justify-center rounded-xl border-2 border-line bg-lime text-lime-foreground shadow-hard-xs">
            <Paperclip className="size-5" aria-hidden />
          </span>
          <div>
            <p className="font-mono text-2xl font-semibold leading-none">{fileCount}</p>
            <p className="mt-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Files attached</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<VaultFilter>
          ariaLabel="Filter bookings"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `All · ${bookings.length}` },
            { value: "group", label: `Shared · ${shared.length}` },
            { value: "private", label: `Private · ${priv.length}` },
          ]}
        />
        <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Times shown in {trip.destinationName.split(",")[0]} time
        </p>
      </div>

      {bookings.length === 0 ? (
        <EmptyState
          tone="dashed"
          icon={<Ticket aria-hidden />}
          title="The vault is empty"
          description="Add your first flight, hotel, restaurant or ticket. Shared bookings help the whole group; private ones stay visible only to you."
          action={
            <Button onClick={openAdd}>
              <Plus aria-hidden /> Add the first booking
            </Button>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          tone="dashed"
          icon={filter === "private" ? <Lock aria-hidden /> : <Users aria-hidden />}
          title={filter === "private" ? "No private bookings" : "No shared bookings yet"}
          description={
            filter === "private"
              ? "Private bookings are visible only to the person who added them — not even the trip owner or planners can see them."
              : "Share a flight, stay or booking with everyone in the trip so it shows up here."
          }
          action={
            <Button onClick={openAdd}>
              <Plus aria-hidden /> Add a booking
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-5 lg:grid-cols-2">
          {visible.map((b) => (
            <li key={b.id}>
              <BookingCard booking={b} onEdit={() => openEdit(b)} />
            </li>
          ))}
        </ul>
      )}

      <p className="flex items-start gap-2 rounded-xl border-2 border-dashed border-line/25 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          Private bookings and their files are filtered by the backend before they ever reach another member’s browser — owners and planners can’t see them. Confirmation codes stay on this page only and are never added to the schedule, expenses or recap.
        </span>
      </p>

      <BookingDialog open={dialogOpen} onOpenChange={setDialogOpen} booking={editing} />
    </div>
  );
}

/* ── Booking card ────────────────────────────────────────────────────────── */

function BookingCard({ booking, onEdit }: { booking: Booking; onEdit: () => void }) {
  const backend = useBackend();
  const { bundle, me, myRole, profileOf, tripId } = useTrip();
  const { trip, bookingFiles } = bundle;
  const files = bookingFiles.filter((f) => f.bookingId === booking.id);

  const [revealed, setRevealed] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [confirmFileId, setConfirmFileId] = React.useState<string | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const copyTimer = React.useRef<number | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const upload = useAction((bookingId: string, file: File) => backend.uploadBookingFile(bookingId, file), {
    success: "File attached to the booking",
  });
  const removeFile = useAction((fileId: string) => backend.deleteBookingFile(fileId), {
    success: "File removed",
    onSuccess: () => setConfirmFileId(null),
  });

  const editable = canEditBooking(booking, me.id, myRole);
  const isPrivate = booking.visibility === "private";
  const code = booking.confirmationCode;
  const when = bookingWhen(booking, trip.timezone);
  const link = mapLink(booking);
  const creator = profileOf(booking.createdBy);

  const copyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("Confirmation code copied");
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Couldn’t copy automatically — select the code and copy it manually.");
    }
  };

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFileError(null);
    if (!ALLOWED_BOOKING_FILE_TYPES.includes(file.type)) {
      setFileError("Attach a PDF, PNG, JPEG or WebP file.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setFileError("Files must be 10 MB or smaller.");
      return;
    }
    await upload.run(booking.id, file);
  };

  return (
    <article
      className={cn(
        "relative flex h-full flex-col overflow-hidden rounded-2xl border-2 border-line bg-card shadow-hard-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-hard",
        isPrivate && "bg-sun/15",
      )}
    >
      {/* Header */}
      <div className="flex items-start gap-3 border-b-2 border-dashed border-line/25 px-4 pb-3.5 pt-4 sm:px-5">
        <span className={cn("flex size-11 shrink-0 -rotate-2 items-center justify-center rounded-xl border-2 border-line shadow-hard-xs", isPrivate ? "bg-sun text-sun-foreground" : "bg-secondary text-secondary-foreground")}>
          <BookingIcon kind={booking.kind} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{BOOKING_KIND_LABELS[booking.kind]}</span>
            {isPrivate ? (
              <Badge variant="sun"><Lock className="size-3" aria-hidden /> Only you</Badge>
            ) : (
              <Badge variant="sky"><Users className="size-3" aria-hidden /> Shared</Badge>
            )}
          </div>
          <h2 className="mt-1 text-lg font-extrabold leading-tight tracking-tight">{booking.title}</h2>
          {booking.provider ? <p className="mt-0.5 text-sm text-muted-foreground">{booking.provider}</p> : null}
        </div>
        {editable ? (
          <Button type="button" size="iconSm" variant="ghost" aria-label={`Edit ${booking.title}`} onClick={onEdit}>
            <Pencil aria-hidden />
          </Button>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-3.5 px-4 py-4 sm:px-5">
        {/* When & where */}
        {when ? (
          <p className="flex items-start gap-2 text-sm">
            <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="font-semibold leading-snug">{when}</span>
          </p>
        ) : null}
        {booking.address || link ? (
          <p className="flex items-start gap-2 text-sm">
            <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 leading-snug">
              {booking.address ?? `${booking.lat?.toFixed(4)}, ${booking.lng?.toFixed(4)}`}
              {link ? (
                <a href={link} target="_blank" rel="noopener noreferrer" className="ml-1.5 inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-secondary underline underline-offset-2 hover:text-primary">
                  Map <ExternalLink className="size-3" aria-hidden />
                </a>
              ) : null}
            </span>
          </p>
        ) : null}

        {/* Confirmation code */}
        {code ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-line/40 bg-muted/30 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Confirmation code</p>
              <p className="mt-0.5 font-mono text-lg font-bold leading-none tracking-[0.12em]" aria-live="polite">
                {isPrivate && !revealed ? "••••••••" : code}
              </p>
            </div>
            {isPrivate ? (
              <Button
                type="button"
                size="iconSm"
                variant="outline"
                aria-label={revealed ? "Hide confirmation code" : "Reveal confirmation code"}
                aria-pressed={revealed}
                onClick={() => setRevealed((v) => !v)}
              >
                {revealed ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
              </Button>
            ) : null}
            <Button type="button" size="sm" variant={copied ? "lime" : "outline"} onClick={() => void copyCode()}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        ) : null}

        {booking.notes ? <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{booking.notes}</p> : null}

        {/* Files */}
        <div className="mt-auto space-y-2 border-t-2 border-dashed border-line/20 pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="eyebrow flex items-center gap-1.5 text-muted-foreground">
              <Paperclip className="size-3.5" aria-hidden /> Files {files.length > 0 ? `· ${files.length}` : ""}
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,image/png,image/jpeg,image/webp,application/pdf,image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label={`Attach a file to ${booking.title}`}
              onChange={(e) => void onPickFile(e)}
            />
            <Button type="button" size="sm" variant="ghost" disabled={upload.pending} onClick={() => fileInputRef.current?.click()}>
              {upload.pending ? <Spinner className="size-3.5" /> : <Upload aria-hidden />}
              {upload.pending ? "Uploading…" : "Attach file"}
            </Button>
          </div>

          {fileError ? <InlineAlert tone="error" title="That file can’t be attached">{fileError}</InlineAlert> : null}

          {files.length === 0 ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              No files yet. PDF, PNG, JPEG or WebP up to 10 MB — boarding passes, booking confirmations, screenshots.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {files.map((f) => (
                <li key={f.id}>
                  <VaultFileRow
                    file={f}
                    canRemove={f.uploadedBy === me.id || (booking.visibility === "group" && (booking.createdBy === me.id || myRole !== "member"))}
                    confirming={confirmFileId === f.id}
                    removing={removeFile.pending && confirmFileId === f.id}
                    onAskRemove={() => setConfirmFileId(f.id)}
                    onCancelRemove={() => setConfirmFileId(null)}
                    onConfirmRemove={() => void removeFile.run(f.id)}
                  />
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Avatar name={creator.displayName} tone={creator.accent} size="xs" />
              Added by {creator.displayName.split(" ")[0]}
              {booking.createdBy === me.id ? " (you)" : ""}
            </span>
            <Button asChild size="sm" variant="ghost">
              <a href={`/trips/${tripId}/today`}>See today’s plan</a>
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}

function VaultFileRow({
  file,
  canRemove,
  confirming,
  removing,
  onAskRemove,
  onCancelRemove,
  onConfirmRemove,
}: {
  file: BookingFile;
  canRemove: boolean;
  confirming: boolean;
  removing: boolean;
  onAskRemove: () => void;
  onCancelRemove: () => void;
  onConfirmRemove: () => void;
}) {
  const backend = useBackend();
  // `undefined` = still loading, `null` = unavailable, string = ready to show.
  const [url, setUrl] = React.useState<string | null | undefined>(undefined);
  const isImage = file.mimeType.startsWith("image/");

  React.useEffect(() => {
    let cancelled = false;
    void backend
      .getBookingFileUrl(file.id)
      .then((u) => {
        if (!cancelled) setUrl(u ?? null);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [backend, file.id]);

  const state = url === undefined ? "loading" : url === null ? "missing" : "ready";

  return (
    <div className="rounded-xl border-2 border-line/15 bg-muted/25 px-2.5 py-2">
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border-2 border-line/20 bg-card text-muted-foreground">
          {isImage && url ? (
                  <img src={url} alt="" className="size-full object-cover" />
          ) : (
            <FileText className="size-4" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold leading-tight">{file.fileName}</p>
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            {formatBytes(file.sizeBytes)} · {isImage ? "Image" : "PDF"}
          </p>
        </div>
        {state === "loading" ? (
          <Spinner className="size-4" />
        ) : state === "ready" && url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border-2 border-line bg-card px-2.5 text-xs font-bold text-foreground shadow-hard-xs transition-transform hover:-translate-y-px focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Open <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : (
          <span className="text-[11px] font-semibold text-destructive">Unavailable</span>
        )}
        {canRemove && !confirming ? (
          <Button type="button" size="iconXs" variant="ghost" aria-label={`Remove ${file.fileName}`} onClick={onAskRemove}>
            <Trash2 aria-hidden />
          </Button>
        ) : null}
      </div>
      {confirming ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t-2 border-dashed border-line/15 pt-2">
          <span className="text-xs font-semibold">Remove this file?</span>
          <Button type="button" size="sm" variant="destructive" disabled={removing} onClick={onConfirmRemove}>
            {removing ? <Spinner className="size-3.5" /> : <Trash2 aria-hidden />} Remove
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onCancelRemove}>
            Keep
          </Button>
        </div>
      ) : null}
    </div>
  );
}
