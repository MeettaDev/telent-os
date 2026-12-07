"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { recordStepOutcome } from "@/app/(workspace)/students/step-record-actions";
import { studentKeys } from "@/features/students/queries";
import type { RecordCode } from "@/lib/server/step-records";

// Saves one visa step record for the embassy details and result dialogs (feature doc 11.2):
// one save at a time, one requestId per distinct payload (a retry of the same submit replays,
// an edited one is a new request), and the student data refetched whatever the result, because
// a failure can mean the data changed under the dialog.

export type VisaSaveInput = {
  stepId: string;
  kind: "visa_appointment" | "visa_result";
  outcome?: string;
  details: Record<string, unknown>;
  staffNote?: string | null;
  expectedLatestId: string | null;
};

export type VisaSaveResult = { ok: true } | { ok: false; code: RecordCode | "failed" };

export function useVisaRecord() {
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const sent = useRef<{ key: string; id: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function save(input: VisaSaveInput): Promise<VisaSaveResult | null> {
    if (busy.current) return null;
    busy.current = true;
    setPending(true);
    const key = JSON.stringify(input);
    const requestId = sent.current?.key === key ? sent.current.id : crypto.randomUUID();
    sent.current = { key, id: requestId };
    let result: VisaSaveResult;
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
    return result;
  }

  return { save, pending };
}
