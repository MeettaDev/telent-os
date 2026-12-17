import type {
  ApplicationRecord,
  ApplicationStepRead,
  ApplicationCase,
  Attempt,
} from "./application-types";

// What the University application card shows (10.2 doc, "Card rows"): pure, so node --test covers it.
// Copy and sheets stay in the component; this only decides which line, button and badge.

export type ButtonId =
  | "openReview" | "view" | "recordSent" | "changeSent" | "recordInterview" | "changeInterview"
  | "recordResult" | "changeResult" | "changeInvoice" | "recordCertificate" | "changeCertificate"
  | "history" | "sendForStudent" | "bookPractice" | "movePractice" | "cancelBooking" | "viewInvoice" | "viewReceipt" | "viewCertificate";
export type RowButton = { id: ButtonId; href?: string; disabled?: boolean };

export type RowLine =
  | { kind: "writing"; doc: "selfIntroduction" | "studyPlan"; attempt: Attempt | null; button: RowButton | null }
  | { kind: "toSend" }
  | { kind: "sent"; date: string; number: string | null }
  | { kind: "practice"; state: "none" | "booked" | "missed" | "done"; at?: string; mode?: "office" | "online"; by?: string | null }
  | { kind: "interview"; date: string | null }
  | { kind: "result"; state: "waiting" | "rejected" | "accepted"; date?: string }
  | { kind: "invoice"; amountMinor: number; currency: string; payBy: string; button: RowButton | null }
  | { kind: "receipt"; sentAt: string | null; button: RowButton | null }
  | { kind: "certificate"; date: string; button: RowButton | null }
  | { kind: "certificateWaiting" };

export type CardRow = {
  key: "writing" | "send" | "interview" | "result" | "tuition";
  step: ApplicationStepRead | undefined;
  done: boolean;
  lines: RowLine[];
  buttons: RowButton[];
  /** Records the History button opens (the step's rows). */
  records: ApplicationRecord[];
};

export type CardBadge =
  | "locked" | "writing" | "checking" | "toSend" | "interview" | "waitingResult"
  | "notAccepted" | "tuition" | "certificateToRecord" | "done";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const byKind = (records: ApplicationRecord[], kind: ApplicationRecord["kind"]) =>
  records.find((r) => r.kind === kind);

export const reviewHref = (studentId: number, documentId: string) =>
  `/students/${studentId}/review/${documentId}`;

const reviewId = { selfIntroduction: "self-introduction", studyPlan: "study-plan" } as const;

/** 36.1 Q7: with no attempt yet, a current or changes_requested step still opens its review page (staff upload there). */
function writingButton(
  studentId: number,
  doc: keyof typeof reviewId,
  attempt: Attempt | null,
  stepStatus: ApplicationStepRead["status"] | undefined,
): RowButton | null {
  const href = reviewHref(studentId, reviewId[doc]);
  if (!attempt) return stepStatus === "current" || stepStatus === "changes_requested" ? { id: "openReview", href } : null;
  return attempt.status === "approved" ? { id: "view", href } : { id: "openReview", href };
}

