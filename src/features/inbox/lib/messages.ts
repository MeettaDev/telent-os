// Mirror of meetta-v3/src/features/chat/utils/messages.ts for stampMs, isAlreadyExists and sendVerdict: keep identical.
import { reactionOptions } from "./reactions";

type Stamp = number | string | Date | null | undefined;

/** Stream sends times as nanosecond numbers or ISO strings: milliseconds either way. */
export function stampMs(value: Stamp): number {
  if (value == null) return 0;
  if (typeof value === "number") return value > 1e15 ? value / 1e6 : value;
  return new Date(value).getTime();
}

/** The parts of a Stream message the Inbox reads (a MessageResponse fits). */
export type StreamMessageLike = {
  id: string;
  text?: string;
  type?: string;
  created_at?: Stamp;
  deleted_at?: Stamp;
  message_text_updated_at?: Stamp;
  user?: { id?: string } | null;
  quoted_message_id?: string;
  quoted_message?: StreamMessageLike | null;
  reaction_groups?: Record<string, { count: number }> | null;
  own_reactions?: { type: string }[] | null;
};

/** A message this staff member sent that Stream has not confirmed yet. */
export type OutboxEntry = { id: string; text: string; quotedId?: string; at: Date; failed: boolean };

export type ThreadMessage = {
  id: string;
  text: string;
  at: Date;
  /** Stream user id of the sender: the student's id, a staff id, or "meetta". */
  senderId: string;
  fromStudent: boolean;
  mine: boolean;
  edited: boolean;
  deleted: boolean;
  state: "sent" | "sending" | "failed";
  /** The student read it (staff messages). */
  seen: boolean;
  quote?: { id: string; senderId: string; text: string; deleted: boolean };
  reactions: { emoji: string; count: number; mine: boolean }[];
};

const shown = new Set(["regular", "reply", "deleted"]);
const isDeleted = (m: StreamMessageLike) => m.type === "deleted" || Boolean(m.deleted_at);

function reactionsOf(message: StreamMessageLike) {
  const groups = message.reaction_groups ?? {};
  return reactionOptions.flatMap(({ type, emoji }) => {
    const count = groups[type]?.count ?? 0;
    if (count <= 0) return [];
    return [{ emoji, count, mine: Boolean(message.own_reactions?.some((r) => r.type === type)) }];
  });
}

function quoteOf(message: StreamMessageLike, byId: Map<string, StreamMessageLike>): ThreadMessage["quote"] {
  const id = message.quoted_message_id ?? message.quoted_message?.id;
  if (!id) return undefined;
  const original = byId.get(id) ?? message.quoted_message;
  if (!original) return { id, senderId: "", text: "", deleted: false };
  return { id, senderId: original.user?.id ?? "", text: original.text ?? "", deleted: isDeleted(original) };
}

/** Stream messages (oldest first) plus unsent ones, as display messages. */
export function buildThreadMessages(
  stream: StreamMessageLike[],
  outbox: OutboxEntry[],
  me: string,
  studentId: string,
  studentReadAt: number,
): ThreadMessage[] {
  const byId = new Map(stream.map((m) => [m.id, m]));
  const sent = stream.flatMap((message): ThreadMessage[] => {
    if (!shown.has(message.type ?? "regular")) return [];
    const deleted = isDeleted(message);
    const text = message.text ?? "";
    if (!deleted && !text.trim()) return [];
    const at = new Date(stampMs(message.created_at));
    const senderId = message.user?.id ?? "";
    return [
      {
        id: message.id,
        text,
        at,
        senderId,
        fromStudent: senderId === studentId,
        mine: senderId === me,
        edited: Boolean(message.message_text_updated_at) && !deleted,
        deleted,
        state: "sent",
        seen: studentReadAt >= at.getTime(),
        quote: quoteOf(message, byId),
        reactions: deleted ? [] : reactionsOf(message),
      },
    ];
  });
  const unsent = outbox
    .filter((entry) => !byId.has(entry.id))
    .map(
      (entry): ThreadMessage => ({
        id: entry.id,
        text: entry.text,
        at: entry.at,
        senderId: me,
        fromStudent: false,
        mine: true,
        edited: false,
        deleted: false,
        state: entry.failed ? "failed" : "sending",
        seen: false,
        quote: entry.quotedId
          ? quoteOf({ id: entry.id, quoted_message_id: entry.quotedId, quoted_message: byId.get(entry.quotedId) }, byId)
          : undefined,
        reactions: [],
      }),
    );
  return [...sent, ...unsent];
}

const dayKey = (at: Date) => at.toLocaleDateString("en-CA", { timeZone: "Asia/Yangon" });

export type ThreadItem =
  | { kind: "date"; key: string; at: Date }
  | { kind: "message"; key: string; message: ThreadMessage };

/** Oldest first, with a date item before the first message of each day. */
export function buildThreadItems(messages: ThreadMessage[]): ThreadItem[] {
  return messages.flatMap((message, index) => {
    const item: ThreadItem = { kind: "message", key: message.id, message };
    const earlier = messages[index - 1];
    if (earlier && dayKey(earlier.at) === dayKey(message.at)) return [item];
    return [{ kind: "date", key: `date-${dayKey(message.at)}`, at: message.at }, item];
  });
}

/** The newest staff message the student has read: "Seen" goes under it. */
export function lastSeenStaffId(messages: ThreadMessage[]): string | undefined {
  return messages.findLast((m) => !m.fromStudent && !m.deleted && m.state === "sent" && m.senderId !== "meetta" && m.seen)?.id;
}

/** Stream "already exists" for a reused message id: the earlier attempt was stored, so it is Sent. */
export function isAlreadyExists(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: number; message?: string };
  return code === 4 && /already exists/i.test(message ?? "");
}

/** What a failed send means: already stored (sent), no network (wait for reconnect), else Not sent. */
export function sendVerdict(error: unknown, offline: boolean): "sent" | "wait" | "failed" {
  if (isAlreadyExists(error)) return "sent";
  const { status } = (error ?? {}) as { status?: number };
  return status === undefined && offline ? "wait" : "failed";
}
