import "server-only";
import { z } from "zod";
import { reviewDocuments } from "@/features/students/review-documents";
import { slotIdSchema } from "@/features/students/types/review";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import { postChatEvent } from "./chat-events";
import { settleStep, type DecideSink } from "./evidence-review-actions";
import { historyOf, legalizedStage, stageRequirement, studentPaperStatus } from "./evidence-review-papers";
import { Prisma } from "./generated/prisma/client";
import { approvedLines, sqlUploadTx, type UploadTx } from "./long-term-uploads";
import { txConflict } from "./pg-errors";
import { dbTransact, type RunSql } from "./sql";
import { paperFileCounts, paperRefusal, paperStepOpen, staffPaperUploadStep } from "./staff-upload-steps";
import { evidenceStepRules } from "./staff-uploads";
import { afterPush, type StudentPush } from "./student-push";
import { deriveVisa, visaBankIssueDate, visaStepStatus, type VisaAttempt } from "./visa-papers";

// 36.3 Staff upload on per-paper steps (feature doc 36 "36.3"): staff upload one paper of a Legalized
// stage or Visa papers for the student, approved at once. Never over a student send: a Checking paper
// (and on Visa any waiting send) is refused. One transaction under the journey lock: a staff
// submission with that paper's files (sides on slot papers), the Visa bank's issue date on its files,
// one approved review, then the step status from the shared rules (Legalized legalizedStage, Visa the
// reuse derivation) settled through settleStep. After the commit the 36.1 lines: paper_approved and
// the review_approved row and push.

const DOCUMENTS = ["legalized-papers", "visa-papers"] as const;
const uuid = z.uuid().transform((id) => id.toLowerCase());
const schema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  documentId: z.enum(DOCUMENTS),
  stepKey: z.string().min(1).max(64),
  paperId: uuid,
  expectedStepId: uuid,
  files: z
    .array(z.strictObject({ id: uuid, side: slotIdSchema.nullable() }))
    .min(1)
    .max(10)
    .refine((fs) => new Set(fs.map((f) => f.id)).size === fs.length)
    // Without sides at most 3; a slot paper's count is its copied slots (sidesIssue, under the lock).
    .refine((fs) => fs.some((f) => f.side !== null) || fs.length <= 3),
  issuedOn: z.iso.date().nullish().transform((v) => v ?? null),
  requestId: uuid,
});
export type UploadPaperForStudentInput = z.input<typeof schema>;
type Input = z.output<typeof schema>;

export type PaperUploadError =
  | "UNAUTHORIZED"
  | "INVALID"
  | "NOT_FOUND"
  | "READ_ONLY"
  | "STALE"
  | "REQUEST_REUSED"
  | "STEP_NOT_OPEN"
  | "PAPER_CHECKING"
  | "PAPER_ALREADY_APPROVED"
  | "PAPER_REUSED"
  | "FILE_NOT_OWNED"
  | "ISSUE_DATE_REQUIRED"
  | "ISSUE_DATE_INVALID"
  | "EVIDENCE_TOO_OLD";
export type UploadPaperForStudentResult = { ok: true; attemptId: string } | { ok: false; error: PaperUploadError };

/** The paper step on the active checklist: exactly one row on the document's task that staffPaperUploadStep accepts. */
export type PaperTarget = { stepId: string; taskId: string; stepKey: string; status: string; config: unknown };
export type PaperUploadTx = UploadTx & {
  paperTarget(checklistId: string, taskKey: string, stepKey: string): Promise<PaperTarget | null>;
};
export type PaperUploadStore = { transact<T>(fn: (tx: PaperUploadTx) => Promise<T>): Promise<T> };

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  store?: PaperUploadStore;
  postEvent?: (studentId: number, event: ChatEvent) => Promise<unknown>;
  push?: (p: StudentPush) => void;
  log?: (line: string) => void;
};
type Done = UploadPaperForStudentResult & { written?: { journeyId: string; stepId: string } };
const fail = (error: PaperUploadError): Done => ({ ok: false, error });

/** A slot paper takes exactly one file per copied slot; any other paper 1..3 files with no side. */
export function sidesIssue(slots: readonly string[], files: readonly { side: string | null }[]): boolean {
  const { min, max } = paperFileCounts(slots);
  if (files.length < min || files.length > max) return true;
  if (slots.length === 0) return files.some((f) => f.side !== null);
  return files.map((f) => f.side).sort().join() !== [...slots].sort().join();
}

