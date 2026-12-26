/**
 * Unified Trip Group Chat store:
 * - Uses Supabase Postgres + Realtime + Storage when configured and migration 0013 is applied.
 * - Falls back seamlessly to localStorage + BroadcastChannel in sample mode (or before 0013 runs).
 * - Maintains an offline outbox queue so unsent messages can be retried automatically or manually.
 */

import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export type ChatMessageKind = "text" | "announcement" | "photo";

export interface ChatReaction {
  messageId: string;
  userId: string;
  emoji: string;
}

export interface ChatMessage {
  id: string;
  tripId: string;
  senderId: string;
  body: string;
  kind: ChatMessageKind;
  replyToId: string | null;
  photoUrl: string | null;
  pinned: boolean;
  pinnedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  /** Local-only flag for messages queued while offline */
  pending?: boolean;
  failed?: boolean;
}

export interface ChatSettings {
  tripId: string;
  enabled: boolean;
  adminOnly: boolean;
}

export interface ChatReadState {
  muted: boolean;
  lastReadAt: string;
}

export const CHAT_EMOJIS = ["👍", "❤️", "😂", "🔥", "🎉"] as const;
const PAGE_SIZE = 30;

function localKey(tripId: string, suffix: string): string {
  return `quorum-chat-v1:${tripId}:${suffix}`;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, val: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
  } catch {
    /* ignore storage errors */
  }
}

function broadcast(tripId: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("quorum-chat-updated", { detail: { tripId } }));
  try {
    const bc = new BroadcastChannel(`quorum-chat-${tripId}`);
    bc.postMessage({ updated: true });
    bc.close();
  } catch {
    /* BroadcastChannel optional */
  }
}

function isTableMissing(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "PGRST205" ||
    err.code === "42P01" ||
    /does not exist|schema cache/i.test(err.message ?? "")
  );
}

export function getChatReadState(tripId: string, userId: string): ChatReadState {
  return readJson<ChatReadState>(localKey(tripId, `read:${userId}`), {
    muted: false,
    lastReadAt: "1970-01-01T00:00:00.000Z",
  });
}

export function setChatReadState(tripId: string, userId: string, patch: Partial<ChatReadState>): ChatReadState {
  const next = { ...getChatReadState(tripId, userId), ...patch };
  writeJson(localKey(tripId, `read:${userId}`), next);
  broadcast(tripId);
  return next;
}

export function getChatOutbox(tripId: string): ChatMessage[] {
  return readJson<ChatMessage[]>(localKey(tripId, "outbox"), []);
}

export function setChatOutbox(tripId: string, items: ChatMessage[]): void {
  writeJson(localKey(tripId, "outbox"), items);
  broadcast(tripId);
}

