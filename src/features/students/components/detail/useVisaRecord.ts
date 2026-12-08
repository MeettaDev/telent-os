"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { recordStepOutcome } from "@/app/(workspace)/students/step-record-actions";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";
import type { RecordCode } from "@/lib/server/step-records";

// Saves one visa step record for the embassy details and result dialogs (feature doc 11.2):
// one save at a time, one requestId per distinct payload (a retry of the same submit replays,
// an edited one is a new request), and the student data refetched whatever the result, because
// a failure can mean the data changed under the dialog. Saved: toast and close. STALE: toast and
// reload the dialog on the latest. A refusal that ends the dialog: toast and close. Anything else
// comes back as the form's error message.

export type VisaSaveInput = {
  stepId: string;
  kind: "visa_appointment" | "visa_result";
  outcome?: string;
  details: Record<string, unknown>;
  staffNote?: string | null;
  expectedLatestId: string | null;
};

type SaveResult = { ok: true } | { ok: false; code: RecordCode | "failed" };

const CLOSE_ON: readonly string[] = [
  "STEP_NOT_OPEN",
  "LOCKED_AFTER_HAND_IN",
  "LOCKED_AFTER_ARRIVAL",
  "NOT_FOUND",
  "UNAUTHORIZED",
  "STUDENT_DEACTIVATED",
];

export function useVisaRecord({
  saved,
  errors,
  onClose,
  onStale,
}: {
  saved: string;
  /** Message per refusal code; `failed` is the fallback. */
  errors: Record<string, string> & { failed: string };
  onClose: () => void;
  onStale: () => void;
}) {
  const queryClient = useQueryClient();
  const { dictionary } = useLocale();
  const busy = useRef(false);
  const sent = useRef<{ key: string; id: string } | null>(null);
  const [pending, setPending] = useState(false);

  /** Null when handled (or a save is already running); otherwise the form's error message. */
  async function save(input: VisaSaveInput): Promise<string | null> {
    if (busy.current) return null;
    busy.current = true;
    setPending(true);
    const key = JSON.stringify(input);
    const requestId = sent.current?.key === key ? sent.current.id : crypto.randomUUID();
    sent.current = { key, id: requestId };
    let result: SaveResult;
    try {
      const response = await recordStepOutcome({
        stepId: input.stepId,
        kind: input.kind,
        ...(input.outcome ? { outcome: input.outcome } : {}),
        details: input.details,
        ...(input.staffNote ? { staffNote: input.staffNote } : {}),
        requestId,
        expectedLatestId: input.expectedLatestId,
      });
      result = response.ok ? { ok: true } : { ok: false, code: response.code };
      // A definite answer ends this request; the next submit starts a new one.
      sent.current = null;
    } catch {
      result = { ok: false, code: "failed" };
    }
    void queryClient.invalidateQueries({ queryKey: studentKeys.all });
    busy.current = false;
    setPending(false);
    if (result.ok) {
      toast.success(saved);
      onClose();
      return null;
    }
    // 16.1: the closed-account copy is shared, not a visa error.
    const message =
      result.code === "STUDENT_DEACTIVATED" ? dictionary.errors.studentDeactivated : (errors[result.code] ?? errors.failed);
    if (result.code === "STALE" || CLOSE_ON.includes(result.code)) {
      toast.error(message);
      if (result.code === "STALE") onStale();
      else onClose();
      return null;
    }
    return message;
  }

  return { save, pending };
}
