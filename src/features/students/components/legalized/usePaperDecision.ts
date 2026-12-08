"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { decideSubmission } from "@/app/(workspace)/students/[studentId]/review/actions";
import { studentKeys } from "@/features/students/queries";
import type { PaperReviewInput } from "@/features/students/types/review";
import { useLocale } from "@/providers/locale-provider";
import { decideErrorText } from "../review/format";

type Kind = "approved" | "fix" | "reopen";

/**
 * Sends one paper decision. Resolves to a message to show beside the form, or null when it is done:
 * success, or a stale page that was refetched and shows its own notice (onNotice).
 */
export function usePaperDecision(
  onNotice: (message: string) => void,
  paperName: string,
) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.review;
  const p = t.legalized;
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  async function decide(input: PaperReviewInput, kind: Kind) {
    setPending(true);
    try {
      const result = await decideSubmission(input);
      if (result.ok) {
        onNotice("");
        await queryClient.invalidateQueries({ queryKey: studentKeys.all });
        const toastText =
          kind === "approved"
            ? p.approvedToast
            : kind === "fix"
              ? p.fixToast
              : p.reopenToast;
        toast.success(toastText.replace("{paper}", paperName));
        return null;
      }
      const code = result.code;
      if (
        code === "ALREADY_DECIDED" ||
        code === "STALE_ATTEMPT" ||
        code === "STAGE_COMPLETED" ||
        code === "PAPER_CHECKING"
      ) {
        await queryClient.invalidateQueries({ queryKey: studentKeys.all });
        const by = result.decidedBy;
        onNotice(
          code === "STALE_ATTEMPT"
            ? p.errors.staleAttempt
            : code === "STAGE_COMPLETED"
              ? p.errors.stageCompleted
              : code === "PAPER_CHECKING"
                ? p.errors.paperChecking
                : by
                  ? p.errors.alreadyDecided
                      .replace("{name}", by.name)
                      .replace(
                        "{decision}",
                        by.status === "approved"
                          ? t.passport.decisionApproved
                          : t.passport.decisionFix,
                      )
                  : p.errors.alreadyDecidedUnknown,
        );
        return null;
      }
      if (code === "REASON_REQUIRED") return p.errors.reasonRequired;
      if (code === "FEEDBACK_REQUIRED") return p.errors.feedbackRequired;
      if (code === "PAPER_NOT_IN_ATTEMPT" || code === "PAPER_SCOPE_MISMATCH")
        return p.errors.notInAttempt;
      if (code === "UNAUTHORIZED" || code === "NOT_FOUND")
        return p.errors.notAllowed;
      // 16.1: the student's account is closed.
      if (code === "STUDENT_DEACTIVATED") return dictionary.errors.studentDeactivated;
      return decideErrorText(t, code) ?? p.errors.generic;
    } catch {
      return p.errors.generic;
    } finally {
      setPending(false);
    }
  }
  return { decide, pending };
}
