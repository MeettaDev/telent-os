import { chatEventAuthorId, isMeettaEvent, type ChatEventMessageLike } from "./chat-events";

// Which Stream events refresh the Inbox thread list (13.1): a new, edited or deleted message by a
// student or a staff member (a staff reply takes the thread out of Waiting for every signed-in
// staff member). Never the `meetta` user: its events and welcome would refetch on every staff action.

const listEvents = new Set(["message.new", "message.updated", "message.deleted", "notification.message_new"]);

type EventLike = { type: string; message?: (ChatEventMessageLike & { user?: { id?: string; role?: string } | null }) | null };

export function refreshesThreadList(event: EventLike): boolean {
  if (!listEvents.has(event.type) || !event.message) return false;
  // A student's Stream role is `user`; staff are `staff`; the system user `meetta` posts events and the welcome.
  const author = event.message.user;
  return (author?.role === "user" || author?.role === "staff") && author.id !== chatEventAuthorId && !isMeettaEvent(event.message);
}
