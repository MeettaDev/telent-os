"use client";

import { useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";
import { IMAGE_TYPES, uploadImage } from "../image-upload";

/** Cover or thumbnail: pick, resize in the browser, upload. A failure blocks only this field. */
export function ContentCoverField({
  id,
  coverKey,
  coverUrl,
  onUploaded,
  onBusyChange,
  disabled,
  invalid,
  describedBy,
}: {
  id: string;
  coverKey: string | null;
  coverUrl: string | null;
  onUploaded: (image: { key: string; url: string }) => void;
  onBusyChange: (busy: boolean) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const t = useLocale().dictionary.content.cover;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);

  async function pick(picked: File) {
    if (busy) return;
    setBusy(true);
    onBusyChange(true);
    setError(null);
    const result = await uploadImage(picked);
    setBusy(false);
    onBusyChange(false);
    if (!result.ok) {
      setError(
        result.reason === "type"
          ? t.wrongType
          : result.reason === "large"
            ? t.tooLarge
            : t.failed,
      );
      return;
    }
    setName(result.name);
    onUploaded({ key: result.key, url: result.url });
  }

  return (
    <div
      className="space-y-1.5"
      aria-busy={busy}
    >
      <div
        className={
          "flex min-h-8 items-center gap-3 rounded-lg border bg-card p-1.5 ps-3 text-sm " +
          (invalid ? "border-destructive" : "border-input")
        }
      >
        {coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- a public bucket URL, not a static asset
          <img
            src={coverUrl}
            alt=""
            className="size-8 shrink-0 rounded object-cover"
          />
        )}
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {busy ? t.uploading : coverKey ? (name ?? t.current) : t.empty}
        </span>
        {busy && (
          <LoaderCircle
            aria-hidden="true"
            className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
          />
        )}
        <Button
          id={id}
          type="button"
          variant="outline"
          size="sm"
          className="h-7 shrink-0"
          disabled={disabled || busy}
          aria-describedby={describedBy}
          onClick={() => input.current?.click()}
        >
          {coverKey ? t.replace : t.upload}
        </Button>
        <input
          ref={input}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = "";
            if (picked) void pick(picked);
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
