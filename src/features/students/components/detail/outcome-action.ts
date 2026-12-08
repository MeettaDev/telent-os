"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { consultationKeys } from "@/features/consultations/queries";
import type {
  OutcomeErrorCode,
  OutcomeResult,
} from "@/features/students/lib/consultation-outcome";
import { studentKeys } from "@/features/students/queries";

// Shared by the Record outcome sheet and the Reschedule dialog (feature doc 02.7).

export type OutcomeFailure = { ok: false; code: OutcomeErrorCode | "NETWORK" };

export const hourLabel = (hour: number) => String(hour).padStart(2, "0") + ":00";

export function yangonHour() {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: "Asia/Yangon",
    }).format(new Date()),
  );
}

/** The state changed under the form: it shows the error, closes, and the page refetches. */
export const staleCodes: ReadonlyArray<OutcomeErrorCode | "NETWORK"> = [
  "BOOKING_CHANGED",
  "NOT_STARTED",
  "NOT_FOUND",
  "NO_JOURNEY",
  "OPEN_BOOKING",
  "ALREADY_DONE",
  // 16.1: the student's account is closed (a move or walk-in).
  "STUDENT_DEACTIVATED",
];

/**
 * Runs one save at a time (a second call while one runs returns null). Whatever the result, student
 * and consultation data are refetched: a failure can mean the data changed under us.
 */
export function useOutcomeSave() {
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);

  async function save(
    call: () => Promise<OutcomeResult>,
  ): Promise<OutcomeResult | OutcomeFailure | null> {
    if (busy.current) return null;
    busy.current = true;
    setPending(true);
    let result: OutcomeResult | OutcomeFailure;
    try {
      result = await call();
    } catch {
      result = { ok: false, code: "NETWORK" };
    }
    void queryClient.invalidateQueries({ queryKey: studentKeys.all });
    void queryClient.invalidateQueries({ queryKey: consultationKeys.all });
    busy.current = false;
    setPending(false);
    return result;
  }

  return { save, pending };
}

/**
 * The message for an error code; a network failure reads as the generic one. STUDENT_DEACTIVATED
 * (16.1) reads `closed`, the shared `errors.studentDeactivated`.
 */
export const errorMessage = (
  errors: Record<string, string>,
  code: OutcomeErrorCode | "NETWORK",
  closed: string,
) => (code === "STUDENT_DEACTIVATED" ? closed : (errors[code] ?? errors.failed));
