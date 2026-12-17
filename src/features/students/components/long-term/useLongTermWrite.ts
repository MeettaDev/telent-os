"use client";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { studentKeys } from "@/features/students/queries";
import { yangonDate } from "@/features/students/lib/detail-labels";
import { useLocale } from "@/providers/locale-provider";

type Result = { ok: true } | { ok: false; error: string; opensOn?: string };

/**
 * One staff write from a dialog mounted per open: one requestId per open, kept across retries,
 * renewed after REQUEST_REUSED. "Someone already did this" cases toast, refetch and close; the
 * rest stay inline so staff can fix the input.
 */
export function useLongTermWrite(
  run: (requestId: string) => Promise<Result>,
  successText: string,
  onDone: () => void,
  /** Inline text for specific result codes (36.3: the paper upload's issue-date refusals). */
  messages: Partial<Record<string, string>> = {},
) {
  const { dictionary } = useLocale();
  const t = dictionary.longTermPage.errors;
  const queryClient = useQueryClient();
  const requestId = useRef(crypto.randomUUID());
  const [error, setError] = useState("");
  // Any result refetches: a conflict shows the real state, and a stage move changes the lists.
  const mutation = useMutation({
    mutationFn: () => run(requestId.current),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: studentKeys.all, refetchType: "all" }),
  });

  function describe(result: Extract<Result, { ok: false }>) {
    const own = messages[result.error];
    if (own) return own;
    switch (result.error) {
      case "NOT_YET_OPEN":
        return t.notYetOpen.replace("{date}", () =>
          result.opensOn ? yangonDate(`${result.opensOn}T12:00:00+06:30`) : "",
        );
      case "BELOW_TARGET":
        return t.belowTarget;
      case "LATER_STEP_STARTED":
        return t.laterStepStarted;
      case "NOT_REMOVABLE":
        return t.notRemovable;
      case "SESSION_NOT_AVAILABLE":
        return t.sessionGone;
      case "ISSUE_DATE_REQUIRED":
      case "ISSUE_DATE_INVALID":
        return t.issueDate;
      case "FILE_NOT_OWNED":
        return t.fileNotOwned;
      case "HOSPITAL_REQUIRED":
        return dictionary.reviewUpload.hospitalFirst;
      case "STUDENT_SEND_WAITING":
        return ""; // the upload dialog asks first and resends
      case "REQUEST_REUSED":
        requestId.current = crypto.randomUUID();
        return t.reused;
      default:
        return t.failed;
    }
  }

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
    } else if (["STALE", "STEP_NOT_OPEN", "NOT_FOUND", "ALREADY_REGISTERED", "CERTIFICATE_HELD", "PAPER_MISSING", "PAPER_CHECKING", "PAPER_ALREADY_APPROVED", "PAPER_REUSED"].includes(result.error)) {
      toast.error(t.conflict);
      onDone();
    } else if (result.error === "READ_ONLY" || result.error === "STUDENT_DEACTIVATED") {
      toast.error(dictionary.errors.studentDeactivated);
      onDone();
    } else {
      setError(describe(result));
    }
  }

  return { submit, isPending: mutation.isPending, error };
}
