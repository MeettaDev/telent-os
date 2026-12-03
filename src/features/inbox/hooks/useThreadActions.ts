"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { MessageResponse, StreamChat } from "stream-chat";
import { useQueryClient } from "@tanstack/react-query";
import { useOutboxStore } from "@/providers/staff-chat-provider";
import { newMessageId } from "../lib/stream-client";
import { deleteStaffAttachmentMessage } from "../actions";
import { uploadsOf } from "../lib/attachment-rules";
import type { OutboxEntry, OutboxFile } from "../lib/messages";
import { cancelOutboxEntry, flushOutbox } from "../lib/outbox-store";
import { linkAt } from "../lib/fresh-link";
import { freshAttachments } from "../lib/stream-upload";
import { inboxKeys } from "../queries";
import { reactionTypeFor } from "../lib/reactions";

export const MAX_LENGTH = 1000;

/** Sending (Retry reuses the id), editing, deleting and reactions in one student's channel. */
export function useThreadActions(
  client: StreamChat | null,
  channelId: string,
  me: string,
  messages: MessageResponse[],
  addMessage: (message: MessageResponse) => void,
) {
  const store = useOutboxStore();
  const queryClient = useQueryClient();
  const refreshed = useRef(new Set<string>());
  const outbox = useSyncExternalStore(
    store.subscribe,
    () => store.get(channelId),
    () => store.get(channelId),
  );
  const [offline, setOffline] = useState(false);
  const flushing = useRef(false);
  const reactionQueue = useRef<Promise<void>>(Promise.resolve());

  // Reads and writes go to the provider's store, so a message survives a switch to another thread.
  const setBox = useCallback((next: OutboxEntry[]) => store.set(channelId, next), [store, channelId]);

  const flush = useCallback(async () => {
    if (!client || flushing.current) return;
    flushing.current = true;
    try {
      await flushOutbox(client, store, channelId, (message) => addMessage(message));
    } finally {
      flushing.current = false;
    }
  }, [client, channelId, store, addMessage]);

  useEffect(() => {
    if (!client) return;
    return client.networkConnection.state.subscribe((state) => {
      setOffline(state.isOnline === false);
      if (state.isOnline !== false) void flush();
    });
  }, [client, flush]);

  const send = useCallback(
    (text: string, quotedId?: string, files?: OutboxFile[]) => {
      const body = text.trim();
      if ((!body && !files?.length) || body.length > MAX_LENGTH || !me) return false;
      setBox([
        ...store.get(channelId),
        { id: newMessageId(me), text: body, quotedId, at: new Date(), failed: false, ...(files?.length ? { files } : {}) },
      ]);
      void flush();
      return true;
    },
    [me, channelId, store, flush, setBox],
  );

  const retry = useCallback(
    (id: string) => {
      // A refused file can never be sent: it has to be removed first.
      if (store.get(channelId).find((e) => e.id === id)?.files?.some((f) => f.refused)) return;
      setBox(store.get(channelId).map((e) => (e.id === id ? { ...e, failed: false } : e)));
      void flush();
    },
    [channelId, store, flush, setBox],
  );

  const edit = useCallback(
    async (id: string, text: string, hasAttachments = false): Promise<"ok" | "deleted" | "error"> => {
      const body = text.trim();
      // A caption may be cleared when the message has attachments; the partial update keeps them.
      if (!client || (!body && !hasAttachments) || body.length > MAX_LENGTH) return "error";
      try {
        const response = await client.updateMessagePartial({ id }, { set: { text: body } });
        if (response.message) addMessage(response.message);
        return "ok";
      } catch {
        // Deleted elsewhere? Re-read it so the bubble shows "Message deleted".
        try {
          const { message } = await client.getMessage({ id });
          if (message.type === "deleted") {
            addMessage(message);
            return "deleted";
          }
        } catch {
          // fall through
        }
        return messages.find((m) => m.id === id)?.type === "deleted" ? "deleted" : "error";
      }
    },
    [client, messages, addMessage],
  );

  /** Drops an unsent message (Cancel while uploading, or remove after a failure). */
  const discard = useCallback(
    (id: string) => {
      cancelOutboxEntry(id);
      setBox(store.get(channelId).filter((e) => e.id !== id));
    },
    [channelId, store, setBox],
  );

  /** Removes one file of an unsent message (a refused one); the message goes when nothing is left. */
  const dropFile = useCallback(
    (id: string, fileId: string) => {
      const entry = store.get(channelId).find((e) => e.id === id);
      const rest = entry?.files?.filter((f) => f.id !== fileId) ?? [];
      if (!entry) return;
      if (rest.length === 0 && !entry.text) return discard(id);
      setBox(store.get(channelId).map((e) => (e.id === id ? { ...e, files: rest } : e)));
    },
    [channelId, store, setBox, discard],
  );

  /** Re-reads a message for fresh image links, once per message while the thread is open. */
  const refreshLinks = useCallback(
    async (id: string) => {
      if (!client || refreshed.current.has(id)) return;
      refreshed.current.add(id);
      const current = messages.find((m) => m.id === id);
      if (!current) return;
      try {
        addMessage({ ...current, attachments: await freshAttachments(client, id) });
      } catch {
        // The links stay as they were; the next error may try again.
      }
    },
    [client, messages, addMessage],
  );

  /** A fresh link for one attachment (PDF tabs), or null. */
  const freshUrl = useCallback(
    async (id: string, index: number) => {
      if (!client) return null;
      return linkAt(await freshAttachments(client, id), index);
    },
    [client],
  );

  const remove = useCallback(
    async (id: string) => {
      if (!client) return false;
      const target = messages.find((m) => m.id === id);
      if (target && uploadsOf(target.attachments).length > 0) {
        // Files go with the message: the server soft-deletes it (the bubble stays "Message deleted").
        const result = await deleteStaffAttachmentMessage(id);
        if (!result.ok) return false; // including "notFound": the caller shows the error toast
        addMessage({ ...target, type: "deleted", attachments: [] });
        void queryClient.invalidateQueries({ queryKey: inboxKeys.threads() });
        return true;
      }
      try {
        const response = await client.deleteMessage({ id });
        if (response.message) addMessage(response.message);
        return true;
      } catch {
        return false;
      }
    },
    [client, messages, addMessage, queryClient],
  );

  const toggleReaction = useCallback(
    (id: string, emoji: string) => {
      const type = reactionTypeFor(emoji);
      if (!client || !type) return;
      // One at a time, so a quick double click cannot race itself.
      reactionQueue.current = reactionQueue.current.then(async () => {
        try {
          const { message } = await client.getMessage({ id });
          if (message.type === "deleted") return;
          if (message.own_reactions?.some((r) => r.type === type)) await client.deleteReaction({ id, type });
          else await client.sendReaction({ id }, { reaction: { type } });
        } catch {
          // Nothing changed; the chip keeps its last known state.
        }
      });
    },
    [client],
  );

  return { outbox, offline, send, retry, discard, edit, remove, dropFile, refreshLinks, freshUrl, toggleReaction };
}
