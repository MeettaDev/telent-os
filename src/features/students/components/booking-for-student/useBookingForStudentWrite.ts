"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { consultationKeys } from "@/features/consultations/queries";
import { studentKeys } from "@/features/students/queries";
import { conflictCodes } from "./conflict-codes";
import { useLocale } from "@/providers/locale-provider";

/** The student's own open booking, as the server returns it with BOOKING_EXISTS. */
export type ExistingBooking = {
  id: string;
  startsAt: string;
  mode: "online" | "office";
  status: string;
  purpose: "consultation" | "interview_practice";
};
export type WriteResult = { ok: true } | { ok: false; code: string; openBooking?: ExistingBooking | null };


/**
 * 36.5: one staff booking or plan write from a dialog mounted per open. The dialog freezes its ids and
 * versions at open, so a refetch under it never moves what it sends. Retry is safe: a replay is the server's.
 * Returns the inline failure (so the dialog can reload its slots or offer Move), or null when it closed.
 */
export function useBookingForStudentWrite(run: () => Promise<WriteResult>, successText: string, onDone: () => void) {
  const { dictionary } = useLocale();
  const t = dictionary.bookingForStudent.errors;
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: run,
    // The Consultations page lists both purposes and never refetches on its own (staleTime Infinity).
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: studentKeys.all, refetchType: "all" }),
        queryClient.invalidateQueries({ queryKey: consultationKeys.all }),
      ]),
  });

  async function submit(): Promise<Extract<WriteResult, { ok: false }> | null> {
    if (mutation.isPending) return null;
    setError("");
    let result: WriteResult;
    try {
      result = await mutation.mutateAsync();
    } catch {
      setError(t.failed);
      return null;
    }
    if (result.ok) {
      toast.success(successText);
      onDone();
      return null;
    }
    if (conflictCodes.has(result.code)) {
      toast.error(t.conflict);
      onDone();
      return null;
    }
    if (result.code === "STUDENT_DEACTIVATED") {
      toast.error(dictionary.errors.studentDeactivated);
      onDone();
      return null;
    }
    const inline: Record<string, string> = t;
    setError(inline[result.code] ?? t.failed);
    return result;
  }

  return { submit, isPending: mutation.isPending, error };
}
