import type { VisaCase } from "@/lib/server/visa-case";
import { bankFresh } from "@/shared/visa/reuse";
import { yangonToday } from "@/shared/checklist/status";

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

export type VisaRow = { key: VisaRowKey; badge: VisaBadge; detail: VisaDetail; action: VisaAction | null };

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

const reviewHref = (studentId: number, documentId: string) => `/students/${studentId}/review/${documentId}`;

export function visaRows(c: VisaCase, studentId: number): VisaRow[] {
  const { visaNumber, tbTest, visaPapers, embassySubmit, visaResult } = c.steps;
  const rows: VisaRow[] = [];

  if (visaNumber) {
    const a = visaNumber.appointment;
    rows.push({
      key: "embassy",
      badge: badgeOfStatus[visaNumber.status],
      detail: a
        ? { kind: "embassy", applicationNumber: a.details.applicationNumber, embassyAt: a.details.embassyAt, location: a.details.location }
        : { kind: "notAdded" },
      action: !a ? { kind: "addEmbassy" } : !embassySubmit?.hasAttempt && visaNumber.status !== "locked" ? { kind: "changeEmbassy" } : null,
    });
  }

  if (tbTest) {
    const attempt = tbTest.latestAttempt;
    const href = reviewHref(studentId, tbTest.documentId);
    rows.push({
      key: "tb",
      badge: badgeOfStatus[tbTest.status],
      detail: { kind: "tb", hospitalId: tbTest.hospitalId, attempt: attempt?.attempt ?? null },
      action:
        attempt && (attempt.status === "submitted" || attempt.status === "changes_requested")
          ? { kind: "openReview", href }
          : tbTest.status === "completed" && attempt
            ? { kind: "view", href }
            : null,
    });
  }

  if (visaPapers) {
    const href = reviewHref(studentId, visaPapers.documentId);
    rows.push({
      key: "papers",
      badge: badgeOfStatus[visaPapers.status],
      detail: { kind: "papers", ...visaPapers.counts },
      action:
        visaPapers.openAttempt || visaPapers.flagged
          ? { kind: "openReview", href }
          : visaPapers.status === "completed"
            ? { kind: "view", href }
            : null,
    });
  }

  if (embassySubmit) {
    rows.push({
      key: "handIn",
      badge: badgeOfStatus[embassySubmit.status],
      detail: embassySubmit.hasAttempt || embassySubmit.status === "completed"
        ? { kind: "handedIn", at: embassySubmit.handedInAt }
        : null,
      action:
        embassySubmit.status === "completed"
          ? { kind: "viewReceipt", href: reviewHref(studentId, embassySubmit.documentId) }
          : null,
    });
  }

  if (visaResult) {
    const r = visaResult.result;
    rows.push({
      key: "result",
      badge: r ? resultBadge[r.outcome] : visaResult.status === "locked" ? "locked" : "waiting",
      detail: r ? { kind: "result", outcome: r.outcome, at: r.recordedAt, issuedOn: "issuedOn" in r.details ? r.details.issuedOn : null } : visaResult.status === "locked" ? null : { kind: "waiting" },
      action: r
        ? c.arrivalHasActivity || visaResult.status === "locked"
          ? null
          : { kind: "changeResult" }
        : visaResult.status === "current"
          ? { kind: "recordResult" }
          : null,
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

/**
 * Result correction: true when the current result is More documents and the student has sent
 * visa papers since it was recorded, so saving More documents again asks for them again.
 */
export function resentSinceMoreDocuments(c: VisaCase): boolean {
  const result = c.steps.visaResult?.result;
  const sent = c.steps.visaPapers?.latestAttempt?.submittedAt;
  if (!result || result.outcome !== "more_documents" || !sent) return false;
  return new Date(sent).getTime() > new Date(result.recordedAt).getTime();
}
