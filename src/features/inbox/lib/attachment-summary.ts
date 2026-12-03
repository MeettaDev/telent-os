// Thread preview counts (13.2), over the shared upload rule in ./attachment-rules (uploadOf:
// Stream CDN images and files only; link previews and foreign links never count). Client-safe.

import { uploadsOf, type AttachmentLike } from "./attachment-rules";

export type AttachmentSummary = { images: number; files: number; firstFileName: string | null };

/** "📷 Photo", "📷 3 photos", "📄 <firstFileName>", "📄 N files" or "📎 N attachments". */
export function attachmentSummary(attachments: AttachmentLike[] | null | undefined): AttachmentSummary {
  const uploads = uploadsOf(attachments);
  const files = uploads.filter((u) => u.kind === "file");
  return { images: uploads.length - files.length, files: files.length, firstFileName: files[0]?.name || null };
}
