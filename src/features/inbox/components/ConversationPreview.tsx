"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useLocale } from "@/providers/locale-provider";
import { downloadFile } from "../lib/download";
import type { ThreadMessage } from "../lib/messages";
import { ImagePreview } from "./ImagePreview";

export type PreviewState = { id: string; index: number } | null;

type Props = {
  preview: PreviewState;
  onChange: (preview: PreviewState) => void;
  messages: ThreadMessage[];
  /** A fresh link for one attachment (the old one expired), or null. */
  freshUrl: (messageId: string, index: number) => Promise<string | null>;
};

/** The full-screen viewer of one message's images; it follows the message, so a delete closes it. */
export function ConversationPreview({ preview, onChange, messages, freshUrl }: Props) {
  const t = useLocale().dictionary.inboxWorkspace;
  const download = useRef<AbortController | null>(null);
  const images = preview ? (messages.find((m) => m.id === preview.id)?.images ?? []) : [];
  const open = images.length > 0;
  // A download follows its preview: closing it, or the message being deleted, cancels it.
  useEffect(() => {
    if (!open) download.current?.abort();
  }, [open]);
  const nameOf = (id: string) => images.find((i) => i.id === id)?.name ?? "photo";

  return (
    <ImagePreview
      open={open}
      onOpenChange={(next) => !next && onChange(null)}
      images={images}
      index={Math.min(preview?.index ?? 0, Math.max(images.length - 1, 0))}
      onIndexChange={(index) => preview && onChange({ ...preview, index })}
      labels={{
        page: (index, total) => t.previewTitle.replace("{current}", String(index + 1)).replace("{total}", String(total)),
        close: t.previewClose,
        download: t.previewDownload,
        previous: t.previewPrev,
        next: t.previewNext,
      }}
      onDownload={(event, image) => {
        event.preventDefault();
        download.current?.abort();
        const controller = new AbortController();
        download.current = controller;
        const at = image.id.lastIndexOf("-");
        const messageId = image.id.slice(0, at);
        const index = Number(image.id.slice(at + 1));
        void downloadFile(image.uri, nameOf(image.id), controller.signal, () => freshUrl(messageId, index)).then((ok) => !ok && toast.error(t.downloadFailed));
      }}
      getFileName={(image) => nameOf(image.id)}
    />
  );
}
