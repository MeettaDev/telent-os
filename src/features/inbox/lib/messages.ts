// Mirror of meetta-v3/src/features/chat/utils/messages.ts for stampMs, isAlreadyExists, isUploadRefused and sendVerdict: keep identical.
import { chatActionOf, type ChatAction } from "./chat-actions";
import { chatEventOf, type ChatEvent } from "./chat-events";
import { reactionOptions } from "./reactions";
import { uploadOf, type AttachmentKind } from "./attachment-rules";
import type { ChatAttachment } from "./stream-upload";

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
  user?: { id?: string; role?: string } | null;
  quoted_message_id?: string;
  quoted_message?: StreamMessageLike | null;
  reaction_groups?: Record<string, { count: number }> | null;
  own_reactions?: { type: string }[] | null;
  /** Stream's newest reactions (a few per message): who reacted, for the reaction popover. */
  latest_reactions?: { type: string; user_id?: string }[] | null;
  attachments?: StreamAttachment[] | null;
  /** stream-chat v10 keeps custom fields here; the event is read only through `chatEventOf` / `isMeettaEvent`. */
  custom?: { meetta_event?: unknown; meetta_action?: unknown } | null;
};

/** The fields of a Stream attachment the Inbox reads. */
export type StreamAttachment = {
  type?: string;
  image_url?: string;
  asset_url?: string;
  title?: string;
  fallback?: string;
  /** Stream keeps the type and size of an upload here. */
  custom?: { mime_type?: string; file_size?: number | string } | null;
  og_scrape_url?: string;
};

/** A picked file that is going out with an unsent message. */
export type OutboxFile = {
  id: string;
  name: string;
  size: number;
  kind: AttachmentKind;
  file: File;
  /** Object URL of an image, for the thumbnail. */
  previewUrl?: string;
  /** 0 to 1. */
  progress: number;
  /** Set once uploaded; a Retry uploads only the files without it. */
  uploaded?: ChatAttachment;
  /** Stream refused the file (its content does not match its type): never retried, the staff member removes it. */
  refused?: boolean;
};

/** A message this staff member sent that Stream has not confirmed yet. */
export type OutboxEntry = {
  id: string;
  text: string;
  quotedId?: string;
  at: Date;
  failed: boolean;
  files?: OutboxFile[];
};

/** `uri` opens in the preview; `thumbUri` is what the bubble loads. */
export type ThreadImage = { id: string; uri: string; thumbUri: string; name: string };
/** `index` is the place in the message's attachments (for a fresh link). */
export type ThreadFile = { id: string; index: number; url: string; name: string; size: number; mimeType: string };
export type ThreadUpload = {
  id: string;
  name: string;
  size: number;
  previewUrl?: string;
  progress: number;
  status: "uploading" | "failed" | "ready";
  refused?: boolean;
};

/** The images and files of a Stream message, in order; link previews are not uploads. */
export function attachmentsOf(message: StreamMessageLike): { images: ThreadImage[]; files: ThreadFile[] } {
  const images: ThreadImage[] = [];
  const files: ThreadFile[] = [];
  (message.attachments ?? []).forEach((a, index) => {
    // One rule with the server delete and the thread list (uploadOf): only Stream CDN https links
    // are ever shown, opened or downloaded, so a crafted URL never reaches the DOM.
    const upload = uploadOf(a);
    if (!upload) return;
    const id = `${message.id}-${index}`;
    if (upload.kind === "image")
      images.push({ id, uri: upload.url, thumbUri: upload.url, name: a.fallback || a.title || "image" });
    else
      files.push({ id, index, url: upload.url, name: a.title || a.fallback || "file", size: upload.size ?? 0, mimeType: upload.mimeType ?? "" });
  });
  return { images, files };
}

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
  quote?: { id: string; senderId: string; text: string; deleted: boolean; images: number; files: number; event?: ChatEvent };
  /** A system card or line from Meetta (13.3): no actions, no reactions. */
  event?: ChatEvent;
  /** A staff file-request card (13.4); shown as a card, with no edit or delete. */
  action?: ChatAction;
  /** `users`: other people's ids among Stream's latest reactions (may be fewer than `count`). */
  reactions: { emoji: string; count: number; mine: boolean; users: string[] }[];
  images: ThreadImage[];
  files: ThreadFile[];
  /** Files of an unsent message, with their progress. */
  uploads: ThreadUpload[];
};

