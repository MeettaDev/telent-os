"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";
import { closeCodes, codeMessage } from "./profile-codes";

export type ProfileWriteResult =
  | { ok: true; replayed?: boolean }
  | { ok: false; code: string; issues?: { path: string | (string | number)[]; code: string }[] };
export type ProfileFailure = Extract<ProfileWriteResult, { ok: false }>;

/**
 * 36.6: one staff profile write from a dialog mounted per open. A success toasts and closes; a student-state
 * code (gone, not signed up, deactivated) toasts and closes; every other failure stays inline and is returned
 * so the dialog can mark fields or reload her answers. Returns the failure, or null when it closed.
 */
export function useProfileForStudentWrite(
  run: () => Promise<ProfileWriteResult>,
  successText: (replayed: boolean) => string,
  onDone: () => void,
) {
  const { dictionary } = useLocale();
  const errors: Record<string, string> = dictionary.profileForStudent.errors;
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: run,
    // Success or not, the detail reloads (her answers may have changed under the dialog).
    onSettled: () => queryClient.invalidateQueries({ queryKey: studentKeys.all, refetchType: "all" }),
  });

  async function submit(): Promise<ProfileFailure | null> {
    if (mutation.isPending) return null;
    setError("");
    let result: ProfileWriteResult;
    try {
      result = await mutation.mutateAsync();
    } catch {
      setError(errors.failed);
      return null;
    }
    if (result.ok) {
      toast.success(successText(result.replayed === true));
      onDone();
      return null;
    }
    if (closeCodes.has(result.code)) {
      toast.error(
        result.code === "STUDENT_DEACTIVATED" ? dictionary.errors.studentDeactivated : codeMessage(errors, result.code),
      );
      onDone();
      return null;
    }
    setError(codeMessage(errors, result.code));
    return result;
  }

  return { submit, isPending: mutation.isPending, error, setError };
}
