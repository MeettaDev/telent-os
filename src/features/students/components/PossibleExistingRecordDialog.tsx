"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fieldLabel } from "@/features/students/components/NextActionFields";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { yangonDate } from "@/features/students/lib/detail-labels";
import type { CameInBy, DuplicateMatch } from "@/features/students/types/create";
import { useLocale } from "@/providers/locale-provider";

/**
 * Shown by Add student when the server finds an existing student. "name" offers Different student
 * with a required reason; "gmail" (a Gmail can't be shared) offers Open record only.
 */
export function PossibleExistingRecordDialog({
  kind,
  match,
  cameInBy,
  signedUp,
  busy,
  onCancel,
  onClose,
  onSaveNew,
  returnFocus,
}: {
  kind: "name" | "gmail";
  match: DuplicateMatch;
  /** The form's "came in by": prefills Record this contact on the existing student's page. */
  cameInBy: CameInBy | undefined;
  signedUp: boolean;
  busy: boolean;
  /** Back to the Add student form. */
  onCancel: () => void;
  /** Close everything (Open record navigates away). */
  onClose: () => void;
  onSaveNew: (reason: string) => void;
  returnFocus: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const s = dictionary.addStudent;
  const [reason, setReason] = useState("");
  const reasonId = useId();
  const channels: Record<string, string> = dictionary.contactHistory.options.channels;
  const channel = match.channel
    ? match.channel === "app_signup"
      ? dictionary.contactHistory.options.channels.app_signup
      : (channels[match.channel] ?? match.channel)
    : s.notRecorded;
  const initial = (Array.from(match.name.trim())[0] ?? "?").toUpperCase();
  const href =
    "/students/" + match.id + (cameInBy ? "?recordContact=" + cameInBy : "");

  return (
    <StudentDialogFrame
      title={s.match.title}
      description={
        kind === "gmail" ? s.match.gmailExists.replace("{name}", match.name) : s.match.intro
      }
      busy={busy}
      onClose={onCancel}
      returnFocus={returnFocus}
      footer={
        <div className="flex flex-wrap gap-3 sm:gap-4">
          {kind === "name" && (
            <Button
              type="button"
              className="h-11 px-5 sm:px-10"
              disabled={busy || !reason.trim()}
              onClick={() => onSaveNew(reason.trim())}
            >
              {busy ? s.saving : s.match.saveNew}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="h-11 border-primary/80 px-5 sm:px-10"
            disabled={busy}
            onClick={onCancel}
          >
            {dictionary.studentWorkspace.cancel}
          </Button>
        </div>
      }
    >
      <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8">
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
          <span
            aria-hidden="true"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground"
          >
            {initial}
          </span>
          <div className="min-w-0 flex-1 basis-40">
            <p className="font-semibold wrap-anywhere">{match.name}</p>
            <p className="text-sm text-muted-foreground">
              {s.match.firstContact
                .replace("{date}", yangonDate(match.firstContactAt, locale))
                .replace("{channel}", channel)}
            </p>
            {match.phone && (
              <p className="text-sm text-muted-foreground wrap-anywhere">
                {match.phone}
              </p>
            )}
            {kind === "gmail" && !signedUp && (
              <p className="text-sm text-muted-foreground">{s.match.gmailNotSignedUp}</p>
            )}
          </div>
          <Link
            href={href}
            // Inert while Save as new student is pending, so a navigation can't race the save.
            aria-disabled={busy || undefined}
            tabIndex={busy ? -1 : undefined}
            onClick={(event) => {
              if (busy) return event.preventDefault();
              onClose();
            }}
            className={"inline-flex h-9 items-center rounded-full border border-primary/80 px-4 text-sm font-semibold text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" +
              (busy ? " pointer-events-none opacity-50" : "")
            }
          >
            {s.match.open}
          </Link>
        </div>
        {kind === "name" && (
          <div className="space-y-2">
            <h3 className="text-lg font-bold">{s.match.differentTitle}</h3>
            <label htmlFor={reasonId} className={fieldLabel}>
              {s.match.reasonLabel}
            </label>
            <Textarea
              id={reasonId}
              value={reason}
              maxLength={500}
              disabled={busy}
              placeholder={s.match.reasonPlaceholder}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
        )}
      </div>
    </StudentDialogFrame>
  );
}