const shown = new Set(["regular", "reply", "deleted"]);
const isDeleted = (m: StreamMessageLike) => m.type === "deleted" || Boolean(m.deleted_at);

function reactionsOf(message: StreamMessageLike, me: string) {
  const groups = message.reaction_groups ?? {};
  return reactionOptions.flatMap(({ type, emoji }) => {
    const count = groups[type]?.count ?? 0;
    if (count <= 0) return [];
    const users = [
      ...new Set(
        (message.latest_reactions ?? []).flatMap((r) => (r.type === type && r.user_id && r.user_id !== me ? [r.user_id] : [])),
      ),
    ];
    return [{ emoji, count, mine: Boolean(message.own_reactions?.some((r) => r.type === type)), users }];
  });
}

function quoteOf(message: StreamMessageLike, byId: Map<string, StreamMessageLike>): ThreadMessage["quote"] {
  const id = message.quoted_message_id ?? message.quoted_message?.id;
  if (!id) return undefined;
  const original = byId.get(id) ?? message.quoted_message;
  if (!original) return { id, senderId: "", text: "", deleted: false, images: 0, files: 0 };
  const deleted = isDeleted(original);
  const { images, files } = deleted ? { images: [], files: [] } : attachmentsOf(original);
  const event = chatEventOf(original);
  return {
    id,
    senderId: original.user?.id ?? "",
    text: original.text ?? "",
    deleted,
    images: images.length,
    files: files.length,
    ...(event ? { event } : {}),
  };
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
    const { images, files } = deleted ? { images: [], files: [] } : attachmentsOf(message);
    if (!deleted && !text.trim() && images.length + files.length === 0) return [];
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
        reactions: deleted ? [] : reactionsOf(message, me),
        images,
        files,
        uploads: [],
        event: chatEventOf(message) ?? undefined,
        action: deleted ? undefined : (chatActionOf(message) ?? undefined),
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
        images: [],
        files: [],
        uploads: (entry.files ?? []).map((f) => ({
          id: f.id,
          name: f.name,
          size: f.size,
          previewUrl: f.previewUrl,
          progress: f.progress,
          status: f.uploaded ? "ready" : entry.failed || f.refused ? "failed" : "uploading",
          ...(f.refused ? { refused: true } : {}),
        })),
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

const RUN_GAP_MS = 2 * 60 * 1000;
const isBubble = (m: ThreadMessage) => !m.event && m.action?.kind !== "file_request" && m.action?.kind !== "guide";

/** Two neighbouring bubbles from the same sender, on the same day and within 2 minutes, stack as one run (as on mobile). */
export function sameRun(a: ThreadMessage | undefined, b: ThreadMessage | undefined): boolean {
  if (!a || !b || !isBubble(a) || !isBubble(b) || a.senderId !== b.senderId || dayKey(a.at) !== dayKey(b.at)) return false;
  return Math.abs(a.at.getTime() - b.at.getTime()) <= RUN_GAP_MS;
}

export type RunPlace = { joinAbove: boolean; joinBelow: boolean };
const runCache = new WeakMap<ThreadMessage[], Map<string, RunPlace>>();

/** Where a message sits in its run; worked out once per messages array. */
export function runPlace(messages: ThreadMessage[], id: string): RunPlace {
  let places = runCache.get(messages);
  if (!places) {
    places = new Map(
      messages.map((m, i) => [m.id, { joinAbove: sameRun(messages[i - 1], m), joinBelow: sameRun(m, messages[i + 1]) }]),
    );
    runCache.set(messages, places);
  }
  return places.get(id) ?? { joinAbove: false, joinBelow: false };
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

/**
 * Stream refused an uploaded file (400, code 4: e.g. the content does not match its extension), or
 * our own rules did. Trying again can never work; a network error or a 5xx is not a refusal.
 */
export function isUploadRefused(error: unknown): boolean {
  const { code, status, name } = (error ?? {}) as { code?: number; status?: number; name?: string };
  return name === "AttachmentRefusedError" || code === 4 || status === 400;
}

/** What a failed send means: already stored (sent), no network (wait for reconnect), else Not sent. */
export function sendVerdict(error: unknown, offline: boolean): "sent" | "wait" | "failed" {
  if (isAlreadyExists(error)) return "sent";
  const { status } = (error ?? {}) as { status?: number };
  return status === undefined && offline ? "wait" : "failed";
}
