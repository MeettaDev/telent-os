"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { recordStepOutcome } from "@/app/(workspace)/students/step-record-actions";
import type { FlightDetails } from "@/features/students/lib/arrival-flight";
import { studentKeys } from "@/features/students/queries";
import type { RecordCode } from "@/lib/server/step-records";

// Saves one arrival_itinerary record (feature doc 12.1), like useVisaRecord: one save at a time,
// one requestId per distinct payload (a retry of the same submit replays), and the arrival card
// refetched whatever the result, because a failure can mean the data changed under the dialog.

export type FlightSaveInput = {
  stepId: string;
  studentId: number;
  details: FlightDetails;
  staffNote: string;
  expectedLatestId: string | null;
};

export type FlightSaveResult = { ok: true } | { ok: false; code: RecordCode | "failed" };

export function useFlightRecord() {
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const sent = useRef<{ key: string; id: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function save(input: FlightSaveInput): Promise<FlightSaveResult | null> {
    if (busy.current) return null;
    busy.current = true;
    setPending(true);
    const key = JSON.stringify(input);
    const requestId = sent.current?.key === key ? sent.current.id : crypto.randomUUID();
    sent.current = { key, id: requestId };
    let result: FlightSaveResult;
    try {
      const response = await recordStepOutcome({
        stepId: input.stepId,
        studentId: input.studentId,
        kind: "arrival_itinerary",
        outcome: null,
        details: input.details,
        ...(input.staffNote.trim() ? { staffNote: input.staffNote } : {}),
        requestId,
        expectedLatestId: input.expectedLatestId,
      });
      result = response.ok ? { ok: true } : { ok: false, code: response.code };
      // A definite answer ends this request; the next submit starts a new one.
      sent.current = null;
    } catch {
      result = { ok: false, code: "failed" };
    }
    void queryClient.invalidateQueries({ queryKey: studentKeys.arrival(input.studentId) });
    // The first itinerary row counts as Arrival activity: the Visa card drops Change result (11.2).
    void queryClient.invalidateQueries({ queryKey: studentKeys.visa(input.studentId) });
    busy.current = false;
    setPending(false);
    return result;
  }

  return { save, pending };
}
