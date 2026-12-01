"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { meetingLinkInputSchema } from "@/features/consultations/types";
import { useLocale } from "@/providers/locale-provider";

/** Link field of an online open booking. `onSave` resolves to an error message, or null when saved. */
export function MeetingLinkForm({
  id,
  saved,
  pending,
  onSave,
}: {
  id: string;
  saved: string | null;
  pending: "save" | "clear" | null;
  onSave: (link: string | null) => Promise<string | null>;
}) {
  const t = useLocale().dictionary.consultations;
  const server = saved ?? "";
  const [link, setLink] = useState(server);
  const [seen, setSeen] = useState(server);
  const [error, setError] = useState("");
  // The saved link changed (refetch): follow it unless the field has unsaved edits.
  if (seen !== server) {
    setSeen(server);
    if (link.trim() === seen) setLink(server);
  }
  const disabled = pending !== null;

  async function submit(next: string | null) {
    const message = await onSave(next);
    setError(message ?? "");
  }

  function onSubmit() {
    const parsed = meetingLinkInputSchema.shape.link.safeParse(link);
    if (!parsed.success) return setError(t.errors.INVALID_LINK);
    setError("");
    void submit(parsed.data);
  }

  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label htmlFor={`${id}-link`} className="text-sm font-semibold">
        {t.meetingLink}
      </label>
      <Input
        id={`${id}-link`}
        type="url"
        inputMode="url"
        maxLength={500}
        placeholder="https://"
        value={link}
        disabled={disabled}
        aria-invalid={error !== ""}
        aria-describedby={error ? `${id}-link-error` : undefined}
        onChange={(event) => {
          setLink(event.target.value);
          setError("");
        }}
      />
      {error && (
        <p
          id={`${id}-link-error`}
          role="alert"
          className="text-sm text-destructive"
        >
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={disabled || link.trim() === server}
        >
          {pending === "save" && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {t.save}
        </Button>
        {saved && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => void submit(null)}
          >
            {pending === "clear" && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {t.clear}
          </Button>
        )}
      </div>
    </form>
  );
}
