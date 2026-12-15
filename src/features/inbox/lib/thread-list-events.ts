import type { QueryClient } from "@tanstack/react-query";
import { dashboardKeys } from "@/features/dashboard/queries";
import { notificationKeys } from "@/features/notifications/queries";
import { inboxKeys } from "../queries";
import { chatEventAuthorId, isMeettaEvent, type ChatEventMessageLike } from "./chat-events";

// Which Stream events refresh the Inbox thread list (13.1): a new, edited or deleted message by a
// student or a staff member (a staff reply takes the thread out of Waiting for every signed-in
// staff member). Never the `meetta` user: its events and welcome would refetch on every staff action.
// A staff reaction also ends Waiting, so staff reaction events refresh it too.

const listEvents = new Set(["message.new", "message.updated", "message.deleted", "notification.message_new"]);

const reactionEvents = new Set(["reaction.new", "reaction.updated", "reaction.deleted"]);

type EventLike = {
  type: string;
  user?: { id?: string; role?: string } | null;
  message?: (ChatEventMessageLike & { user?: { id?: string; role?: string } | null }) | null;
};

export function refreshesThreadList(event: EventLike): boolean {
  // The reactor is the event's user (the message's user is its author).
  if (reactionEvents.has(event.type)) return event.user?.role === "staff";
  if (!listEvents.has(event.type) || !event.message) return false;
  // A student's Stream role is `user`; staff are `staff`; the system user `meetta` posts events and the welcome.
  const author = event.message.user;
  return (author?.role === "user" || author?.role === "staff") && author.id !== chatEventAuthorId && !isMeettaEvent(event.message);
}

/** A read by me in another tab or device (13.6): my row counts and badges changed. */
export function isMyRead(event: { type: string; user?: { id?: string } | null }, meId: string): boolean {
  return (event.type === "notification.mark_read" || event.type === "message.read") && event.user?.id === meId;
}

type ThreadPagesLike = { pages: { threads: { studentId: number; unread: number }[] }[] };

/** Sets one student's `unread` to 0 in every loaded page, so the row clears before any refetch. */
export function clearThreadUnread<T extends ThreadPagesLike>(data: T | undefined, studentId: number): T | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      threads: page.threads.map((row) => (row.studentId === studentId && row.unread ? { ...row, unread: 0 } : row)),
    })),
  };
}

// Bursts (10 quick messages, repeated reads of an open thread) coalesce into one refresh; steady
// events can't starve it: it fires at most MAX_WAIT_MS after the first pending call.
const REFRESH_DEBOUNCE_MS = 1500;
const MAX_WAIT_MS = 5000;
let timer: ReturnType<typeof setTimeout> | undefined;
let firstPendingAt = 0;
let pendingReadChanged: (() => Promise<unknown>) | undefined;

/**
 * Debounced refresh of the thread list, the dashboard (sidebar badge) and notifications.
 * `readChanged` (my own read) first drops the server's 30 s Stream cache, so the refetch is not stale.
 */
export function scheduleChatRefresh(queryClient: QueryClient, readChanged?: () => Promise<unknown>) {
  if (readChanged) pendingReadChanged = readChanged;
  const now = Date.now();
  if (!timer) firstPendingAt = now;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = undefined;
    const drop = pendingReadChanged;
    pendingReadChanged = undefined;
    if (drop) await drop().catch(() => undefined);
    void queryClient.invalidateQueries({ queryKey: inboxKeys.threads() });
    void queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
    void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
  }, Math.min(REFRESH_DEBOUNCE_MS, firstPendingAt + MAX_WAIT_MS - now));
}

export function cancelChatRefresh() {
  clearTimeout(timer);
  timer = undefined;
  pendingReadChanged = undefined;
}
