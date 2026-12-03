type Words = {
  threadPhoto: string;
  threadPhotos: string;
  threadFile: string;
  threadFiles: string;
  threadMixed: string;
};

/**
 * The one-line stand-in for a message without a caption (thread list and quotes): "📷 Photo",
 * "📷 3 photos", "📄 slip.pdf", "📄 2 files", "📎 3 attachments"; "" when nothing was sent.
 */
export function attachmentLabel(
  t: Words,
  { images, files, firstFileName }: { images: number; files: number; firstFileName?: string | null },
): string {
  if (images > 0 && files > 0) return t.threadMixed.replace("{count}", String(images + files));
  if (images > 0) return images === 1 ? t.threadPhoto : t.threadPhotos.replace("{count}", String(images));
  if (files === 1) return firstFileName ? t.threadFile.replace("{name}", firstFileName) : t.threadFiles.replace("{count}", "1");
  if (files > 1) return t.threadFiles.replace("{count}", String(files));
  return "";
}
