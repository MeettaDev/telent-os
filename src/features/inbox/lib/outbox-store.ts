import type { Channel, MessageResponse, StreamChat } from "stream-chat";
import { isUploadRefused, sendVerdict, type OutboxEntry, type OutboxFile } from "./messages";
import { uploadAttachment } from "./stream-upload";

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
    /** Changes one file of an unsent message (progress, uploaded); nothing when it is gone. */
    patchFile(channelId: string, entryId: string, fileId: string, patch: Partial<OutboxFile>) {
      const box = boxes.get(channelId);
      if (!box?.some((e) => e.id === entryId)) return;
      this.set(
        channelId,
        box.map((e) =>
          e.id === entryId ? { ...e, files: e.files?.map((f) => (f.id === fileId ? { ...f, ...patch } : f)) } : e,
        ),
      );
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

const uploads = new Map<string, AbortController>();

/** Stops the uploads of an unsent message (the staff member removed it). */
export function cancelOutboxEntry(entryId: string) {
  uploads.get(entryId)?.abort();
  uploads.delete(entryId);
}

/**
 * Uploads the files that are not uploaded yet (all at once, each with its own progress), then sends
 * the one message with the same id; a Retry only uploads what is missing.
 */
export async function sendOutboxEntry(
  channel: Channel,
  store: OutboxStore,
  channelId: string,
  entry: OutboxEntry,
): ReturnType<Channel["sendMessage"]> {
  const pending = (entry.files ?? []).filter((f) => !f.uploaded);
  if (pending.length > 0) {
    const controller = new AbortController();
    uploads.set(entry.id, controller);
    try {
      await Promise.all(
        pending.map(async (file) => {
          try {
            const uploaded = await uploadAttachment(
              channel,
              file.file,
              (progress) => store.patchFile(channelId, entry.id, file.id, { progress }),
              controller.signal,
            );
            store.patchFile(channelId, entry.id, file.id, { uploaded, progress: 1 });
          } catch (error) {
            if (isUploadRefused(error)) store.patchFile(channelId, entry.id, file.id, { refused: true });
            controller.abort(); // one failure stops the rest; finished uploads are kept
            throw error;
          }
        }),
      );
    } finally {
      uploads.delete(entry.id);
    }
  }
  const files = store.get(channelId).find((e) => e.id === entry.id)?.files ?? entry.files ?? [];
  const attachments = files.flatMap((f) => (f.uploaded ? [f.uploaded] : []));
  return channel.sendMessage({
    message: {
      id: entry.id,
      text: entry.text,
      ...(attachments.length ? { attachments } : {}),
      ...(entry.quotedId ? { quoted_message_id: entry.quotedId } : {}),
    },
  });
}

/**
 * Sends one channel's waiting messages without an open conversation (same ids as the open one, so a
 * duplicate answers "already exists" and counts as Sent). Stops quietly while offline. A message
 * removed from the store meanwhile (Cancel) is never marked failed.
 */
export async function flushOutbox(
  client: StreamChat,
  store: OutboxStore,
  channelId: string,
  /** Called with each message Stream confirmed (an open conversation shows it at once). */
  onSent?: (message: MessageResponse) => void,
) {
  const isOffline = () => client.networkConnection.isOnline === false;
  for (const entry of [...store.get(channelId)]) {
    if (entry.failed) continue;
    const change = (map: (e: OutboxEntry) => OutboxEntry | null) =>
      store.set(
        channelId,
        store.get(channelId).flatMap((e) => (e.id === entry.id ? (map(e) ?? []) : [e])),
      );
    if (isOffline()) {
      // Text waits for the network; files never go out by themselves.
      if (!entry.files?.length) return;
      change((e) => ({ ...e, failed: true }));
      continue;
    }
    try {
      const response = await sendOutboxEntry(client.channel("student_chat", channelId), store, channelId, entry);
      onSent?.(response.message);
      change(() => null);
    } catch (error) {
      const verdict = sendVerdict(error, isOffline());
      if (verdict === "sent") change(() => null);
      else if (verdict === "wait" && !entry.files?.length) return;
      else change((e) => ({ ...e, failed: true }));
    }
  }
}
