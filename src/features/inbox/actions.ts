"use server";

import {
  createDeleteStaffAttachmentMessage,
  streamAttachmentGateway,
  type AttachmentGateway,
  type DeleteAttachmentResult,
} from "@/lib/server/chat-attachments";
import { getStaff } from "@/lib/server/staff";

export type { DeleteAttachmentResult };

let gateway: AttachmentGateway | null = null;
const runDelete = createDeleteStaffAttachmentMessage({
  getStaff,
  gateway: () => (gateway ??= streamAttachmentGateway()),
});

/**
 * Active staff only, own messages with at least one image or file: removes the files from Stream
 * storage, then soft-deletes the message ("Message deleted"). A repeat on an already-deleted own
 * message is ok. On ok, invalidate `inboxKeys` (thread previews).
 */
export async function deleteStaffAttachmentMessage(messageId: string): Promise<DeleteAttachmentResult> {
  return runDelete(messageId);
}
