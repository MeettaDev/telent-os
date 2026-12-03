import type { Attachment, Channel, StreamChat } from "stream-chat";
import { checkAttachment, type AttachmentCheck } from "./attachment-rules";

// Uploads for the Inbox composer (13.2), over the staff member's stream-chat client. Files land in
// Stream's storage behind expiring signed links; the message carries them as attachments.

export type UploadChannel = Pick<Channel, "uploadImage" | "uploadFile">;

// Stream (v10 API) keeps extra attachment fields only under `custom`; flat ones are dropped.
// Stream adds original_width/original_height to images itself.
type Meta = { custom: { mime_type: string; file_size: number } };

/** The attachment a sent message carries: images as `image`, PDFs and Office files as `file`. */
export type ChatAttachment =
  | ({ type: "image"; image_url: string; fallback: string } & Meta)
  | ({ type: "file"; asset_url: string; title: string } & Meta);

/** The rules refused the file before upload; `check` says why (type, too-large, empty). */
export class AttachmentRefusedError extends Error {
  constructor(readonly check: Exclude<AttachmentCheck, { ok: true }>) {
    super(`Attachment refused: ${check.reason}`);
    this.name = "AttachmentRefusedError";
  }
}

/**
 * Uploads one picked file to the channel: images through the image endpoint (`uploadImage`;
 * stream-chat v10 has no `sendImage`), PDFs and Office files through the file endpoint.
 * `onProgress` gets 0–1; aborting `signal` cancels the upload (the promise rejects). Put the result in `channel.sendMessage({ id, text, attachments })`.
 */
export async function uploadAttachment(
  channel: UploadChannel,
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<ChatAttachment> {
  const check = checkAttachment({ name: file.name, mimeType: file.type, size: file.size });
  if (!check.ok) throw new AttachmentRefusedError(check);
  const options = {
    signal,
    onUploadProgress: ({ loaded, total, progress }: { loaded: number; total?: number; progress?: number }) =>
      onProgress(Math.min(1, progress ?? (total ? loaded / total : 0))),
  };
  const response =
    check.kind === "image" ? await channel.uploadImage({ file }, options) : await channel.uploadFile({ file }, options);
  if (!response.file) throw new Error("Upload answered with no URL");
  const meta: Meta = { custom: { mime_type: check.mimeType, file_size: file.size } };
  return check.kind === "image"
    ? { type: "image", image_url: response.file, fallback: file.name, ...meta }
    : { type: "file", asset_url: response.file, title: file.name, ...meta };
}

/**
 * The message's attachments with fresh signed links: call once when an image or file link fails
 * to load (it expired while the thread stayed open), then retry with the new URL.
 */
export async function freshAttachments(client: Pick<StreamChat, "getMessage">, messageId: string): Promise<Attachment[]> {
  const { message } = await client.getMessage({ id: messageId });
  return message.attachments ?? [];
}
