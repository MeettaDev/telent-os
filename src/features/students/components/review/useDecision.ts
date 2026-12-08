"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { decideSubmission } from "@/app/(workspace)/students/[studentId]/review/actions";
import { studentKeys } from "@/features/students/queries";
import type { ReviewInput } from "@/features/students/types/review";
import { useLocale } from "@/providers/locale-provider";
import { decideErrorText } from "./format";

type Kind = "approved" | "fix" | "newCopy";

/**
 * Sends one decision. Resolves to a message to show beside the form (a rule the form should have caught),
 * or null when it is done: success, or a stale page that was refetched and shows its own notice.
 */
export function useDecision(
  onNotice: (message: string) => void,
  docName: string,
  checkCount: number,
) {
  const { dictionary } = useLocale();
  const p = dictionary.studentWorkspace.review.passport;
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  async function decide(input: ReviewInput, kind: Kind) {
    setPending(true);
    try {
      const result = await decideSubmission(input);
      if (result.ok) {
        onNotice("");
        // Review, student detail, checklist and the My Work counts all sit under this key.
        await queryClient.invalidateQueries({ queryKey: studentKeys.all });
        toast.success(
          kind === "approved"
            ? p.approvedToast.replace("{doc}", docName)
            : kind === "fix"
              ? p.fixToast
              : p.newCopyToast,
        );
        return null;
      }
      const code = result.code;
      if (code === "ALREADY_DECIDED" || code === "STALE_ATTEMPT") {
        await queryClient.invalidateQueries({ queryKey: studentKeys.all });
        const by = result.decidedBy;
        onNotice(
          code === "STALE_ATTEMPT"
            ? p.errors.staleAttempt
            : by
              ? p.errors.alreadyDecided
                  .replace("{name}", by.name)
                  .replace(
                    "{decision}",
                    by.status === "approved"
                      ? p.decisionApproved
                      : p.decisionFix,
                  )
              : p.errors.alreadyDecidedUnknown,
        );
        return null;
      }
      if (code === "CHECKS_INCOMPLETE") return p.errors.checksIncomplete.replace("{count}", String(checkCount));
      if (code === "REASON_REQUIRED") return p.errors.reasonRequired;
      if (code === "FEEDBACK_REQUIRED") return p.errors.feedbackRequired;
      if (code === "UNAUTHORIZED" || code === "NOT_FOUND")
        return p.errors.notAllowed;
      // 16.1: the student's account is closed.
      if (code === "STUDENT_DEACTIVATED") return dictionary.errors.studentDeactivated;
      return decideErrorText(dictionary.studentWorkspace.review, code) ?? p.errors.generic;
    } catch {
      return p.errors.generic;
    } finally {
      setPending(false);
    }
  }
  return { decide, pending };
}
