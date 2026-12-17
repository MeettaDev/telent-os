"use client";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

type Result = { ok: true; unchanged?: boolean } | { ok: false; code: string };

/**
 * 36.4: one staff confirm or choice from a dialog mounted per open: one requestId per open, kept across
 * retries. "Someone already did this" codes (STALE, STEP_NOT_OPEN, NOT_FOUND, REQUEST_REUSED) toast, refetch
 * and close; the rest stay inline. A hospital choice equal to the latest one writes nothing and closes quietly.
 */
export function useConfirmForStudentWrite(
  run: (requestId: string) => Promise<Result>,
  successText: string,
  onDone: () => void,
  /** The hospital choice: INVALID means its frozen list is out of date, so it refetches and closes like a conflict. */
  invalidIsConflict = false,
) {
  const { dictionary } = useLocale();
  const t = dictionary.confirmForStudent.errors;
  const queryClient = useQueryClient();
  const requestId = useRef(crypto.randomUUID());
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: () => run(requestId.current),
    onSettled: () => queryClient.invalidateQueries({ queryKey: studentKeys.all, refetchType: "all" }),
  });

  async function submit() {
    if (mutation.isPending) return;
    setError("");
    let result: Result;
    try {
      result = await mutation.mutateAsync();
    } catch {
      setError(t.failed);
      return;
    }
    if (result.ok) {
      if (!result.unchanged) toast.success(successText);
      onDone();
      return;
    }
    switch (result.code) {
      case "STALE":
      case "STEP_NOT_OPEN":
      case "NOT_FOUND":
      case "REQUEST_REUSED":
        toast.error(t.conflict);
        onDone();
        return;
      case "STUDENT_DEACTIVATED":
        toast.error(dictionary.errors.studentDeactivated);
        onDone();
        return;
      case "REQUIRED_PAPERS_MISSING":
        setError(t.papersMissing);
        return;
      case "UNAUTHORIZED":
        setError(t.unauthorized);
        return;
      case "INVALID":
        if (invalidIsConflict) {
          toast.error(t.conflict);
          onDone();
          return;
        }
        setError(t.invalid);
        return;
      default:
        setError(t.failed);
    }
  }

  return { submit, isPending: mutation.isPending, error };
}
