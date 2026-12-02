"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";

/** Send plan, its pending state, and why it is disabled. `part` picks the header buttons or the notes above the form. */
export function PlanSendBar({
  part,
  studentId,
  canSend,
  pending,
  consultationDone,
  complete,
  locked,
  replacementVersion,
  nextVersion,
  answersRequest,
  error,
  onPrepare,
  onCancel,
  onSend,
}: {
  part: "actions" | "notes";
  studentId: number;
  canSend: boolean;
  pending: boolean;
  consultationDone: boolean;
  complete: boolean;
  locked: boolean;
  /** Version a send creates while a confirmed plan is unlocked for replacement; else null. */
  replacementVersion: number | null;
  /** The version a send would create. */
  nextVersion: number;
  /** A change request is open: sending answers it. */
  answersRequest: boolean;
  error: string | null;
  onPrepare: () => void;
  onCancel: () => void;
  onSend: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.plan;
  const c = dictionary.planChange;
  const hint = locked
    ? null
    : !consultationDone
      ? t.noConsultation
      : !complete
        ? t.sendNeeds
        : null;
  if (part === "actions")
    return (
      <>
        {locked && (
          <Button
            type="button"
            size="sm"
            className="rounded-full px-6 text-sm"
            onClick={onPrepare}
          >
            {c.prepare}
          </Button>
        )}
        {!locked && (
          <>
            {replacementVersion !== null && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-full px-4 text-sm"
                disabled={pending}
                onClick={onCancel}
              >
                {c.cancelReplace}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              className="rounded-full px-6 text-sm"
              disabled={!canSend || pending}
              aria-describedby={hint ? "plan-send-hint" : undefined}
              onClick={onSend}
            >
              {pending ? t.sending : t.send}
            </Button>
          </>
        )}
        {error && (
          <p
            role="alert"
            className="basis-full text-sm text-destructive xl:text-right"
          >
            {error}
          </p>
        )}
      </>
    );
  return (
    <>
      {hint && (
        <p id="plan-send-hint" className="text-sm text-muted-foreground">
          {hint}{" "}
          {!consultationDone && (
            <>
              <Link
                href={"/students/" + studentId}
                className="font-semibold underline"
              >
                {t.recordLink}
              </Link>
              {" · "}
              <Link href="/consultations" className="font-semibold underline">
                {t.consultationsLink}
              </Link>
            </>
          )}
        </p>
      )}
      {replacementVersion !== null && (
        <p role="status" className="text-sm text-muted-foreground">
          {c.replaceNote.replace("{version}", String(replacementVersion))}
        </p>
      )}
      {answersRequest && !locked && (
        <p role="status" className="text-sm text-muted-foreground">
          {c.answers.replace("{version}", String(nextVersion))}
        </p>
      )}
    </>
  );
}
