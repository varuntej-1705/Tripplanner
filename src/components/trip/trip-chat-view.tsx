"use client";

import * as React from "react";
import {
  BellOff,
  BellRing,
  ImagePlus,
  Megaphone,
  MessageCircle,
  Pin,
  PinOff,
  Reply,
  RotateCw,
  Send,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useTrip } from "@/components/trip/trip-context";
import { Avatar, Switch } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  CHAT_EMOJIS,
  deleteChatMessage,
  getChatOutbox,
  getChatReadState,
  loadChatSnapshot,
  sendChatMessage,
  setChatOutbox,
  setChatReadState,
  toggleChatReaction,
  togglePinChatMessage,
  updateChatSettings,
  type ChatMessage,
  type ChatReaction,
  type ChatSettings,
} from "@/lib/chat-store";
import { formatInstantTime } from "@/lib/domain/time";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { cn } from "@/lib/utils";

async function fileToCompactDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Couldn’t read image."));
      i.src = url;
    });
    const maxDim = 768;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.78);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function TripChatView() {
  const { bundle, tripId, me, isOwner, profileOf } = useTrip();
  const { trip } = bundle;

  const [mode, setMode] = React.useState<"supabase" | "local">("local");
  const [settings, setSettings] = React.useState<ChatSettings>({ tripId, enabled: true, adminOnly: false });
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [reactions, setReactions] = React.useState<ChatReaction[]>([]);
  const [pinned, setPinned] = React.useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = React.useState(false);
  const [limit, setLimit] = React.useState(30);
  const [muted, setMuted] = React.useState(false);

  const [draft, setDraft] = React.useState("");
  const [replyTo, setReplyTo] = React.useState<ChatMessage | null>(null);
  const [asAnnouncement, setAsAnnouncement] = React.useState(false);
  const [showAdmin, setShowAdmin] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const bottomRef = React.useRef<HTMLDivElement | null>(null);

  const refresh = React.useCallback(async () => {
    const snap = await loadChatSnapshot({ tripId, isSample: bundle.isSample, userId: me.id, limit });
    setMode(snap.mode);
    setSettings(snap.settings);
    setMessages(snap.messages);
    setReactions(snap.reactions);
    setHasMore(snap.hasMore);
    setPinned(snap.pinned);
    setMuted(getChatReadState(tripId, me.id).muted);
    setChatReadState(tripId, me.id, { lastReadAt: new Date().toISOString() });
  }, [tripId, bundle.isSample, me.id, limit]);

  React.useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0);
    const onLocal = () => void refresh();
    window.addEventListener("quorum-chat-updated", onLocal);

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(`quorum-chat-${tripId}`);
      bc.onmessage = onLocal;
    } catch {
      bc = null;
    }

    let supaChannel: ReturnType<ReturnType<typeof createSupabaseBrowserClient>["channel"]> | null = null;
    if (!bundle.isSample && isSupabaseConfigured()) {
      try {
        const supabase = createSupabaseBrowserClient();
        supaChannel = supabase
          .channel(`trip-chat-${tripId}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "trip_chat_messages", filter: `trip_id=eq.${tripId}` }, onLocal)
          .on("postgres_changes", { event: "*", schema: "public", table: "trip_chat_reactions", filter: `trip_id=eq.${tripId}` }, onLocal)
          .on("postgres_changes", { event: "*", schema: "public", table: "trip_chat_settings", filter: `trip_id=eq.${tripId}` }, onLocal)
          .subscribe();
      } catch {
        supaChannel = null;
      }
    }

    const onOnline = async () => {
      const queued = getChatOutbox(tripId);
      if (queued.length === 0) return;
      const remaining: ChatMessage[] = [];
      for (const q of queued) {
        try {
          await sendChatMessage({
            tripId,
            mode,
            senderId: q.senderId,
            body: q.body,
            kind: q.kind,
            replyToId: q.replyToId,
            photoDataUrl: q.photoUrl,
          });
        } catch {
          remaining.push(q);
        }
      }
      setChatOutbox(tripId, remaining);
      void refresh();
    };
    window.addEventListener("online", onOnline);

    return () => {
      window.clearTimeout(initial);
      window.removeEventListener("quorum-chat-updated", onLocal);
      window.removeEventListener("online", onOnline);
      bc?.close();
      if (supaChannel) {
        try {
          void createSupabaseBrowserClient().removeChannel(supaChannel);
        } catch {
          /* ignore */
        }
      }
    };
  }, [tripId, bundle.isSample, refresh, mode]);

  const canPost = isOwner || (settings.enabled && !settings.adminOnly);

  const handleSend = async (e?: React.FormEvent, photoDataUrl?: string) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text && !photoDataUrl) return;
    if (!canPost) {
      toast.error(settings.enabled ? "Only admins can post right now." : "Chat is turned off.");
      return;
    }
    setSending(true);
    try {
      await sendChatMessage({
        tripId,
        mode,
        senderId: me.id,
        body: text,
        kind: photoDataUrl ? "photo" : asAnnouncement && isOwner ? "announcement" : "text",
        replyToId: replyTo?.id ?? null,
        photoDataUrl: photoDataUrl ?? null,
      });
      setDraft("");
      setReplyTo(null);
      setAsAnnouncement(false);
      await refresh();
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Message queued for retry.");
      await refresh();
    } finally {
      setSending(false);
    }
  };

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await fileToCompactDataUrl(file);
      await handleSend(undefined, dataUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn’t attach photo.");
    }
  };

  const retryOutboxItem = async (msg: ChatMessage) => {
    const rest = getChatOutbox(tripId).filter((x) => x.id !== msg.id);
    setChatOutbox(tripId, rest);
    try {
      await sendChatMessage({
        tripId,
        mode,
        senderId: msg.senderId,
        body: msg.body,
        kind: msg.kind,
        replyToId: msg.replyToId,
        photoDataUrl: msg.photoUrl,
      });
      toast.success("Sent!");
    } catch {
      toast.error("Still offline — will retry automatically.");
    }
    void refresh();
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setChatReadState(tripId, me.id, { muted: next });
    toast.success(next ? "Chat muted" : "Chat unmuted");
  };

  const msgById = React.useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {/* Header bar */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="font-sans text-2xl font-semibold tracking-tight text-foreground">Trip chat</h1>
          <p className="font-mono text-xs text-muted-foreground">
            Private to members · {settings.enabled ? (settings.adminOnly ? "Admins only" : "Open") : "Paused"}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={toggleMute} aria-label={muted ? "Unmute chat" : "Mute chat"}>
            {muted ? <BellOff className="size-4" aria-hidden /> : <BellRing className="size-4" aria-hidden />}
          </Button>
          {isOwner ? (
            <Button type="button" variant={showAdmin ? "default" : "outline"} size="sm" onClick={() => setShowAdmin((v) => !v)}>
              <Shield className="size-4" aria-hidden /> Admin
            </Button>
          ) : null}
        </div>
      </div>

      {/* Admin moderation panel */}
      {isOwner && showAdmin ? (
        <Card className="space-y-3 border-primary/40 bg-primary/5 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium">Chat enabled</span>
            <Switch
              checked={settings.enabled}
              onCheckedChange={(enabled) => void updateChatSettings({ tripId, mode, userId: me.id, patch: { enabled } }).then(() => refresh())}
              aria-label="Enable trip chat"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium">Only admins can post</span>
            <Switch
              checked={settings.adminOnly}
              onCheckedChange={(adminOnly) => void updateChatSettings({ tripId, mode, userId: me.id, patch: { adminOnly } }).then(() => refresh())}
              aria-label="Only admins can post"
            />
          </div>
        </Card>
      ) : null}

      {/* Pinned messages (max 3 — also shown on Today) */}
      {pinned.length > 0 ? (
        <Card className="space-y-2 border-primary/35 bg-primary/5 p-3.5">
          <p className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-primary">
            <Pin className="size-3.5" aria-hidden /> Pinned ({pinned.length}/3)
          </p>
          <ul className="space-y-1.5">
            {pinned.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-2 text-xs">
                <span className="min-w-0 truncate text-foreground">
                  <strong>{profileOf(p.senderId).displayName.split(" ")[0]}:</strong> {p.body || "Photo"}
                </span>
                {isOwner ? (
                  <button
                    type="button"
                    onClick={() => void togglePinChatMessage({ tripId, mode, messageId: p.id, pinned: false }).then(() => refresh())}
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    Unpin
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {/* Messages list */}
      <Card padding="none" className="flex min-h-[380px] flex-col overflow-hidden">
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {hasMore ? (
            <div className="text-center">
              <Button type="button" variant="ghost" size="sm" onClick={() => setLimit((l) => l + 30)}>
                Load older messages
              </Button>
            </div>
          ) : null}

          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-center text-muted-foreground">
              <MessageCircle className="size-8 opacity-40" aria-hidden />
              <p className="text-sm font-medium text-foreground">Start the trip chat</p>
              <p className="text-xs">Coordinate pickup times, share photos, or pin key updates.</p>
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.senderId === me.id;
              const sender = profileOf(m.senderId);
              const parent = m.replyToId ? msgById.get(m.replyToId) : null;
              const msgReacts = reactions.filter((r) => r.messageId === m.id);
              const isAnnouncement = m.kind === "announcement";

              if (m.deletedAt) {
                return (
                  <p key={m.id} className="text-center font-mono text-[11px] italic text-muted-foreground">
                    Message removed
                  </p>
                );
              }

              return (
                <div key={m.id} className={cn("flex gap-2.5", mine && "flex-row-reverse")}>
                  <Avatar name={sender.displayName} tone={sender.accent} src={sender.avatarUrl} size="xs" className="mt-1 shrink-0" />
                  <div className={cn("max-w-[82%] space-y-1", mine && "items-end")}>
                    <div
                      className={cn(
                        "rounded-2xl border px-3.5 py-2.5 text-sm",
                        isAnnouncement
                          ? "border-primary/60 bg-primary/15 text-foreground"
                          : mine
                            ? "border-primary/30 bg-primary text-primary-foreground"
                            : "border-line/60 bg-muted/50 text-foreground",
                      )}
                    >
                      <div className="mb-1 flex items-center gap-2 font-mono text-[10px] opacity-80">
                        <span className="font-semibold">{sender.displayName.split(" ")[0]}</span>
                        {isAnnouncement ? <span className="inline-flex items-center gap-0.5"><Megaphone className="size-3" aria-hidden /> Announcement</span> : null}
                        <span>{formatInstantTime(m.createdAt, trip.timezone)}</span>
                      </div>

                      {parent ? (
                        <div className="mb-1.5 rounded-lg bg-black/10 px-2 py-1 text-[11px] opacity-85">
                          Replying to <strong>{profileOf(parent.senderId).displayName.split(" ")[0]}</strong>: {parent.body.slice(0, 60) || "Photo"}
                        </div>
                      ) : null}

                      {m.photoUrl ? (
                        <img src={m.photoUrl} alt="Shared chat photo" className="mb-1.5 max-h-56 w-full rounded-xl object-cover" />
                      ) : null}

                      {m.body ? <p className="whitespace-pre-wrap break-words leading-snug">{m.body}</p> : null}

                      {m.failed ? (
                        <button
                          type="button"
                          onClick={() => void retryOutboxItem(m)}
                          className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-black/20 px-2 py-0.5 font-mono text-[10px] font-medium"
                        >
                          <RotateCw className="size-3" aria-hidden /> Retry send
                        </button>
                      ) : null}
                    </div>

                    {/* Reactions & message actions */}
                    <div className={cn("flex flex-wrap items-center gap-1", mine && "justify-end")}>
                      {CHAT_EMOJIS.map((emoji) => {
                        const list = msgReacts.filter((r) => r.emoji === emoji);
                        const myReact = list.some((r) => r.userId === me.id);
                        if (list.length === 0 && !mine) {
                          return (
                            <button
                              key={emoji}
                              type="button"
                              aria-label={`React ${emoji}`}
                              onClick={() =>
                                void toggleChatReaction({
                                  tripId,
                                  mode,
                                  messageId: m.id,
                                  userId: me.id,
                                  emoji,
                                  currentlyMine: false,
                                }).then(() => refresh())
                              }
                              className="rounded-full px-1 text-[11px] opacity-40 hover:opacity-100"
                            >
                              {emoji}
                            </button>
                          );
                        }
                        if (list.length === 0) return null;
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() =>
                              void toggleChatReaction({
                                tripId,
                                mode,
                                messageId: m.id,
                                userId: me.id,
                                emoji,
                                currentlyMine: myReact,
                              }).then(() => refresh())
                            }
                            className={cn(
                              "inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 font-mono text-[10px]",
                              myReact ? "border-primary/60 bg-primary/15 text-foreground" : "border-line/60 bg-card text-muted-foreground",
                            )}
                          >
                            {emoji} {list.length}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-label="Reply"
                        onClick={() => setReplyTo(m)}
                        className="p-1 text-muted-foreground hover:text-foreground"
                      >
                        <Reply className="size-3.5" aria-hidden />
                      </button>
                      {isOwner ? (
                        <button
                          type="button"
                          aria-label={m.pinned ? "Unpin message" : "Pin message"}
                          onClick={() =>
                            void togglePinChatMessage({ tripId, mode, messageId: m.id, pinned: !m.pinned })
                              .then(() => refresh())
                              .catch((err) => toast.error(err instanceof Error ? err.message : "Couldn’t pin."))
                          }
                          className="p-1 text-muted-foreground hover:text-primary"
                        >
                          {m.pinned ? <PinOff className="size-3.5 text-primary" aria-hidden /> : <Pin className="size-3.5" aria-hidden />}
                        </button>
                      ) : null}
                      {mine || isOwner ? (
                        <button
                          type="button"
                          aria-label="Delete message"
                          onClick={() =>
                            void deleteChatMessage({ tripId, mode, messageId: m.id, userId: me.id }).then(() => refresh())
                          }
                          className="p-1 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Reply banner + Composer */}
        <div className="border-t border-line/60 bg-card p-3">
          {replyTo ? (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-1.5 text-xs">
              <span className="truncate">
                Replying to <strong>{profileOf(replyTo.senderId).displayName.split(" ")[0]}</strong>: {replyTo.body || "Photo"}
              </span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          ) : null}

          {!canPost ? (
            <p className="py-2 text-center text-xs text-muted-foreground">
              {settings.enabled ? "Only admins can post in this chat right now." : "Chat is disabled by the admin."}
            </p>
          ) : (
            <form onSubmit={(e) => void handleSend(e)} className="flex items-center gap-2">
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void handlePhoto(e)} />
              <Button type="button" variant="ghost" size="icon" aria-label="Attach photo" onClick={() => fileRef.current?.click()}>
                <ImagePlus className="size-4.5" aria-hidden />
              </Button>
              {isOwner ? (
                <Button
                  type="button"
                  variant={asAnnouncement ? "default" : "ghost"}
                  size="icon"
                  aria-label="Send as announcement"
                  aria-pressed={asAnnouncement}
                  onClick={() => setAsAnnouncement((v) => !v)}
                >
                  <Megaphone className="size-4" aria-hidden />
                </Button>
              ) : null}
              <Input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={asAnnouncement ? "Write an announcement…" : "Message the trip…"}
                className="h-10 flex-1 rounded-full text-sm"
                maxLength={800}
              />
              <Button type="submit" size="icon" disabled={sending || !draft.trim()} aria-label="Send message" className="rounded-full">
                <Send className="size-4" aria-hidden />
              </Button>
            </form>
          )}
        </div>
      </Card>
    </div>
  );
}
