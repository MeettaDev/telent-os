"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { useLocale } from "@/providers/locale-provider";
import { checkAttachment, checkAttachmentCount, maxAttachmentsPerMessage } from "../lib/attachment-rules";
import type { OutboxFile } from "../lib/messages";

/** Files picked (button or drag and drop) for the next message, checked against the shared rules. */
export function useAttachmentPicker() {
  const t = useLocale().dictionary.inboxWorkspace;
  const [files, setFiles] = useState<OutboxFile[]>([]);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const filesRef = useRef<OutboxFile[]>([]);
  const depth = useRef(0);

  // A file dropped anywhere else must not make the browser open it.
  useEffect(() => {
    const stop = (event: globalThis.DragEvent) => {
      if (event.dataTransfer && Array.from(event.dataTransfer.types).includes("Files")) event.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  const commit = useCallback((next: OutboxFile[]) => {
    filesRef.current = next;
    setFiles(next);
  }, []);
  // Previews of files still in the strip are freed on unmount; sent ones belong to the outbox.
  useEffect(() => () => filesRef.current.forEach((f) => f.previewUrl && URL.revokeObjectURL(f.previewUrl)), []);

  const add = useCallback(
    (picked: File[]) => {
      let next = filesRef.current;
      const refused: string[] = [];
      let full = false;
      for (const file of picked) {
        const check = checkAttachment({ name: file.name, mimeType: file.type, size: file.size });
        if (!check.ok) {
          const why =
            check.reason === "too-large"
              ? (check.kind === "image" ? t.attachTooLargeImage : t.attachTooLarge).replace("{mb}", String(check.limitMb))
              : t.attachNotAllowed;
          refused.push(`${file.name} (${why})`);
          continue;
        }
        if (!checkAttachmentCount(next.length, 1).ok) {
          full = true;
          refused.push(file.name);
          continue;
        }
        next = [
          ...next,
          {
            id: crypto.randomUUID(),
            name: file.name,
            size: file.size,
            kind: check.kind,
            file,
            progress: 0,
            previewUrl: check.kind === "image" ? URL.createObjectURL(file) : undefined,
          },
        ];
      }
      const summary = refused.length ? t.attachRefused.replace("{files}", refused.join("; ")) : "";
      setError([summary, full ? t.attachLimit.replace("{max}", String(maxAttachmentsPerMessage)) : ""].filter(Boolean).join(" "));
      commit(next);
    },
    [t, commit],
  );

  const remove = useCallback(
    (id: string) => {
      const gone = filesRef.current.find((f) => f.id === id);
      if (gone?.previewUrl) URL.revokeObjectURL(gone.previewUrl);
      setError("");
      commit(filesRef.current.filter((f) => f.id !== id));
    },
    [commit],
  );

  /** Hands the picked files to the outbox and empties the strip. */
  const take = useCallback(() => {
    const taken = filesRef.current;
    setError("");
    commit([]);
    return taken;
  }, [commit]);

  const isFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files");
  const dropZone = {
    onDragEnter(event: DragEvent) {
      if (!isFiles(event)) return;
      event.preventDefault();
      depth.current += 1;
      setDragging(true);
    },
    onDragOver(event: DragEvent) {
      if (isFiles(event)) event.preventDefault();
    },
    onDragLeave(event: DragEvent) {
      if (!isFiles(event)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    },
    onDrop(event: DragEvent) {
      if (!isFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setDragging(false);
      // Folders are ignored; only plain files go through the rules.
      const dropped = Array.from(event.dataTransfer.items)
        .filter((item) => item.kind === "file" && !item.webkitGetAsEntry?.()?.isDirectory)
        .flatMap((item) => item.getAsFile() ?? []);
      if (dropped.length) add(dropped);
    },
  };

  return { files, error, dragging, add, remove, take, dropZone };
}
