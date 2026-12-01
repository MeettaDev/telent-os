"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";

/** Send plan, its pending state, and why it is disabled. */
export function PlanSendBar({
  studentId,
  canSend,
  pending,
  consultationDone,
  complete,
  locked,
  error,
  onSend,
}: {
  studentId: number;
  canSend: boolean;
  pending: boolean;
  consultationDone: boolean;
  complete: boolean;
  locked: boolean;
  error: string | null;
  onSend: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.plan;
  const hint = locked
    ? null
    : !consultationDone
      ? t.noConsultation
      : !complete
        ? t.sendNeeds
        : null;
  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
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
      {!locked && (
        <Button
          type="button"
          size="sm"
          className="text-sm"
          disabled={!canSend || pending}
          aria-describedby={hint ? "plan-send-hint" : undefined}
          onClick={onSend}
        >
          {pending ? t.sending : t.send}
        </Button>
      )}
    </div>
  );
}
