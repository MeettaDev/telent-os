"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { createBlock } from "@/app/(workspace)/consultations/actions";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useStaffAction } from "@/features/consultations/hooks/useStaffAction";
import { yangonToday } from "@/features/consultations/lib/yangon";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

/** "Block dates…" button and its dialog: a from/to range with an optional staff-only note. */
export function BlockDatesDialog() {
  const { dictionary, locale } = useLocale();
  const t = dictionary.consultations;
  const e = t.blockErrors;
  const { run, pending: step } = useStaffAction<"block">(e);
  const pending = step !== null;
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<{
    field: "from" | "to" | "note" | "form";
    message: string;
  } | null>(null);

  function reset() {
    setFrom("");
    setTo("");
    setNote("");
    setError(null);
  }

  async function submit() {
    const days =
      from && to ? (Date.parse(to) - Date.parse(from)) / 86_400_000 : 0;
    const invalid = !from
      ? { field: "from" as const, message: e.FROM_REQUIRED }
      : !to
        ? { field: "to" as const, message: e.TO_REQUIRED }
        : days < 0
          ? { field: "to" as const, message: e.ORDER }
          : days >= 366
            ? { field: "to" as const, message: e.TOO_LONG }
            : to < yangonToday()
              ? { field: "to" as const, message: e.PAST }
              : note.trim().length > 500
                ? { field: "note" as const, message: e.NOTE }
                : null;
    if (invalid) return setError(invalid);
    setError(null);
    const message = await run(
      "block",
      () => createBlock({ kind: "range", from, to, note }),
      t.blockDone,
      { quiet: true }, // shown inline in the dialog
    );
    if (message) return setError({ field: "form", message });
    setOpen(false);
    reset();
  }

  const min = () => yangonToday();
  const fieldError = (field: "from" | "to" | "note") =>
    error?.field === field ? error.message : null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {t.blockDates}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t.close}>
        <DialogTitle>{t.blockDatesTitle}</DialogTitle>
        <DialogDescription className="mt-1">
          {t.blockDatesDescription}
        </DialogDescription>
        <form
          noValidate
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ["from", t.blockFrom, from, setFrom],
                ["to", t.blockTo, to, setTo],
              ] as const
            ).map(([field, label, value, set]) => (
              <div key={field} className="space-y-1.5">
                <label
                  htmlFor={`block-${field}`}
                  className="text-sm font-semibold"
                >
                  {label}
                </label>
                <DatePicker
                  id={`block-${field}`}
                  value={value}
                  onChange={(next) => {
                    set(next);
                    setError(null);
                    // Start follows the first pick so a one-day block is two clicks.
                    if (field === "from" && next && (!to || to < next))
                      setTo(next);
                  }}
                  label={label}
                  placeholder={t.blockPickDate}
                  clearLabel={t.blockClearDate}
                  locale={locale}
                  getMinDate={field === "to" && from ? () => from : min}
                  aria-invalid={fieldError(field) !== null}
                  aria-describedby={
                    fieldError(field) ? `block-${field}-error` : undefined
                  }
                />
                {fieldError(field) && (
                  <p
                    id={`block-${field}-error`}
                    role="alert"
                    className="text-sm text-destructive"
                  >
                    {fieldError(field)}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="block-note" className="text-sm font-semibold">
              {t.blockNote}
            </label>
            <Textarea
              id="block-note"
              value={note}
              disabled={pending}
              aria-invalid={fieldError("note") !== null}
              aria-describedby="block-note-hint"
              className="min-h-20"
              onChange={(event) => {
                setNote(event.target.value);
                setError(null);
              }}
            />
            <p
              id="block-note-hint"
              role={fieldError("note") ? "alert" : undefined}
              className={cn(
                "text-sm",
                fieldError("note")
                  ? "text-destructive"
                  : "text-muted-foreground",
              )}
            >
              {fieldError("note") ??
                t.blockNoteHint.replace("{count}", String(note.trim().length))}
            </p>
          </div>
          {error?.field === "form" && (
            <p role="alert" className="text-sm text-destructive">
              {error.message}
            </p>
          )}
          <DialogFooter className="gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              {t.cancel}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {t.blockSubmit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
