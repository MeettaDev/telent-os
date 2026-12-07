"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { StreamChat } from "stream-chat";
import { inboxKeys } from "../queries";
import { buildThreadMessages, stampMs, type StreamMessageLike } from "../lib/messages";
import { useThreadActions } from "./useThreadActions";
import { useThreadFeed } from "./useThreadFeed";

/** One student's conversation: display messages plus every action the Inbox offers. */
export function useThread(client: StreamChat | null, channelId: string, studentId: number, me: string) {
  const student = String(studentId);
  const feed = useThreadFeed(client, channelId, student, me);
  const actions = useThreadActions(client, channelId, me, feed.messages, feed.addMessage);
  const messages = buildThreadMessages(feed.messages as StreamMessageLike[], actions.outbox, me, student, feed.studentReadAt);
  // A new event (a reschedule, a cancel) may have changed a booking: every card reads it again.
  const queryClient = useQueryClient();
  const newestEvent = messages.findLast((m) => m.event)?.id;
  useEffect(() => {
    if (newestEvent) void queryClient.invalidateQueries({ queryKey: [...inboxKeys.all, "booking"] });
  }, [newestEvent, queryClient]);
  const unreadFromStudent = feed.messages.some(
    (m) => m.user?.id === student && m.type !== "deleted" && feed.ownReadAt < stampMs(m.created_at),
  );
  return {
    ready: Boolean(feed.channel),
    failed: feed.failed,
    offline: actions.offline,
    messages,
    hasMore: feed.hasMore,
    loadingOlder: feed.loadingOlder,
    studentOnline: feed.studentOnline,
    unreadFromStudent,
    loadOlder: feed.loadOlder,
    ensureLoaded: feed.ensureLoaded,
    markRead: feed.markRead,
    reload: feed.reload,
    send: actions.send,
    retry: actions.retry,
    discard: actions.discard,
    dropFile: actions.dropFile,
    refreshLinks: actions.refreshLinks,
    freshUrl: actions.freshUrl,
    edit: actions.edit,
    remove: actions.remove,
    toggleReaction: actions.toggleReaction,
  };
}