export async function loadChatSnapshot(opts: {
  tripId: string;
  isSample: boolean;
  userId: string;
  limit?: number;
}): Promise<{
  mode: "supabase" | "local";
  settings: ChatSettings;
  messages: ChatMessage[];
  reactions: ChatReaction[];
  hasMore: boolean;
  pinned: ChatMessage[];
  unreadCount: number;
}> {
  const limit = opts.limit ?? PAGE_SIZE;
  const read = getChatReadState(opts.tripId, opts.userId);
  const outbox = getChatOutbox(opts.tripId);

  if (!opts.isSample && isSupabaseConfigured()) {
    try {
      const supabase = createSupabaseBrowserClient();
      const [settingsRes, msgsRes, reactRes, pinnedRes] = await Promise.all([
        supabase.from("trip_chat_settings").select("*").eq("trip_id", opts.tripId).maybeSingle(),
        supabase
          .from("trip_chat_messages")
          .select("*")
          .eq("trip_id", opts.tripId)
          .order("created_at", { ascending: false })
          .limit(limit + 1),
        supabase.from("trip_chat_reactions").select("*").eq("trip_id", opts.tripId),
        supabase
          .from("trip_chat_messages")
          .select("*")
          .eq("trip_id", opts.tripId)
          .eq("pinned", true)
          .is("deleted_at", null)
          .order("pinned_at", { ascending: false })
          .limit(3),
      ]);

      if (!isTableMissing(msgsRes.error) && !msgsRes.error) {
        const rawMsgs = (msgsRes.data ?? []) as Array<Record<string, unknown>>;
        const hasMore = rawMsgs.length > limit;
        const page = rawMsgs.slice(0, limit).reverse();
        const mapRow = (r: Record<string, unknown>): ChatMessage => ({
          id: String(r.id),
          tripId: String(r.trip_id),
          senderId: String(r.sender_id),
          body: String(r.body ?? ""),
          kind: (r.kind as ChatMessageKind) ?? "text",
          replyToId: typeof r.reply_to_id === "string" ? r.reply_to_id : null,
          photoUrl: typeof r.photo_path === "string" ? r.photo_path : null,
          pinned: Boolean(r.pinned),
          pinnedAt: typeof r.pinned_at === "string" ? r.pinned_at : null,
          deletedAt: typeof r.deleted_at === "string" ? r.deleted_at : null,
          createdAt: String(r.created_at),
        });
        const messages = page.map(mapRow);
        const pinned = ((pinnedRes.data ?? []) as Array<Record<string, unknown>>).map(mapRow);
        const reactions: ChatReaction[] = ((reactRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
          messageId: String(r.message_id),
          userId: String(r.user_id),
          emoji: String(r.emoji),
        }));
        const sr = settingsRes.data as Record<string, unknown> | null;
        const settings: ChatSettings = {
          tripId: opts.tripId,
          enabled: sr ? Boolean(sr.enabled) : true,
          adminOnly: sr ? Boolean(sr.admin_only) : false,
        };
        const unreadCount = read.muted
          ? 0
          : messages.filter(
              (m) => !m.deletedAt && m.senderId !== opts.userId && m.createdAt > read.lastReadAt,
            ).length;

        return {
          mode: "supabase",
          settings,
          messages: [...messages, ...outbox],
          reactions,
          hasMore,
          pinned,
          unreadCount,
        };
      }
    } catch {
      /* fall through to local store */
    }
  }

  // Local / sample / pre-migration fallback
  const allMsgs = readJson<ChatMessage[]>(localKey(opts.tripId, "messages"), []);
  const reactions = readJson<ChatReaction[]>(localKey(opts.tripId, "reactions"), []);
  const settings = readJson<ChatSettings>(localKey(opts.tripId, "settings"), {
    tripId: opts.tripId,
    enabled: true,
    adminOnly: false,
  });
  const hasMore = allMsgs.length > limit;
  const page = allMsgs.slice(-limit);
  const pinned = allMsgs.filter((m) => m.pinned && !m.deletedAt).slice(-3).reverse();
  const unreadCount = read.muted
    ? 0
    : allMsgs.filter(
        (m) => !m.deletedAt && m.senderId !== opts.userId && m.createdAt > read.lastReadAt,
      ).length;

  return {
    mode: "local",
    settings,
    messages: [...page, ...outbox],
    reactions,
    hasMore,
    pinned,
    unreadCount,
  };
}

export async function sendChatMessage(opts: {
  tripId: string;
  mode: "supabase" | "local";
  senderId: string;
  body: string;
  kind?: ChatMessageKind;
  replyToId?: string | null;
  photoDataUrl?: string | null;
}): Promise<ChatMessage> {
  const kind = opts.kind ?? (opts.photoDataUrl ? "photo" : "text");
  const now = new Date().toISOString();
  const tempMsg: ChatMessage = {
    id: `msg-${crypto.randomUUID()}`,
    tripId: opts.tripId,
    senderId: opts.senderId,
    body: opts.body.trim(),
    kind,
    replyToId: opts.replyToId ?? null,
    photoUrl: opts.photoDataUrl ?? null,
    pinned: false,
    pinnedAt: null,
    deletedAt: null,
    createdAt: now,
  };

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    setChatOutbox(opts.tripId, [...getChatOutbox(opts.tripId), { ...tempMsg, pending: true, failed: true }]);
    throw new Error("Offline — saved to retry queue.");
  }

  if (opts.mode === "supabase" && isSupabaseConfigured()) {
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase
        .from("trip_chat_messages")
        .insert({
          trip_id: opts.tripId,
          sender_id: opts.senderId,
          body: tempMsg.body,
          kind,
          reply_to_id: tempMsg.replyToId,
          photo_path: tempMsg.photoUrl,
        })
        .select("*")
        .single();
      if (error || !data) throw new Error(error?.message ?? "Couldn’t send message.");
      broadcast(opts.tripId);
      return { ...tempMsg, id: String((data as Record<string, unknown>).id) };
    } catch (err) {
      setChatOutbox(opts.tripId, [...getChatOutbox(opts.tripId), { ...tempMsg, pending: true, failed: true }]);
      throw err;
    }
  }

  const all = readJson<ChatMessage[]>(localKey(opts.tripId, "messages"), []);
  writeJson(localKey(opts.tripId, "messages"), [...all, tempMsg]);
  broadcast(opts.tripId);
  return tempMsg;
}

