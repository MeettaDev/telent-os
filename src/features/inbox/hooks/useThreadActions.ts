"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Channel, MessageResponse, StreamChat } from "stream-chat";
import { useOutboxStore } from "@/providers/staff-chat-provider";
import { newMessageId } from "../lib/stream-client";
import { sendVerdict, type OutboxEntry } from "../lib/messages";
import { reactionTypeFor } from "../lib/reactions";

export const MAX_LENGTH = 1000;

/** Sending (Retry reuses the id), editing, deleting and reactions in one student's channel. */
export function useThreadActions(
  client: StreamChat | null,
  channel: Channel | null,
  channelId: string,
  me: string,
  messages: MessageResponse[],
  addMessage: (message: MessageResponse) => void,
) {
  const store = useOutboxStore();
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
    if (!channel || !client || flushing.current) return;
    flushing.current = true;
    const isOffline = () => client.networkConnection.isOnline === false;
    try {
      for (const entry of [...store.get(channelId)]) {
        if (entry.failed) continue;
        if (isOffline()) break;
        const drop = () => setBox(store.get(channelId).filter((e) => e.id !== entry.id));
        try {
          const response = await channel.sendMessage({
            message: {
              id: entry.id,
              text: entry.text,
              ...(entry.quotedId ? { quoted_message_id: entry.quotedId } : {}),
            },
          });
          addMessage(response.message);
          drop();
        } catch (error) {
          const verdict = sendVerdict(error, isOffline());
          if (verdict === "sent") drop(); // stored by an earlier attempt
          else if (verdict === "wait") break; // goes out on reconnect
          else setBox(store.get(channelId).map((e) => (e.id === entry.id ? { ...e, failed: true } : e)));
        }
      }
    } finally {
      flushing.current = false;
    }
  }, [channel, client, channelId, store, addMessage, setBox]);

  useEffect(() => {
    if (!client) return;
    return client.networkConnection.state.subscribe((state) => {
      setOffline(state.isOnline === false);
      if (state.isOnline !== false) void flush();
    });
  }, [client, flush]);

  const send = useCallback(
    (text: string, quotedId?: string) => {
      const body = text.trim();
      if (!body || body.length > MAX_LENGTH || !me) return false;
      setBox([...store.get(channelId), { id: newMessageId(me), text: body, quotedId, at: new Date(), failed: false }]);
      void flush();
      return true;
    },
    [me, channelId, store, flush, setBox],
  );

  const retry = useCallback(
    (id: string) => {
      setBox(store.get(channelId).map((e) => (e.id === id ? { ...e, failed: false } : e)));
      void flush();
    },
    [channelId, store, flush, setBox],
  );

  const edit = useCallback(
    async (id: string, text: string): Promise<"ok" | "deleted" | "error"> => {
      const body = text.trim();
      if (!client || !body || body.length > MAX_LENGTH) return "error";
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

  const remove = useCallback(
    async (id: string) => {
      if (!client) return false;
      try {
        const response = await client.deleteMessage({ id });
        if (response.message) addMessage(response.message);
        return true;
      } catch {
        return false;
      }
    },
    [client, addMessage],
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

  return { outbox, offline, send, retry, edit, remove, toggleReaction };
}
