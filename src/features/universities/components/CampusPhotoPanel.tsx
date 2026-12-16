"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLocale } from "@/providers/locale-provider";
import { removeUniversityPhoto, setUniversityPhoto } from "../actions";
import type { CatalogUniversity } from "../catalog-schemas";
import { formatTimestamp } from "../format";
import { fill } from "../history";
import { invalidateUniversity } from "../queries";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_EDGE = 1600;
const MAX_UPLOAD = 2 * 1024 * 1024; // the server's limit

/** Decode (EXIF rotation applied), draw on white, long edge at most 1600 px, never upscaled; null when it can't be decoded. */
async function toJpeg(file: File): Promise<File | "failed" | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#fff"; // transparent PNG/WebP would turn black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (quality: number) =>
    new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
  let blob = await encode(0.85);
  // The server refuses over 2 MB; a busy 1600 px photo can exceed it at 0.85.
  if (blob && blob.size > MAX_UPLOAD) blob = await encode(0.7);
  if (blob && blob.size > MAX_UPLOAD) return "failed"; // decoded fine, still too big: not a type problem
  return blob && new File([blob], "campus.jpg", { type: "image/jpeg" });
}

type Busy = "upload" | "remove" | null;

export function CampusPhotoPanel({
  university,
}: {
  university: CatalogUniversity;
}) {
  const { dictionary } = useLocale();
  const p = dictionary.universityWorkspace.detail.photo;
  const editorCancel = dictionary.universityWorkspace.editor.cancel;
  const queryClient = useQueryClient();
  const { id, name, photo } = university;
  const input = useRef<HTMLInputElement>(null);
  const running = useRef(false); // sync guard against a double submit
  const refetchedOnce = useRef(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const expectedKey = photo?.key ?? "";

  async function run(
    kind: Exclude<Busy, null>,
    act: () => Promise<string | null>,
  ) {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    setError(null);
    try {
      const failure = await act();
      if (failure) setError(failure);
      else {
        refetchedOnce.current = false;
        toast.success(kind === "upload" ? p.saved : p.removed);
      }
    } catch {
      setError(p.failed);
    }
    // Always show what was actually saved (also after a thrown action or a network error).
    await invalidateUniversity(queryClient, id);
    running.current = false;
    setBusy(null);
    setConfirmOpen(false);
  }

  const failureText = (error: string) =>
    error === "invalid_file"
      ? p.wrongType
      : error === "stale"
        ? p.stale
        : p.failed;

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // the same file can be picked again
    if (!file || running.current) return;
    if (!TYPES.includes(file.type)) return setError(p.wrongType);
    if (file.size > MAX_BYTES) return setError(p.tooLarge);
    await run("upload", async () => {
      const jpeg = await toJpeg(file);
      if (jpeg === "failed") return p.failed;
      if (!jpeg) return p.wrongType;
      const form = new FormData();
      form.set("universityId", id);
      form.set("expectedKey", expectedKey);
      form.set("file", jpeg);
      const result = await setUniversityPhoto(form);
      return result.ok ? null : failureText(result.error);
    });
  }

  const remove = () =>
    run("remove", async () => {
      const result = await removeUniversityPhoto({
        universityId: id,
        expectedKey,
      });
      return result.ok ? null : failureText(result.error);
    });

  // A null url (no public URL configured) or a link that failed to load shows the empty box; Replace and Remove stay on.
  const shownUrl = photo?.url && photo.url !== brokenUrl ? photo.url : null;
  const disabled = busy !== null;

  return (
    <Card className="min-w-0">
      <CardHeader className="min-h-12 flex-row flex-wrap items-center justify-between gap-3 pb-2">
        <CardTitle>{p.title}</CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          {photo ? p.replace : p.upload}
        </Button>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => void pick(event)}
        />
      </CardHeader>
      <CardContent className="pt-0">
        <div
          aria-busy={disabled}
          className={
            "relative aspect-video overflow-hidden rounded-lg " +
            (shownUrl ? "bg-muted" : "border border-dashed bg-muted/40")
          }
        >
          {shownUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a public content-bucket link, not a static asset
            <img
              src={shownUrl}
              alt={fill(p.alt, { name })}
              className="size-full object-cover"
              onLoad={() => {
                refetchedOnce.current = false;
              }}
              onError={() => {
                setBrokenUrl(shownUrl);
                // The photo may have changed since this page loaded (old key gone): fetch the detail once.
                if (refetchedOnce.current) return;
                refetchedOnce.current = true;
                void invalidateUniversity(queryClient, id);
              }}
            />
          ) : (
            <p className="flex size-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
              {p.empty}
            </p>
          )}
          {disabled && (
            <div
              role="status"
              aria-label={busy === "remove" ? p.removing : p.uploading}
              className="absolute inset-0 flex items-center justify-center bg-background/60"
            >
              <LoaderCircle
                aria-hidden="true"
                className="size-6 animate-spin text-muted-foreground motion-reduce:animate-none"
              />
            </div>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {photo && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="min-w-0 text-xs text-muted-foreground wrap-anywhere">
              {fill(photo.updatedByName ? p.updated : p.updatedOn, {
                date: formatTimestamp(photo.updatedAt),
                name: photo.updatedByName ?? "",
              })}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-3 text-destructive"
              disabled={disabled}
              onClick={() => setConfirmOpen(true)}
            >
              {p.remove}
            </Button>
          </div>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={p.removeTitle}
        description={p.removeBody}
        cancelLabel={editorCancel}
        confirmLabel={p.removeConfirm}
        pendingLabel={p.removing}
        isPending={busy === "remove"}
        onConfirm={() => void remove()}
      />
    </Card>
  );
}
