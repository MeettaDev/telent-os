import "server-only";
import { createHmac } from "node:crypto";
import type { ChatAction } from "@/features/inbox/lib/chat-actions";
import { channelIdOf } from "./chat";
import { isNotFound } from "./stream-gateway";

// Action cards (13.4), server side: the fixed message id, the card text and the Stream calls. The
// card is the staff member's own message (never Waiting) with the payload under custom.meetta_action.

/** `action-<file|guide>-<requestId>-<first 32 hex of HMAC-SHA256(base, STREAM_API_SECRET)>`, like chatEventMessageId. */
export const chatActionMessageId = (requestId: string, secret: string, kind: "file" | "guide" = "file") => {
  const base = `action-${kind}-${requestId}`;
  return `${base}-${createHmac("sha256", secret).update(base).digest("hex").slice(0, 32)}`;
};

const enDay = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Yangon", weekday: "short", month: "short", day: "numeric" }).format(
    new Date(iso),
  );

/** The message as typed (or the English default line when blank), then one "• " line per check. */
export function fileRequestText({
  title,
  dueAt,
  message,
  checks,
}: {
  title: { en: string };
  dueAt: string;
  message: string;
  checks: readonly string[];
}): string {
  const first = message.trim() ? message : `Please add ${title.en} by ${enDay(dueAt)}.`;
  return [first, ...checks.map((check) => `• ${check}`)].join("\n");
}

/** A card as Stream holds it. */
export type StoredCard = {
  cid: string;
  userId: string;
  /** Epoch ms. */
  createdAt: number;
  deleted: boolean;
  text: string;
  action: unknown;
};

export type CardMessage = { id: string; text: string; userId: string; action: ChatAction };

/** The Stream calls the action cards make; streamActionGateway in stream-gateway.ts, a fake in tests. */
export type ActionGateway = {
  /** Sends as the staff user; 'duplicate' when the id exists already. Throws Stream's error (code 16: no channel). */
  sendCard(channelId: string, card: CardMessage): Promise<"sent" | "duplicate">;
  /** The message (soft-deleted included), or null. */
  getCard(id: string): Promise<StoredCard | null>;
  softDelete(id: string): Promise<void>;
};

/** Sends the card to student-<id>; a channel never created is ensured and the send retried once. */
export async function sendCardToStudent(
  stream: ActionGateway,
  ensureChannel: (studentId: number) => Promise<{ channelId: string } | null>,
  studentId: number,
  card: CardMessage,
) {
  try {
    return await stream.sendCard(channelIdOf(studentId), card);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
  const channel = await ensureChannel(studentId);
  if (!channel) throw new Error("no student channel");
  return stream.sendCard(channel.channelId, card);
}