export function applicationRows(task: ApplicationCase, studentId: number): CardRow[] {
  const step = (key: string) => task.steps.find((s) => s.key === key);
  const of = (key: ApplicationRecord["stepKey"]) => task.records.filter((r) => r.stepKey === key);
  const recs = {
    submit: of("application-submit"),
    interview: of("school-interview"),
    result: of("application-result"),
    tuition: of("acceptance-tuition"),
  };
  const intro = step("application-introduction");
  const submit = step("application-submit");
  const interview = step("school-interview");
  const result = step("application-result");
  const tuition = step("acceptance-tuition");
  const { selfIntroduction, studyPlan, tuitionReceipt } = task.attempts;
  const done = (s: ApplicationStepRead | undefined) => s?.status === "completed";
  const history: RowButton = { id: "history" };

  const sent = byKind(recs.submit, "application_sent");
  const schoolInterview = byKind(recs.interview, "school_interview");
  const practiceDone = byKind(recs.interview, "practice_done");
  const resultRow = byKind(recs.result, "application_result");
  const invoice = byKind(recs.tuition, "tuition_invoice");
  const certificate = byKind(recs.tuition, "admission_certificate");

  const rows: CardRow[] = [];
  rows.push({
    key: "writing", step: intro, done: done(intro), records: [], buttons: [],
    lines: [
      { kind: "writing", doc: "selfIntroduction", attempt: selfIntroduction, button: writingButton(studentId, "selfIntroduction", selfIntroduction, step("self-introduction")?.status) },
      { kind: "writing", doc: "studyPlan", attempt: studyPlan, button: writingButton(studentId, "studyPlan", studyPlan, step("study-plan")?.status) },
    ],
  });

  rows.push({
    key: "send", step: submit, done: done(submit), records: recs.submit,
    lines: sent
      ? [{ kind: "sent", date: str(sent.details.sentOn), number: str(sent.details.applicationNumber) || null }]
      : [{ kind: "toSend" }],
    buttons: [
      !sent
        ? { id: "recordSent", disabled: submit?.status !== "current" }
        : // Change until school-interview has any record (practice_done included).
          { id: "changeSent", disabled: recs.interview.length > 0 },
      ...(sent ? [history] : []),
    ],
  });

  const practice = task.practice.open ?? task.practice.bookings[0] ?? null;
  rows.push({
    key: "interview", step: interview, done: done(interview), records: recs.interview,
    lines: [
      practiceDone
        ? { kind: "practice", state: "done", at: practiceDone.recordedAt, by: practiceDone.recordedBy.name }
        : practice?.status === "no_show"
          ? { kind: "practice", state: "missed", at: practice.startsAt }
          : practice && (practice.status === "scheduled" || practice.status === "delayed")
            ? { kind: "practice", state: "booked", at: practice.startsAt, mode: practice.mode === "online" ? "online" : "office" }
            : { kind: "practice", state: "none" },
      { kind: "interview", date: schoolInterview ? str(schoolInterview.details.interviewOn) : null },
    ],
    buttons: [
      !schoolInterview
        ? { id: "recordInterview", disabled: interview?.status !== "current" }
        : { id: "changeInterview", disabled: recs.result.length > 0 },
      ...(recs.interview.length ? [history] : []),
    ],
  });

  const accepted = resultRow?.outcome === "accepted";
  const rejected = resultRow?.outcome === "rejected";
  // Change result until the receipt has an attempt or the certificate is recorded.
  // The receipt step started (submitted or completed) counts even without an attempt on this checklist.
  const receiptStep = step("tuition-receipt")?.status;
  const resultLocked = !!tuitionReceipt || !!certificate || receiptStep === "submitted" || receiptStep === "completed";
  rows.push({
    key: "result", step: result, done: done(result), records: recs.result,
    lines: [
      accepted ? { kind: "result", state: "accepted", date: str(resultRow.details.decidedOn) }
        : rejected ? { kind: "result", state: "rejected", date: str(resultRow.details.decidedOn) }
          : { kind: "result", state: "waiting" },
    ],
    buttons: [
      resultRow
        ? { id: "changeResult", disabled: resultLocked }
        : { id: "recordResult", disabled: result?.status !== "current" },
      ...(resultRow ? [history] : []),
    ],
  });

  const file = (r: ApplicationRecord | undefined) => r?.files[0]?.url ?? undefined;
  const link = (id: ButtonId, href: string | undefined): RowButton | null => (href ? { id, href } : null);
  // After Accepted -> Not accepted tuition is locked again: the old invoice row stays in the history only.
  const tuitionOpen = tuition?.status !== "locked" && accepted;
  const lines: RowLine[] = [];
  if (tuitionOpen && invoice)
    lines.push({
      kind: "invoice",
      amountMinor: Number(invoice.details.amountMinor) || 0,
      currency: str(invoice.details.currency),
      payBy: str(invoice.details.payBy),
      button: link("viewInvoice", file(invoice)),
    });
  if (tuitionOpen && (invoice || tuitionReceipt))
    lines.push({
      kind: "receipt",
      sentAt: tuitionReceipt?.submittedAt ?? null,
      button: link("viewReceipt", tuitionReceipt?.files[0]?.url ?? undefined),
    });
  if (tuitionOpen && certificate)
    lines.push({ kind: "certificate", date: str(certificate.details.receivedOn), button: link("viewCertificate", file(certificate)) });
  else if (tuitionOpen && invoice && !tuitionReceipt) lines.push({ kind: "certificateWaiting" });
  // 36.2: the receipt step is current: staff can send for the student, also before an invoice exists.
  const sendReceipt: RowButton[] = task.send?.tuitionReceipt ? [{ id: "sendForStudent" }] : [];
  rows.push({
    key: "tuition", step: tuition, done: done(tuition), records: recs.tuition, lines,
    buttons: !tuitionOpen ? sendReceipt : [
      ...(invoice ? [{ id: "changeInvoice" as const, disabled: done(tuition) }] : []),
      ...(certificate
        ? [{ id: "changeCertificate" as const, disabled: task.visaStarted }]
        : invoice
          ? [{ id: "recordCertificate" as const, disabled: !tuitionReceipt }]
          : []),
      ...sendReceipt,
      ...(recs.tuition.length ? [history] : []),
    ],
  });
  return rows;
}

/** One badge, from the first open step. */
export function applicationBadge(task: ApplicationCase, rows: CardRow[]): CardBadge {
  if (task.task.status === "locked") return "locked";
  if (task.task.status === "completed") return "done";
  const open = rows.find((r) => !r.done);
  if (!open) return "done";
  const { selfIntroduction: a, studyPlan: b, tuitionReceipt } = task.attempts;
  switch (open.key) {
    case "writing":
      return a?.status === "submitted" || b?.status === "submitted" ? "checking" : "writing";
    case "send":
      return "toSend";
    case "interview":
      return "interview";
    case "result":
      return byKind(of_result(task), "application_result")?.outcome === "rejected" ? "notAccepted" : "waitingResult";
    case "tuition":
      return tuitionReceipt ? "certificateToRecord" : "tuition";
  }
}

const of_result = (task: ApplicationCase) => task.records.filter((r) => r.stepKey === "application-result");
