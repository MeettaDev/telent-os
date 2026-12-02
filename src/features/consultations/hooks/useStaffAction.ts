"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { consultationKeys } from "@/features/consultations/queries";
import { studentKeys } from "@/features/students/queries";

type Result = { ok: true } | { ok: false; code: string };

/**
 * Runs one staff action at a time: success toast, error code mapped through `errors` (needs a `failed`
 * entry) and toasted unless `quiet`, then always refetches (a failure can mean the data changed under us).
 * `run` resolves to the error message, or null on success; `pending` is the running step.
 */
export function useStaffAction<Step extends string>(
  errors: Record<string, string>,
) {
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState<Step | null>(null);

  async function run(
    step: Step,
    call: () => Promise<Result>,
    done: string,
    { quiet = false, missingIsDone = false } = {},
  ): Promise<string | null> {
    if (busy.current) return errors.failed;
    busy.current = true;
    setPending(step);
    let message: string | null = null;
    try {
      const result = await call();
      if (result.ok || (missingIsDone && result.code === "NOT_FOUND"))
        toast.success(done);
      else message = errors[result.code] ?? errors.failed;
    } catch {
      message = errors.failed;
    }
    if (message && !quiet) toast.error(message);
    busy.current = false;
    setPending(null);
    // Booking changes move a student's consultation status and open booking (list, detail, My Work).
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: consultationKeys.all }),
      queryClient.invalidateQueries({ queryKey: studentKeys.all }),
    ]);
    return message;
  }

  return { run, pending };
}
