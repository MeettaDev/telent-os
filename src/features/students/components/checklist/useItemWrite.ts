"use client";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

type Result = { ok: true } | { ok: false; code: string };

/**
 * One staff write on a staff-added step (Set appointment, Mark done, Undo done) from a dialog mounted per
 * open: one requestId per open, kept across retries, renewed after REQUEST_REUSED. Every answer refetches the
 * student's data. "Someone changed it already" codes toast and close; the rest stay inline.
 */
export function useItemWrite(run: (requestId: string) => Promise<Result>, successText: string, onDone: () => void) {
  const { dictionary } = useLocale();
  const t = dictionary.students.items.errors;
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
      toast.success(successText);
      onDone();
      return;
    }
    const { code } = result;
    if (code === "STALE" || code === "STEP_NOT_OPEN" || code === "NOT_FOUND" || code === "STUDENT_DEACTIVATED") {
      toast.error(t[code]);
      onDone();
      return;
    }
    if (code === "REQUEST_REUSED") requestId.current = crypto.randomUUID();
    setError(code === "UNAUTHORIZED" || code === "INVALID" || code === "REQUEST_REUSED" ? t[code] : t.failed);
  }

  return { submit, isPending: mutation.isPending, error };
}
