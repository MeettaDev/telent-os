"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Channel, MessageResponse, StreamChat } from "stream-chat";
import { stampMs } from "../lib/messages";
import { chatReadChanged } from "../actions";
import { clearThreadUnread, scheduleChatRefresh } from "../lib/thread-list-events";
import { inboxKeys } from "../queries";

export const PAGE_SIZE = 30;

type FeedEvent = {
  type: string;
  message?: MessageResponse;
  reaction?: { type: string; user_id?: string };
  user?: { id?: string; online?: boolean };
  created_at?: number | string;
};

const byTime = (a: MessageResponse, b: MessageResponse) => stampMs(a.created_at) - stampMs(b.created_at);

/** Merges `incoming` into the list; own reactions survive updates that carry none. */
function merge(list: MessageResponse[], incoming: MessageResponse[]) {
  const next = new Map(list.map((m) => [m.id, m]));
  for (const message of incoming) {
    const previous = next.get(message.id);
    next.set(message.id, {
      ...message,
      own_reactions: message.own_reactions?.length ? message.own_reactions : (previous?.own_reactions ?? []),
    });
  }
  return [...next.values()].sort(byTime);
}

/** One student's channel: loaded messages, live events, the student's read mark and presence. */
export function useThreadFeed(client: StreamChat | null, channelId: string, studentId: string, me: string) {
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState<Channel | null>(null);
  const [messages, setMessages] = useState<MessageResponse[]>([]);
  const [studentReadAt, setStudentReadAt] = useState(0);
  const [ownReadAt, setOwnReadAt] = useState(0);
  const [studentOnline, setStudentOnline] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const hasMoreRef = useRef(false);
  const loadingRef = useRef(false);
  const messagesRef = useRef<MessageResponse[]>([]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const load = useCallback(
    async (target: Channel, older?: string) => {
      const response = await target.get({
        state: true,
        messages_limit: PAGE_SIZE,
        ...(older ? { messages_id_lt: older } : {}),
      });
      setMessages((list) => merge(list, response.messages));
      if (!older) {
        const read = response.read ?? [];
        setStudentReadAt(Math.max(0, ...read.filter((r) => r.user?.id === studentId).map((r) => stampMs(r.last_read))));
        setOwnReadAt(Math.max(0, ...read.filter((r) => r.user?.id === me).map((r) => stampMs(r.last_read))));
        setStudentOnline(response.members.some((m) => m.user_id === studentId && m.user?.online));
      }
      hasMoreRef.current = response.messages.length >= PAGE_SIZE;
      setHasMore(hasMoreRef.current);
    },
    [studentId, me],
  );

  useEffect(() => {
    if (!client) return;
    const next = client.channel("student_chat", channelId);
    let cancelled = false;
    next
      .watch({ presence: true, messages: { limit: 1 } })
      .then(() => load(next))
      .then(() => {
        if (cancelled) return;
        setFailed(false);
        setChannel(next);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      void next.stopWatching().catch(() => undefined);
    };
  }, [client, channelId, attempt, load]);

  useEffect(() => {
    if (!client || !channel) return;
    const apply = (raw: unknown) => {
      const event = raw as FeedEvent;
      const { message, reaction, user } = event;
      switch (event.type) {
        case "message.new":
        case "message.updated":
        case "message.deleted":
          if (message) setMessages((list) => merge(list, [message]));
          break;
        case "reaction.new":
        case "reaction.updated":
        case "reaction.deleted":
          if (!message) break;
          setMessages((list) => {
            let own = list.find((m) => m.id === message.id)?.own_reactions ?? [];
            if (reaction?.user_id === me) {
              own = own.filter((r) => r.type !== reaction.type);
              if (event.type !== "reaction.deleted") own = [...own, reaction as (typeof own)[number]];
            }
            return merge(list, [{ ...message, own_reactions: own }]).map((m) =>
              m.id === message.id ? { ...m, own_reactions: own } : m,
            );
          });
          break;
        case "message.read":
          if (user?.id === studentId) setStudentReadAt(stampMs(event.created_at));
          break;
        case "user.presence.changed":
          if (user?.id === studentId) setStudentOnline(Boolean(user.online));
          break;
        case "connection.recovered":
          void load(channel).catch(() => undefined);
          break;
      }
    };
    const channelSub = channel.on(apply);
    const clientSub = client.on(apply);
    return () => {
      channelSub.unsubscribe();
      clientSub.unsubscribe();
    };
  }, [client, channel, me, studentId, load]);

  const loadOlder = useCallback(async () => {
    const oldest = messagesRef.current[0]?.id;
    if (!channel || loadingRef.current || !hasMoreRef.current || !oldest) return;
    loadingRef.current = true;
    setLoadingOlder(true);
    try {
      await load(channel, oldest);
    } catch {
      // Keep what is loaded; scrolling up again retries.
    } finally {
      loadingRef.current = false;
      setLoadingOlder(false);
    }
  }, [channel, load]);

  /** Loads older pages until `id` is in memory; false when the original is not available. */
  const ensureLoaded = useCallback(
    async (id: string) => {
      if (!channel) return false;
      for (let page = 0; page < 10; page += 1) {
        if (messagesRef.current.some((m) => m.id === id)) return true;
        const oldest = messagesRef.current[0]?.id;
        if (!hasMoreRef.current || !oldest) return false;
        try {
          await load(channel, oldest);
        } catch {
          return false;
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      return messagesRef.current.some((m) => m.id === id);
    },
    [channel, load],
  );

  const markRead = useCallback(() => {
    const newest = messagesRef.current.at(-1);
    if (!channel || !newest) return;
    void channel.markRead().then(
      async () => {
        setOwnReadAt(stampMs(newest.created_at));
        // An in-flight list fetch would bring the old count back.
        await queryClient.cancelQueries({ queryKey: inboxKeys.threads() });
        // Clear the row now; the server's shared 30 s cache would return the old count to an immediate refetch.
        queryClient.setQueriesData<Parameters<typeof clearThreadUnread>[0]>({ queryKey: inboxKeys.threads() }, (data) =>
          clearThreadUnread(data, Number(studentId)),
        );
        scheduleChatRefresh(queryClient, chatReadChanged);
      },
      () => undefined,
    );
  }, [channel, queryClient, studentId]);

  const addMessage = useCallback((message: MessageResponse) => setMessages((list) => merge(list, [message])), []);

  return {
    channel: client ? channel : null,
    messages,
    studentReadAt,
    ownReadAt,
    studentOnline,
    hasMore,
    loadingOlder,
    failed,
    loadOlder,
    ensureLoaded,
    markRead,
    addMessage,
    reload: () => setAttempt((n) => n + 1),
  };
}
