"use client";

import { useEffect, useRef } from "react";
import { useLocale } from "@/providers/locale-provider";
import type { ThreadFile, ThreadMessage } from "../lib/messages";
import { isStreamCdnUrl } from "../lib/attachment-rules";
import { downloadFile } from "../lib/download";
import { thumbnailUrl } from "../lib/thumbnail";
import { AttachmentStrip } from "./AttachmentStrip";
import { FileRow, fileKindFromName } from "./FileRow";
import { ImageGrid } from "./ImageGrid";

type Props = {
  message: ThreadMessage;
  onOpenImage: (index: number) => void;
  /** An image link failed to load: it may have expired. */
  onLinkError: () => void;
  /** A fresh link for the file at `index` of the message's attachments, or null. */
  getFreshUrl: (index: number) => Promise<string | null>;
  /** Unsent message: remove it (cancels uploads) or upload again. */
  onDiscard: () => void;
  /** Remove one file of an unsent message (a refused one). */
  onDropFile: (fileId: string) => void;
  onRetry: () => void;
  onOpenFailed: () => void;
};

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Images, file rows and unsent uploads of one message, inside its bubble. */
export function MessageAttachments({ message, onOpenImage, onLinkError, getFreshUrl, onDiscard, onDropFile, onRetry, onOpenFailed }: Props) {
  const t = useLocale().dictionary.inboxWorkspace;
  const box = useRef<HTMLDivElement>(null);
  const report = useRef(onLinkError);
  useEffect(() => {
    report.current = onLinkError;
  }, [onLinkError]);
  // Image errors do not bubble: listen in the capture phase.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onError = (event: Event) => {
      if (event.target instanceof HTMLImageElement) report.current();
    };
    el.addEventListener("error", onError, true);
    return () => el.removeEventListener("error", onError, true);
  }, []);

  const { images, files, uploads } = message;
  if (images.length + files.length + uploads.length === 0) return null;

  // A PDF opens its tab on the click (so the browser allows it), then points it at a fresh link.
  async function openPdf(file: ThreadFile, event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const tab = window.open("", "_blank");
    if (!tab) return onOpenFailed(); // popup blocked
    tab.opener = null;
    const url = await getFreshUrl(file.index).catch(() => null);
    if (url && isStreamCdnUrl(url)) tab.location.href = url;
    else {
      tab.close();
      onOpenFailed();
    }
  }

  async function download(file: ThreadFile, event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const ok = await downloadFile(file.url, file.name, undefined, () => getFreshUrl(file.index));
    if (!ok) onOpenFailed();
  }

  return (
    <div ref={box} className="space-y-1">
      {images.length > 0 && (
        <ImageGrid
          // The bubble loads Stream's resized copy; the full image loads only in the preview.
          images={images.map((i) => ({ id: i.id, uri: i.uri, thumbUri: thumbnailUrl(i.uri, 640, 640) ?? i.uri }))}
          onOpen={onOpenImage}
          getLabel={(index, total) => t.previewTitle.replace("{current}", String(index + 1)).replace("{total}", String(total))}
        />
      )}
      {files.map((file) => {
        const type = fileKindFromName(file.name);
        const kind = type === "file" ? "word" : type;
        return (
          <FileRow
            key={file.id}
            type={kind}
            name={file.name}
            sizeLabel={formatBytes(file.size)}
            href={file.url}
            label={t.openFile.replace("{name}", file.name)}
            onClick={(event) => void (kind === "pdf" ? openPdf(file, event) : download(file, event))}
          />
        );
      })}
      {uploads.length > 0 && (
        <AttachmentStrip
          items={uploads.map((u) => ({
            id: u.id,
            name: u.name,
            kind: u.previewUrl ? "image" : "file",
            uri: u.previewUrl ?? "",
            size: u.size,
            progress: u.status === "uploading" ? u.progress : undefined,
            failed: u.status === "failed",
            refused: u.refused,
          }))}
          onRemove={(fileId) => (message.state === "failed" ? onDropFile(fileId) : onDiscard())}
          // While a refused file is in the message, Retry could only fail again: remove it first.
          onRetry={uploads.some((u) => u.refused) ? undefined : onRetry}
          removeLabel={(name) => t.attachRemove.replace("{name}", name)}
          // Next to a refused file there is no Retry to offer: the other tiles just say Not sent.
          failedLabel={uploads.some((u) => u.refused) ? t.sentFailed : t.attachFailed}
          refusedLabel={t.attachNotAllowed}
          retryLabel={t.retry}
        />
      )}
    </div>
  );
}
