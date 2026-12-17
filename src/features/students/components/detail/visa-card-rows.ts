import type { VisaCase } from "@/lib/server/visa-case";
import { bankFresh } from "@/shared/visa/reuse";
import { yangonToday, type WorkflowStatus } from "@/shared/checklist/status";

// What the Visa card shows (feature doc 11.2, "Where it lives" and "Badges per state"): one row
// per step, derived from the case the server sent. Pure, so node --test covers it.

export type VisaRowKey = "embassy" | "tb" | "papers" | "handIn" | "result";

export type VisaBadge =
  | "locked"
  | "todo"
  | "checking"
  | "fixNeeded"
  | "done"
  | "issued"
  | "moreDocuments"
  | "refused"
  | "waiting";

export type VisaAction =
  | { kind: "addEmbassy" }
  | { kind: "changeEmbassy" }
  | { kind: "openReview"; href: string }
  | { kind: "view"; href: string }
  | { kind: "viewReceipt"; href: string }
  | { kind: "sendForStudent" }
  | { kind: "finishPapers"; disabled: boolean }
  | { kind: "chooseHospital" }
  | { kind: "recordResult" }
  | { kind: "changeResult" };

export type VisaDetail =
  | { kind: "notAdded" }
  | { kind: "embassy"; applicationNumber: string; embassyAt: string; location: { en: string; mm?: string } }
  | { kind: "tb"; hospitalId: string | null; attempt: number | null }
  | { kind: "papers"; approved: number; total: number; reused: number }
  | { kind: "handedIn"; at: string | null }
  | { kind: "result"; outcome: "issued" | "more_documents" | "refused"; at: string; issuedOn: string | null }
  | { kind: "waiting" }
  | null;

/** `confirm` is the 36.4 "for student" pill; it sits beside `action`, never in place of it. */
export type VisaRow = { key: VisaRowKey; stepId: string; status: WorkflowStatus; badge: VisaBadge; detail: VisaDetail; action: VisaAction | null; confirm: VisaAction | null };

const badgeOfStatus = {
  locked: "locked",
  current: "todo",
  submitted: "checking",
  changes_requested: "fixNeeded",
  completed: "done",
} as const satisfies Record<string, VisaBadge>;

const resultBadge = {
  issued: "issued",
  more_documents: "moreDocuments",
  refused: "refused",
} as const satisfies Record<string, VisaBadge>;

const open = (status: WorkflowStatus) => status === "current" || status === "changes_requested";

const reviewHref = (studentId: number, documentId: string) => `/students/${studentId}/review/${documentId}`;

export function visaRows(c: VisaCase, studentId: number): VisaRow[] {
  const { visaNumber, tbTest, visaPapers, embassySubmit, visaResult } = c.steps;
  const rows: VisaRow[] = [];

  if (visaNumber) {
    const a = visaNumber.appointment;
    rows.push({
      key: "embassy",
      stepId: visaNumber.stepId,
      status: visaNumber.status,
      badge: badgeOfStatus[visaNumber.status],
      detail: a
        ? { kind: "embassy", applicationNumber: a.details.applicationNumber, embassyAt: a.details.embassyAt, location: a.details.location }
        : { kind: "notAdded" },
      action: !a ? { kind: "addEmbassy" } : !embassySubmit?.hasAttempt && visaNumber.status !== "locked" ? { kind: "changeEmbassy" } : null,
      confirm: null,
    });
  }

  if (tbTest) {
    const attempt = tbTest.latestAttempt;
    const href = reviewHref(studentId, tbTest.documentId);
    rows.push({
      key: "tb",
      stepId: tbTest.stepId,
      status: tbTest.status,
      badge: badgeOfStatus[tbTest.status],
      detail: { kind: "tb", hospitalId: tbTest.hospitalId, attempt: attempt?.attempt ?? null },
      action:
        (attempt && (attempt.status === "submitted" || attempt.status === "changes_requested")) ||
        // 36.1 Q7: an open TB step opens its review page with no attempt too (staff upload there).
        (!attempt && (tbTest.status === "current" || tbTest.status === "changes_requested"))
          ? { kind: "openReview", href }
          : tbTest.status === "completed" && attempt
            ? { kind: "view", href }
            : null,
      // 36.4: Choose hospital while the step is open and no attempt waits.
      confirm: open(tbTest.status) && !tbTest.openAttempt ? { kind: "chooseHospital" } : null,
    });
  }

  if (visaPapers) {
    const href = reviewHref(studentId, visaPapers.documentId);
    rows.push({
      key: "papers",
      stepId: visaPapers.stepId,
      status: visaPapers.status,
      badge: badgeOfStatus[visaPapers.status],
      detail: { kind: "papers", ...visaPapers.counts },
      action:
        visaPapers.openAttempt || visaPapers.flagged
          ? { kind: "openReview", href }
          : visaPapers.status === "completed"
            ? { kind: "view", href }
            : null,
      // 36.4: Finish papers, disabled until every required paper is Approved.
      confirm:
        open(visaPapers.status) && !visaPapers.openAttempt
          ? { kind: "finishPapers", disabled: !visaPapers.requiredApproved }
          : null,
    });
  }

  if (embassySubmit) {
    rows.push({
      key: "handIn",
      stepId: embassySubmit.stepId,
      status: embassySubmit.status,
      badge: badgeOfStatus[embassySubmit.status],
      detail: embassySubmit.hasAttempt || embassySubmit.status === "completed"
        ? { kind: "handedIn", at: embassySubmit.handedInAt }
        : null,
      action:
        embassySubmit.status === "completed"
          ? { kind: "viewReceipt", href: reviewHref(studentId, embassySubmit.documentId) }
          : embassySubmit.send
            ? { kind: "sendForStudent" } // 36.2: the hand-in is current
            : null,
      confirm: null,
    });
  }

  if (visaResult) {
    const r = visaResult.result;
    rows.push({
      key: "result",
      stepId: visaResult.stepId,
      status: visaResult.status,
      badge: r ? resultBadge[r.outcome] : visaResult.status === "locked" ? "locked" : "waiting",
      detail: r ? { kind: "result", outcome: r.outcome, at: r.recordedAt, issuedOn: "issuedOn" in r.details ? r.details.issuedOn : null } : visaResult.status === "locked" ? null : { kind: "waiting" },
      action: r
        ? c.arrivalHasActivity || visaResult.status === "locked"
          ? null
          : { kind: "changeResult" }
        : visaResult.status === "current"
          ? { kind: "recordResult" }
          : null,
      confirm: null,
    });
  }

  return rows;
}

/**
 * Embassy details correction: true when the visa papers are completed and the approved bank
 * certificate falls outside the 30-day window of `newDate` (YYYY-MM-DD). Informational only.
 */
export function bankWarningFor(c: VisaCase, newDate: string, today: string = yangonToday()): boolean {
  const papers = c.steps.visaPapers;
  if (!papers || papers.status !== "completed" || papers.bankIssuedOn === null || !newDate) return false;
  return !bankFresh(papers.bankIssuedOn, { embassyDate: newDate }, today);
}