export async function uploadPaperForStudent(raw: unknown, deps: Deps): Promise<UploadPaperForStudentResult> {
  const { getStaff, store = dbPaperUploadStore, postEvent = postChatEvent, push = afterPush, log = console.info } = deps;
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const input = parsed.data;
  const doc = reviewDocuments[input.documentId];
  if (!(doc.stepKeys as readonly string[]).includes(input.stepKey)) return fail("NOT_FOUND");
  const sink: DecideSink = { lines: [], push: null };
  let done: Done;
  try {
    done = await store.transact((tx) => upload(tx, input, doc.taskKey, staff.userId, sink));
  } catch (error) {
    const conflict = txConflict(error);
    if (conflict) return fail(conflict);
    throw error;
  }
  const { written, ...result } = done;
  // After the commit, ids only.
  if (written)
    log(`paper.upload actor=${staff.userId} student=${input.studentId} journey=${written.journeyId} doc=${input.documentId} step=${written.stepId} paper=${input.paperId} attempt=${result.ok ? result.attemptId : ""}`);
  await Promise.all(sink.lines.map((w) => postEvent(w.studentId, w.event)));
  if (sink.push) push({ ...sink.push, actorId: staff.userId });
  return result;
}

/** 39.1 (L2b): the copied slot ids; [] when there are none; null when `slots` can't be read (fail closed). */
export function slotsOf(config: unknown): string[] | null {
  const parsed = z.object({ slots: z.array(slotIdSchema).max(10).nullish() }).safeParse(config ?? {});
  return parsed.success ? (parsed.data.slots ?? []) : null;
}

