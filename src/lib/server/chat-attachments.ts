import "server-only";
import { StreamClient } from "@stream-io/node-sdk";
import { z } from "zod";
import { uploadsOf, type AttachmentLike, type ChatUpload } from "@/features/inbox/lib/attachment-rules";
import { CHANNEL_TYPE } from "./chat";
import { prop } from "./pg-errors";

// Staff delete of their own image/file message (13.2): the files leave Stream storage first, then
// the message is soft-deleted, so both sides keep "Message deleted" and no old signed link keeps
// loading. Same order as meetta-v3's student delete. Text-only deletes stay in the browser (13.1).

export type StoredMessage = {
  id: string;
  cid: string;
  userId: string;
  /** Soft-deleted already (type `deleted`). */
  deleted: boolean;
  attachments: AttachmentLike[];
};

/** The Stream calls this action makes; the node-sdk adapter below, a fake in tests. */
export type AttachmentGateway = {
  /** The message (soft-deleted ones included), or null when Stream has none. */
  getMessage(id: string): Promise<StoredMessage | null>;
  /** Removes one uploaded file of the channel; already gone counts as removed. */
  deleteUpload(channelId: string, upload: ChatUpload): Promise<void>;
  softDeleteMessage(id: string): Promise<void>;
};

export type DeleteAttachmentResult =
  | { ok: true }
  | { ok: false; code: "forbidden" | "notFound" | "noAttachment" | "unavailable" };

// Our ids are `<userId>-<uuid>` (newMessageId) or Stream's own uuid.
const messageIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,255}$/);
// Only student channels (`student_chat:student-<id>`).
const CID_PREFIX = `${CHANNEL_TYPE}:`;
const STUDENT_CID = /^student_chat:student-[1-9]\d{0,9}$/;

const errorTag = (error: unknown) => `error=${String(prop(error, "name") ?? "unknown")} code=${String(prop(error, "code") ?? "none")}`;

export function createDeleteStaffAttachmentMessage({
  getStaff,
  gateway,
  log = (line) => console.error(line),
}: {
  getStaff: () => Promise<{ userId: number } | null>;
  /** Called on first use, so a missing env fails inside the try. */
  gateway: () => AttachmentGateway;
  log?: (line: string) => void;
}) {
  return async function deleteStaffAttachmentMessage(input: unknown): Promise<DeleteAttachmentResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "forbidden" };
    const parsed = messageIdSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "notFound" };
    const id = parsed.data;
    try {
      const stream = gateway();
      const message = await stream.getMessage(id);
      if (!message || !STUDENT_CID.test(message.cid) || message.userId !== String(staff.userId)) {
        return { ok: false, code: "notFound" };
      }
      // Only Stream CDN links; Stream's channel endpoints delete only this channel's files.
      const uploads = uploadsOf(message.attachments);
      if (uploads.length === 0 && !message.deleted) return { ok: false, code: "noAttachment" };
      const channelId = message.cid.slice(CID_PREFIX.length);
      // Files first: if one fails the message stays undeleted and still lists them for the retry.
      for (const upload of uploads) await stream.deleteUpload(channelId, upload);
      // A repeat after a lost response: already deleted, done.
      if (!message.deleted) await stream.softDeleteMessage(id);
      return { ok: true };
    } catch (error) {
      log(`chat.delete_attachment_failed message=${id} by=${staff.userId} ${errorTag(error)}`);
      return { ok: false, code: "unavailable" };
    }
  };
}

/** Stream's "doesn't exist": HTTP 404, or error code 16 (sent with other statuses too). */
export const isNotFound = (error: unknown) =>
  prop(prop(error, "metadata"), "responseCode") === 404 || prop(error, "code") === 16;

async function unlessGone(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

/** The node-sdk adapter. Env (server only): STREAM_API_KEY, STREAM_API_SECRET. */
export function streamAttachmentGateway(env: Record<string, string | undefined> = process.env): AttachmentGateway {
  const apiKey = env.STREAM_API_KEY;
  const secret = env.STREAM_API_SECRET;
  if (!apiKey || !secret) throw new Error("STREAM_API_KEY and STREAM_API_SECRET are required");
  const client = new StreamClient(apiKey, secret);
  return {
    async getMessage(id) {
      try {
        const { message } = await client.chat.getMessage({ id, show_deleted_message: true });
        return {
          id: message.id,
          cid: message.cid,
          userId: message.user.id,
          deleted: message.type === "deleted" || message.deleted_at != null,
          attachments: message.attachments,
        };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async deleteUpload(channelId, { kind, url }) {
      const channel = client.chat.channel(CHANNEL_TYPE, channelId);
      await unlessGone(() => (kind === "image" ? channel.deleteChannelImage({ url }) : channel.deleteChannelFile({ url })));
    },
    async softDeleteMessage(id) {
      await client.chat.deleteMessage({ id });
    },
  };
}