export async function toggleChatReaction(opts: {
  tripId: string;
  mode: "supabase" | "local";
  messageId: string;
  userId: string;
  emoji: string;
  currentlyMine: boolean;
}): Promise<void> {
  if (opts.mode === "supabase" && isSupabaseConfigured()) {
    const supabase = createSupabaseBrowserClient();
    if (opts.currentlyMine) {
      await supabase
        .from("trip_chat_reactions")
        .delete()
        .eq("message_id", opts.messageId)
        .eq("user_id", opts.userId)
        .eq("emoji", opts.emoji);
    } else {
      await supabase.from("trip_chat_reactions").insert({
        message_id: opts.messageId,
        trip_id: opts.tripId,
        user_id: opts.userId,
        emoji: opts.emoji,
      });
    }
    broadcast(opts.tripId);
    return;
  }

  const all = readJson<ChatReaction[]>(localKey(opts.tripId, "reactions"), []);
  const next = opts.currentlyMine
    ? all.filter((r) => !(r.messageId === opts.messageId && r.userId === opts.userId && r.emoji === opts.emoji))
    : [...all, { messageId: opts.messageId, userId: opts.userId, emoji: opts.emoji }];
  writeJson(localKey(opts.tripId, "reactions"), next);
  broadcast(opts.tripId);
}

export async function togglePinChatMessage(opts: {
  tripId: string;
  mode: "supabase" | "local";
  messageId: string;
  pinned: boolean;
}): Promise<void> {
  if (opts.mode === "supabase" && isSupabaseConfigured()) {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase
      .from("trip_chat_messages")
      .update({ pinned: opts.pinned, pinned_at: opts.pinned ? new Date().toISOString() : null })
      .eq("id", opts.messageId);
    if (error) throw new Error(error.message);
    broadcast(opts.tripId);
    return;
  }

  const all = readJson<ChatMessage[]>(localKey(opts.tripId, "messages"), []);
  if (opts.pinned) {
    const count = all.filter((m) => m.pinned && !m.deletedAt && m.id !== opts.messageId).length;
    if (count >= 3) throw new Error("You can pin up to 3 messages per trip. Unpin one first.");
  }
  const next = all.map((m) =>
    m.id === opts.messageId
      ? { ...m, pinned: opts.pinned, pinnedAt: opts.pinned ? new Date().toISOString() : null }
      : m,
  );
  writeJson(localKey(opts.tripId, "messages"), next);
  broadcast(opts.tripId);
}

export async function deleteChatMessage(opts: {
  tripId: string;
  mode: "supabase" | "local";
  messageId: string;
  userId: string;
}): Promise<void> {
  if (opts.mode === "supabase" && isSupabaseConfigured()) {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase
      .from("trip_chat_messages")
      .update({ deleted_at: new Date().toISOString(), deleted_by: opts.userId, body: "", photo_path: null, pinned: false })
      .eq("id", opts.messageId);
    if (error) throw new Error(error.message);
    broadcast(opts.tripId);
    return;
  }

  const all = readJson<ChatMessage[]>(localKey(opts.tripId, "messages"), []);
  const next = all.map((m) =>
    m.id === opts.messageId
      ? { ...m, deletedAt: new Date().toISOString(), body: "", photoUrl: null, pinned: false }
      : m,
  );
  writeJson(localKey(opts.tripId, "messages"), next);
  broadcast(opts.tripId);
}

export async function updateChatSettings(opts: {
  tripId: string;
  mode: "supabase" | "local";
  userId: string;
  patch: Partial<Pick<ChatSettings, "enabled" | "adminOnly">>;
}): Promise<void> {
  if (opts.mode === "supabase" && isSupabaseConfigured()) {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.from("trip_chat_settings").upsert(
      {
        trip_id: opts.tripId,
        ...opts.patch,
        updated_by: opts.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "trip_id" },
    );
    if (error) throw new Error(error.message);
    broadcast(opts.tripId);
    return;
  }

  const cur = readJson<ChatSettings>(localKey(opts.tripId, "settings"), {
    tripId: opts.tripId,
    enabled: true,
    adminOnly: false,
  });
  writeJson(localKey(opts.tripId, "settings"), { ...cur, ...opts.patch });
  broadcast(opts.tripId);
}