async function upload(tx: PaperUploadTx, input: Input, taskKey: string, staffId: number, sink: DecideSink): Promise<Done> {
  const journey = await tx.lockJourney(input.studentId);
  const checklistId = journey?.activeChecklistId;
  if (!journey || !checklistId) return fail("NOT_FOUND");
  const target = await tx.paperTarget(checklistId, taskKey, input.stepKey);
  if (!target) return fail("NOT_FOUND");
  // The plan was re-confirmed (a new step copy) while the dialog was open.
  if (input.expectedStepId !== target.stepId.toLowerCase()) return fail("STALE");

  // Replay: this staff's own attempt with the same paper and files with sides.
  const prior = await tx.attemptByRequest(target.stepId, input.requestId);
  if (prior) {
    const keys = input.files.map((f) => `${f.id}:${input.paperId}:${f.side ?? ""}`).sort();
    if (prior.submittedBy !== staffId || prior.fileKeys.slice().sort().join() !== keys.join()) return fail("REQUEST_REUSED");
    if (prior.current) await approvedLines(tx, sink, prior.id, staffId, await tx.reviewsOf(prior.id));
    return { ok: true, attemptId: prior.id };
  }

  const visa = target.stepKey === "visa-papers";
  const state = await tx.paperStep(target.stepId);
  const histories = state.attempts.map(historyOf);
  if (!paperStepOpen(target.stepKey, target.status, state.attempts.some((a) => a.status === "submitted")))
    return fail("STEP_NOT_OPEN");
  const paper = state.papers.find((p) => p.id === input.paperId);
  if (!paper || !stageRequirement(paper.requirement, paper.config)) return fail("NOT_FOUND");

  // The paper as the student sees it: Legalized the shared paperStatus, Visa the reuse derivation.
  const visaAttempts: VisaAttempt[] = state.attempts.map((a) => ({ ...historyOf(a), submittedAt: a.submittedAt }));
  const facts = visa ? await tx.visaFacts({ journeyId: journey.journeyId, checklistId, stepId: target.stepId }, visaAttempts) : null;
  const derived = facts ? deriveVisa(state.papers, visaAttempts, facts, false).get(paper.code) : null;
  const refusal = derived
    ? paperRefusal(derived.status, !!derived.reusedFrom)
    : paperRefusal(studentPaperStatus(paper.code, histories), false);
  if (refusal) return fail(refusal);

  const files = await tx.lockFiles({ journeyId: journey.journeyId, stepId: target.stepId, staffId }, input.files.map((f) => f.id));
  if (files.length !== input.files.length) return fail("FILE_NOT_OWNED");
  const rules = evidenceStepRules(target.config);
  if (files.some((f) => !rules.mimeTypes.includes(f.mimeType) || f.sizeBytes > rules.maxFileBytes)) return fail("INVALID");
  const slots = slotsOf(paper.config);
  if (!slots || sidesIssue(slots, input.files)) return fail("INVALID");

  // The Visa bank's date: the same checks as staff Approve.
  const bank = visa && paper.code === "bank";
  if (!bank && input.issuedOn) return fail("INVALID");
  if (bank && facts) {
    const issue = visaBankIssueDate(tx.today(), facts.anchor, input.issuedOn);
    if (issue) return fail(issue);
  }

  const attemptId = await tx.insertAttempt({
    taskId: target.taskId, stepId: target.stepId, journeyId: journey.journeyId, requestId: input.requestId, staffId,
    files: input.files.map((f) => ({ fileId: f.id, paperId: paper.id, side: f.side })),
  });
  // The step after this approval, by the shared rules over the attempts with this one approved.
  const mine = {
    id: attemptId,
    attempt: Math.max(0, ...histories.map((h) => h.attempt)) + 1,
    status: "approved" as const,
    papers: [paper.code],
    reviews: [{ paperCode: paper.code, status: "approved" as const }],
  };
  const status = facts
    ? visaStepStatus(
        state.papers,
        deriveVisa(state.papers, [...visaAttempts, { ...mine, submittedAt: new Date().toISOString() }], {
          ...facts,
          issuedOn: bank && input.issuedOn ? { ...facts.issuedOn, [`${attemptId}:bank`]: input.issuedOn } : facts.issuedOn,
        }, false),
        [...visaAttempts, { ...mine, submittedAt: new Date().toISOString() }],
      )
    : legalizedStage(state.papers, [...histories, mine]);
  const stepStatus = status === target.status ? null : status;
  const reviewId = await tx.write({
    journeyId: journey.journeyId,
    attempt: { id: attemptId, taskId: target.taskId, stepId: target.stepId },
    review: {
      sequence: 1, paperId: paper.id, status: "approved", checks: {}, reasons: [], feedback: null, staffNote: null,
      reviewerId: staffId, notifyStudent: true,
    },
    attemptStatus: "approved",
    stepStatus,
    ...(await settleStep(tx, journey, checklistId, target.stepId, stepStatus)),
    issuedOn: bank && input.issuedOn ? { paperId: paper.id, date: input.issuedOn } : null,
  });
  await approvedLines(tx, sink, attemptId, staffId, [{ id: reviewId, paperId: paper.id, status: "approved" }], true);
  return { ok: true, attemptId, written: { journeyId: journey.journeyId, stepId: target.stepId } };
}

// --- SQL ----------------------------------------------------------------------------------------

const sql = Prisma.sql;
const targetRow = z.object({
  stepId: z.string(), taskId: z.string(), taskKey: z.string(), stepKey: z.string(), kind: z.string(),
  completion: z.string(), status: z.string(), config: z.unknown(),
});

export function sqlPaperUploadTx(run: RunSql): PaperUploadTx {
  return {
    ...sqlUploadTx(run),
    async paperTarget(checklistId, taskKey, stepKey) {
      const rows = z.array(targetRow).parse(await run(sql`
        SELECT s.id::text AS "stepId", s.task_id::text AS "taskId", t.task_key AS "taskKey", s.step_key AS "stepKey",
          s.kind::text AS kind, s.completion::text AS completion, s.status::text AS status, s.config
        FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id AND t.task_key = ${taskKey}
          JOIN task_steps s ON s.task_id = t.id AND s.step_key = ${stepKey}
        WHERE ct.checklist_id = ${checklistId}::uuid`));
      const [row] = rows;
      return rows.length === 1 && row && staffPaperUploadStep(row)
        ? { stepId: row.stepId, taskId: row.taskId, stepKey: row.stepKey, status: row.status, config: row.config }
        : null;
    },
  };
}

export const dbPaperUploadStore: PaperUploadStore = {
  transact: (fn) => dbTransact((run) => fn(sqlPaperUploadTx(run))),
};
