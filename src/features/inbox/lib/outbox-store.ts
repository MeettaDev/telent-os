import type { StreamChat } from "stream-chat";
import { sendVerdict, type OutboxEntry } from "./messages";

const EMPTY: OutboxEntry[] = [];

/** Unconfirmed messages per channel id, kept above the open conversation so a thread switch loses none. */
export function createOutboxStore() {
  const boxes = new Map<string, OutboxEntry[]>();
  const listeners = new Set<() => void>();
  return {
    get: (channelId: string) => boxes.get(channelId) ?? EMPTY,
    set(channelId: string, next: OutboxEntry[]) {
      boxes.set(channelId, next.length ? next : EMPTY);
      for (const listener of listeners) listener();
    },
    channelIds: () => [...boxes.keys()].filter((id) => (boxes.get(id)?.length ?? 0) > 0),
    clear() {
      boxes.clear();
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
export type OutboxStore = ReturnType<typeof createOutboxStore>;

/**
 * Sends one channel's waiting messages without an open conversation (same ids as the open one, so a
 * duplicate answers "already exists" and counts as Sent). Stops quietly while offline.
 */
export async function flushOutbox(client: StreamChat, store: OutboxStore, channelId: string) {
  const isOffline = () => client.networkConnection.isOnline === false;
  for (const entry of [...store.get(channelId)]) {
    if (entry.failed) continue;
    if (isOffline()) return;
    const change = (map: (e: OutboxEntry) => OutboxEntry | null) =>
      store.set(
        channelId,
        store.get(channelId).flatMap((e) => (e.id === entry.id ? (map(e) ?? []) : [e])),
      );
    try {
      await client.channel("student_chat", channelId).sendMessage({
        message: {
          id: entry.id,
          text: entry.text,
          ...(entry.quotedId ? { quoted_message_id: entry.quotedId } : {}),
        },
      });
      change(() => null);
    } catch (error) {
      const verdict = sendVerdict(error, isOffline());
      if (verdict === "sent") change(() => null);
      else if (verdict === "wait") return;
      else change((e) => ({ ...e, failed: true }));
    }
  }
}
