import "server-only";
import { createHmac } from "node:crypto";
import { nsToMs, StreamClient } from "@stream-io/node-sdk";
import { chatActionField, type ChatAction } from "@/features/inbox/lib/chat-actions";
import { CHANNEL_TYPE } from "./chat";
import { isNotFound } from "./chat-attachments";
import { prop } from "./pg-errors";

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

/** The Stream calls the action cards make; the node-sdk adapter below, a fake in tests. */
export type ActionGateway = {
  /** Sends as the staff user; 'duplicate' when the id exists already. Throws Stream's error (code 16: no channel). */
  sendCard(channelId: string, card: CardMessage): Promise<"sent" | "duplicate">;
  /** The message (soft-deleted included), or null. */
  getCard(id: string): Promise<StoredCard | null>;
  softDelete(id: string): Promise<void>;
};

export function streamActionGateway(env: Record<string, string | undefined> = process.env): ActionGateway {
  const apiKey = env.STREAM_API_KEY;
  const secret = env.STREAM_API_SECRET;
  if (!apiKey || !secret) throw new Error("STREAM_API_KEY and STREAM_API_SECRET are required");
  const client = new StreamClient(apiKey, secret);
  return {
    async sendCard(channelId, { id, text, userId, action }) {
      try {
        await client.chat.channel(CHANNEL_TYPE, channelId).sendMessage({
          message: { id, text, user_id: userId, custom: { [chatActionField]: action } },
        });
        return "sent";
      } catch (error) {
        // Stream: code 4 "message with id ... already exists" (same as sendSystemMessage).
        if (prop(error, "code") === 4 && /already exists/i.test(String(prop(error, "message")))) return "duplicate";
        throw error;
      }
    },
    async getCard(id) {
      try {
        const { message } = await client.chat.getMessage({ id, show_deleted_message: true });
        return {
          cid: message.cid,
          userId: message.user.id,
          createdAt: nsToMs(message.created_at),
          deleted: message.type === "deleted" || message.deleted_at != null,
          text: message.text,
          action: prop(message.custom, chatActionField),
        };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async softDelete(id) {
      await client.chat.deleteMessage({ id });
    },
  };
}
