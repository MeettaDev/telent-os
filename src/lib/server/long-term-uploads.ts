import "server-only";
import { z } from "zod";
import { ownerRuleRequirement } from "@/shared/goals/targets";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import { postChatEvent } from "./chat-events";
import { collect, settleStep, type DecideSink } from "./evidence-review-actions";
import { historyOf, paperStatusOf } from "./evidence-review-papers";
import { isoTimestamp } from "./evidence-review";
import { sqlDecideTx, type DecideTx } from "./evidence-review-tx";
import { Prisma } from "./generated/prisma/client";
import { txConflict } from "./pg-errors";
import { PAPER_ATTEMPTS, paperAttemptSchema, REPLACED_FEEDBACK } from "./plan-confirmation-papers";
import { resolveUploadStep, uploadFileRules } from "./staff-upload-steps";
import { afterPush, storedForPush, type StudentPush } from "./student-push";
import { issueDateWindow } from "./visa-papers";
import { dbTransact, type RunSql } from "./sql";

// 28.3 staff uploads (feature doc 28 "28.3 Staff uploads"): staff upload the TOPIK certificate (attempt
// scope) or the bank papers still not approved (paper scope) for a student, approved at once. One
// transaction under the journey lock: a new staff submission with its files and papers, then a waiting
// student send closed as replaced by it (confirm only; 28.4 replaced_by_submission_id), its approval reviews (issued_on on the bank
// certificate), and the same completion as an approval on the review page (settleStep, the
// review_approved row and push, paper_approved chat lines).

export { REPLACED_FEEDBACK };
const UPLOAD_STEP = { topik: "topik:upload", "bank-balance": "bank-balance:upload" } as const;
const OPEN = ["current", "changes_requested", "submitted"];

export type UploadError =
  | "UNAUTHORIZED"
  | "INVALID"
  | "NOT_FOUND"
  | "READ_ONLY"
  | "STEP_NOT_OPEN"
  | "STALE"
  | "FILE_NOT_OWNED"
  | "PAPER_MISSING"
  | "ISSUE_DATE_REQUIRED"
  | "ISSUE_DATE_INVALID"
  | "REQUEST_REUSED"
  // 36.1: TB certificate before the student chose a TB hospital (the mobile send's rule).
  | "HOSPITAL_REQUIRED";
export type UploadForStudentResult =
  | { ok: true; attemptId: string }
  | { ok: false; error: "STUDENT_SEND_WAITING"; waitingAttemptId: string }
  | { ok: false; error: UploadError };

const uuid = z.uuid().transform((id) => id.toLowerCase());
const distinctFiles = (max: number) =>
  z
    .array(z.strictObject({ fileId: uuid, paperId: uuid.nullable() }))
    .min(1)
    .max(max)
    .refine((fs) => new Set(fs.map((f) => f.fileId)).size === fs.length);
const common = {
  studentId: z.number().int().positive().max(2147483647),
  replaceAttemptId: uuid.nullish().transform((v) => v ?? null),
  requestId: uuid,
};
// 28.3 detail pages (taskKey) xor 36.1 review pages (documentId + the read's upload.stepId); strict, so both or neither is INVALID.
const uploadSchema = z.union([
  z.strictObject({
    ...common,
    taskKey: z.enum(["topik", "bank-balance"]),
    files: distinctFiles(30),
    issuedOn: z.iso.date().nullish().transform((v) => v ?? null),
  }),
  z.strictObject({
    ...common,
    documentId: z.string().min(1).max(110),
    expectedStepId: uuid,
    files: distinctFiles(5),
  }),
]);
export type UploadForStudentInput = z.input<typeof uploadSchema>;
type UploadInput = z.output<typeof uploadSchema>;

// --- the upload target (shared with the long-term goals read) ------------------------------------

/** A paper the upload may carry: not yet approved; parent-support decided by the latest not-removed report. */
export type UploadPaper = {
  id: string;
  code: string;
  title: { en: string; mm: string };
  required: boolean;
};
/** An owner-rule paper's requirement to persist, as the mobile send (persistParentSupport). */
export type PaperDecision = { paperId: string; requirement: "required" | "not_required"; reason: string };
export type UploadTarget = {
  stepId: string;
  stepKey: string;
  taskId: string;
  journeyId: string;
  status: string;
  formats: ("image" | "pdf")[];
  mimeTypes: string[];
  maxFileBytes: number;
  /** 36.1: the step's minimumFiles (1..5; attempt scope). */
  minimumFiles: number;
  paperScope: boolean;
  /** The newest attempt waiting for review (the student's send), or null. */
  waiting: { attemptId: string; submittedAt: string } | null;
  papers: UploadPaper[];
  /** Every task_papers id of the step (a sent one no longer in `papers` changed under the dialog: STALE). */
  stepPaperIds: string[];
  decisions: PaperDecision[];
  /** Paper scope: each attempt's undecided paper ids (for the replacement). */
  undecided: Map<string, string[]>;
};

const targetRow = z.object({
  stepId: z.string(),
  stepKey: z.string(),
  taskId: z.string(),
  journeyId: z.string(),
  status: z.string(),
  config: z.unknown(),
  attempts: z.array(paperAttemptSchema),
  waiting: z.object({ attemptId: z.string(), submittedAt: isoTimestamp }).nullable(),
});
const paperRow = z.object({
  id: z.string(),
  code: z.string(),
  requirement: z.string(),
  config: z.unknown(),
});
const titleOf = z.object({ title: z.object({ en: z.string().nullish(), mm: z.string().nullish() }).nullish() }).loose();
const sql = Prisma.sql;

/**
 * The upload step of the active checklist's task and what a staff upload may carry. Read under the
 * journey lock by the action; read without it by the goals read (a hint the dialog freezes).
 * `at`: a step key (28.3), or 36.1 the step id resolveUploadStep found on this checklist.
 */
export async function readUploadTarget(run: RunSql, checklistId: string, at: string | { stepId: string }): Promise<UploadTarget | null> {
  const [row] = await run(sql`
    SELECT s.id::text AS "stepId", s.step_key AS "stepKey", s.task_id::text AS "taskId", t.journey_id AS "journeyId",
      s.status::text AS status, s.config, ${PAPER_ATTEMPTS} AS attempts,
      (SELECT json_build_object('attemptId', a.id, 'submittedAt', a.submitted_at) FROM submission a
        WHERE a.task_step_id = s.id AND a.status = 'submitted' ORDER BY a.attempt DESC LIMIT 1) AS waiting
    FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id
      JOIN task_steps s ON s.task_id = t.id
        AND ${typeof at === "string" ? sql`s.step_key = ${at}` : sql`s.id = ${at.stepId}::uuid`}
    WHERE ct.checklist_id = ${checklistId}::uuid`);
  if (!row) return null;
  const r = targetRow.parse(row);
  const rules = uploadFileRules(r.config);
  const paperScope = z.object({ reviewScope: z.literal("paper") }).safeParse(r.config).success;
  const base = {
    stepId: r.stepId, stepKey: r.stepKey, taskId: r.taskId, journeyId: r.journeyId, status: r.status,
    formats: rules.formats, mimeTypes: rules.mimeTypes, maxFileBytes: rules.maxFileBytes, minimumFiles: rules.minimumFiles,
    paperScope, waiting: r.waiting, papers: [], stepPaperIds: [] as string[], decisions: [], undecided: new Map<string, string[]>(),
  };
  if (!paperScope) return base;
  const rows = z.array(paperRow).parse(await run(sql`
    SELECT p.id::text, p.paper_code AS code, p.requirement::text AS requirement, p.config
    FROM task_papers p WHERE p.task_step_id = ${r.stepId}::uuid
    ORDER BY (p.config->>'order')::numeric NULLS LAST, p.paper_code`));
  const [report] = await run(sql`
    SELECT b.id::text, b.owner FROM bank_balance_reports b
    WHERE b.journey_id = ${r.journeyId} AND b.removed_at IS NULL
    ORDER BY b.reported_at DESC, b.id DESC LIMIT 1`);
  const latest = report ? z.object({ id: z.string(), owner: z.string() }).parse(report) : null;
  const histories = r.attempts.map(historyOf);
  const idOf = new Map(rows.map((p) => [p.code, p.id]));
  const undecided = new Map(
    histories.map((h) => [
      h.id,
      h.papers.filter((c) => !h.reviews.some((v) => v.paperCode === c)).flatMap((c) => idOf.get(c) ?? []),
    ]),
  );
  return { ...base, papers: uploadPapers(rows, histories, latest), stepPaperIds: rows.map((p) => p.id), decisions: paperDecisions(rows, latest), undecided };
}

/** The papers not yet approved, with the owner rule applied (mobile decideParentSupport). Pure. */
export function uploadPapers(
  rows: readonly z.infer<typeof paperRow>[],
  histories: readonly ReturnType<typeof historyOf>[],
  report: { id: string; owner: string } | null,
): UploadPaper[] {
  return rows.flatMap((p) => {
    const rule = ownerRuleRequirement(p.config, report?.owner ?? null);
    if (rule === "not_required" || (rule === null && p.requirement === "not_required")) return [];
    if (paperStatusOf(p.code, histories) === "approved") return [];
    const t = titleOf.safeParse(p.config ?? {}).data?.title;
    const en = t?.en || p.code;
    return [{
      id: p.id,
      code: p.code,
      title: { en, mm: t?.mm || en },
      required: rule === "required" || (rule === null && p.requirement === "required"),
    }];
  });
}

/** Each owner-rule paper decided by the latest report (mobile parentSupportDecisions). Pure. */
export function paperDecisions(rows: readonly z.infer<typeof paperRow>[], report: { id: string; owner: string } | null): PaperDecision[] {
  if (!report) return [];
  return rows.flatMap((p) => {
    const requirement = ownerRuleRequirement(p.config, report.owner);
    if (requirement !== "required" && requirement !== "not_required") return [];
    return [{ paperId: p.id, requirement, reason: `bank_report:${report.id}:${report.owner}` }];
  });
}

// --- the transaction seam ------------------------------------------------------------------------

export type PriorUpload = {
  id: string;
  submittedBy: number;
  /** fileId:paperId:side per file (36.3: the side is part of the identity). */
  fileKeys: string[];
  /** Still the step's newest attempt, approved (a replay re-posts its lines only then). */
  current: boolean;
};

export type UploadTx = DecideTx & {
  uploadTarget(checklistId: string, stepKey: string): Promise<UploadTarget | null>;
  /** 36.1: the review page's upload step on this checklist (resolveUploadStep), or null. */
  reviewUploadTarget(checklistId: string, documentId: string): Promise<UploadTarget | null>;
  attemptByRequest(stepId: string, requestId: string): Promise<PriorUpload | null>;
  /** This attempt's reviews by sequence. */
  reviewsOf(attemptId: string): Promise<{ id: string; paperId: string | null; status: string }[]>;
  /** The files that are this staff's completed, unattached uploads on this journey and step, FOR UPDATE. */
  lockFiles(at: { journeyId: string; stepId: string; staffId: number }, ids: string[]): Promise<{ id: string; mimeType: string; sizeBytes: number }[]>;
  /** task_papers.requirement / requirement_reason as the mobile send writes them. */
  setRequirement(stepId: string, paperId: string, requirement: string, reason: string): Promise<void>;
  /** Closes the waiting attempt as replaced by `byAttemptId` (the staff attempt): a review per paper (null: attempt scope). */
  replace(attemptId: string, paperIds: (string | null)[], staffId: number, byAttemptId: string): Promise<void>;
  /** The staff submission (submitted_at left to now()), its files and, paper scope, its papers. */
  insertAttempt(a: {
    taskId: string; stepId: string; journeyId: string; requestId: string; staffId: number;
    /** 36.3: `side` on a slot paper's file (39.1: any copied slot id); absent or null elsewhere. */
    files: { fileId: string; paperId: string | null; side?: string | null }[];
  }): Promise<string>;
};
export type UploadStore = { transact<T>(fn: (tx: UploadTx) => Promise<T>): Promise<T> };

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  store?: UploadStore;
  postEvent?: (studentId: number, event: ChatEvent) => Promise<unknown>;
  push?: (p: StudentPush) => void;
  log?: (line: string) => void;
};
type Done = UploadForStudentResult & { written?: { journeyId: string; stepId: string } };
const fail = (error: UploadError): Done => ({ ok: false, error });

export async function uploadForStudent(raw: unknown, deps: Deps): Promise<UploadForStudentResult> {
  const { getStaff, store = dbUploadStore, postEvent = postChatEvent, push = afterPush, log = console.info } = deps;
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const parsed = uploadSchema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const input = parsed.data;
  const sink: DecideSink = { lines: [], push: null };
  let done: Done;
  try {
    done = await store.transact((tx) => upload(tx, input, staff.userId, sink));
  } catch (error) {
    const conflict = txConflict(error);
    if (conflict) return fail(conflict);
    throw error;
  }
  const { written, ...result } = done;
  // After the commit, ids only (no names or emails).
  const doc = "taskKey" in input ? input.taskKey : input.documentId;
  if (written)
    log(`long_term.upload actor=${staff.userId} student=${input.studentId} journey=${written.journeyId} doc=${doc} step=${written.stepId} attempt=${result.ok ? result.attemptId : ""}`);
  await Promise.all(sink.lines.map((w) => postEvent(w.studentId, w.event)));
  if (sink.push) push({ ...sink.push, actorId: staff.userId });
  return result;
}

async function upload(tx: UploadTx, input: UploadInput, staffId: number, sink: DecideSink): Promise<Done> {
  const journey = await tx.lockJourney(input.studentId);
  const checklistId = journey?.activeChecklistId;
  if (!journey || !checklistId) return fail("NOT_FOUND");
  const target = "taskKey" in input
    ? await tx.uploadTarget(checklistId, UPLOAD_STEP[input.taskKey])
    : await tx.reviewUploadTarget(checklistId, input.documentId);
  if (!target) return fail("NOT_FOUND");
  // 36.1: the plan was re-confirmed (a new step copy) while the dialog was open.
  if ("expectedStepId" in input && input.expectedStepId !== target.stepId.toLowerCase()) return fail("STALE");

  // Replay: this staff's own attempt with the same files; its lines and stored row go again.
  const prior = await tx.attemptByRequest(target.stepId, input.requestId);
  if (prior) {
    const keys = input.files.map((f) => `${f.fileId}:${f.paperId ?? ""}:`).sort();
    if (prior.submittedBy !== staffId || prior.fileKeys.slice().sort().join() !== keys.join()) return fail("REQUEST_REUSED");
    if (prior.current) await approvedLines(tx, sink, prior.id, staffId, await tx.reviewsOf(prior.id));
    return { ok: true, attemptId: prior.id };
  }

  if (!OPEN.includes(target.status)) return fail("STEP_NOT_OPEN");
  // 36.1: the mobile send's rule (meetta-v3 send-hooks), under the journey lock.
  if (target.stepKey === "tb-test" && !(await tx.hasRecord(journey.journeyId, "tb-test", "tb_hospital")))
    return fail("HOSPITAL_REQUIRED");
  if (target.waiting) {
    if (!input.replaceAttemptId) return { ok: false, error: "STUDENT_SEND_WAITING", waitingAttemptId: target.waiting.attemptId };
    if (input.replaceAttemptId !== target.waiting.attemptId) return fail("STALE");
  } else if (input.replaceAttemptId || target.status === "submitted") return fail("STALE");

  // Papers: attempt scope carries none; paper scope every file on a paper still to approve, every required one covered.
  if (input.files.some((f) => (f.paperId !== null) !== target.paperScope)) return fail("INVALID");
  // 36.1: attempt scope takes 1..5 files and at least the step's minimumFiles (meetta-v3 stepRules).
  if (!target.paperScope && (input.files.length > 5 || input.files.length < target.minimumFiles)) return fail("INVALID");
  const sent = new Set(input.files.flatMap((f) => f.paperId ?? []));
  const allowed = new Map(target.papers.map((p) => [p.id, p]));
  if ([...sent].some((id) => !target.stepPaperIds.includes(id))) return fail("INVALID");
  // A paper of the step that is no longer to upload (approved meanwhile, owner changed): the dialog is stale.
  if ([...sent].some((id) => !allowed.has(id))) return fail("STALE");
  if (target.papers.some((p) => p.required && !sent.has(p.id))) return fail("PAPER_MISSING");

  // Issue date: only with the bank certificate among the papers (09.3 window, Asia/Yangon).
  const certificate = target.papers.find((p) => p.code === "bank-certificate" && sent.has(p.id));
  const issuedOn = "issuedOn" in input ? input.issuedOn : null;
  if (!certificate && issuedOn) return fail("INVALID");
  if (certificate) {
    if (!issuedOn) return fail("ISSUE_DATE_REQUIRED");
    const { min, max } = issueDateWindow(tx.today(), null);
    if (issuedOn < min || issuedOn > max) return fail("ISSUE_DATE_INVALID");
  }

  const files = await tx.lockFiles({ journeyId: journey.journeyId, stepId: target.stepId, staffId }, input.files.map((f) => f.fileId));
  if (files.length !== input.files.length) return fail("FILE_NOT_OWNED");
  if (files.some((f) => !target.mimeTypes.includes(f.mimeType) || f.sizeBytes > target.maxFileBytes)) return fail("INVALID");

  const replaced = target.waiting && (target.paperScope ? (target.undecided.get(target.waiting.attemptId) ?? []) : [null]);
  // A waiting attempt always has an undecided paper; none means it changed under us.
  if (replaced && replaced.length === 0) return fail("STALE");

  // Writes: the owner-rule decision, the attempt, the replacement pointing at it (28.4), its approvals, then the completion.
  for (const d of target.decisions) await tx.setRequirement(target.stepId, d.paperId, d.requirement, d.reason);
  const attemptId = await tx.insertAttempt({
    taskId: target.taskId, stepId: target.stepId, journeyId: journey.journeyId, requestId: input.requestId, staffId,
    files: input.files,
  });
  if (target.waiting && replaced) await tx.replace(target.waiting.attemptId, replaced, staffId, attemptId);
  const decided: (string | null)[] = target.paperScope ? target.papers.filter((p) => sent.has(p.id)).map((p) => p.id) : [null];
  const reviews: { id: string; paperId: string | null; status: string }[] = [];
  const attempt = { id: attemptId, taskId: target.taskId, stepId: target.stepId };
  for (const [i, paperId] of decided.entries()) {
    const last = i === decided.length - 1;
    const id = await tx.write({
      journeyId: journey.journeyId,
      attempt,
      review: {
        sequence: i + 1, paperId, status: "approved", checks: {}, reasons: [], feedback: null, staffNote: null,
        reviewerId: staffId, notifyStudent: true,
      },
      attemptStatus: last ? "approved" : null,
      stepStatus: last ? "completed" : null,
      ...(last ? await settleStep(tx, journey, checklistId, target.stepId, "completed") : { tasks: [], steps: [], currentStage: null }),
      issuedOn: paperId !== null && paperId === certificate?.id && issuedOn ? { paperId, date: issuedOn } : null,
    });
    reviews.push({ id, paperId, status: "approved" });
  }
  await approvedLines(tx, sink, attemptId, staffId, reviews, true);
  return { ok: true, attemptId, written: { journeyId: journey.journeyId, stepId: target.stepId } };
}

/** paper_approved lines (one per review) and the attempt's one review_approved row: inserted now, or a replay's stored one. */
export async function approvedLines(
  tx: UploadTx,
  sink: DecideSink,
  attemptId: string,
  staffId: number,
  reviews: { id: string; paperId: string | null; status: string }[],
  insert = false,
) {
  for (const r of reviews) await collect(sink, tx, { reviewId: r.id, attemptId, paperId: r.paperId, status: r.status, actorId: staffId });
  const last = reviews.at(-1);
  const step = last ? await tx.chatFacts(attemptId, null) : null;
  if (!last || !step) return;
  const dedupeKey = `review-${last.id}`;
  const id = insert
    ? await tx.notify({
        attemptId, eventCode: "review_approved", actorId: staffId, notified: true, dedupeKey,
        payload: { reviewId: last.id, title: step.title, attempt: step.version },
      })
    : await storedForPush(() => tx.notificationId(attemptId, dedupeKey));
  if (id) sink.push = { studentId: step.studentId, notificationId: id };
}

// --- SQL ----------------------------------------------------------------------------------------

const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;

export function sqlUploadTx(run: RunSql): UploadTx {
  return {
    ...sqlDecideTx(run),
    uploadTarget: (checklistId, stepKey) => readUploadTarget(run, checklistId, stepKey),
    async reviewUploadTarget(checklistId, documentId) {
      const stepId = await resolveUploadStep(run, checklistId, documentId);
      return stepId ? readUploadTarget(run, checklistId, { stepId }) : null;
    },
    async attemptByRequest(stepId, requestId) {
      const [row] = await run(sql`
        SELECT a.id::text, a.submitted_by AS "submittedBy",
          ARRAY(SELECT sf.evidence_file_id::text || ':' || COALESCE(fp.paper_id::text, '') || ':' || COALESCE(fp.side, '')
            FROM submission_file sf LEFT JOIN submission_file_paper fp ON fp.submission_file_id = sf.id
            WHERE sf.submission_id = a.id) AS "fileKeys",
          (a.status = 'approved' AND a.attempt = (SELECT max(b.attempt) FROM submission b WHERE b.task_step_id = a.task_step_id)) AS current
        FROM submission a WHERE a.task_step_id = ${stepId}::uuid AND a.request_id = ${requestId}::uuid`);
      return row
        ? z.object({ id: z.string(), submittedBy: z.number().int(), fileKeys: z.array(z.string()), current: z.boolean() }).parse(row)
        : null;
    },
    async reviewsOf(attemptId) {
      const rows = await run(sql`
        SELECT r.id::text, r.paper_id::text AS "paperId", r.status::text FROM submission_reviews r
        WHERE r.submission_id = ${attemptId}::uuid ORDER BY r.sequence`);
      return z.array(z.object({ id: z.string(), paperId: z.string().nullable(), status: z.string() })).parse(rows);
    },
    async lockFiles(at, ids) {
      // Never the student's drafts, another step's file, a staff record file or a file already sent.
      const rows = await run(sql`
        SELECT e.id::text, e.mime_type AS "mimeType", e.size_bytes::int AS "sizeBytes" FROM evidence_files e
        WHERE e.id = ANY(${ids}::uuid[]) AND e.journey_id = ${at.journeyId}
          AND e.task_step_id = ${at.stepId}::uuid AND e.uploaded_by = ${at.staffId}::int
          AND e.completed_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM submission_file sf WHERE sf.evidence_file_id = e.id)
          AND NOT EXISTS (SELECT 1 FROM step_record_files rf WHERE rf.evidence_file_id = e.id)
        FOR UPDATE OF e`);
      return z.array(z.object({ id: z.string(), mimeType: z.string(), sizeBytes: z.number().int() })).parse(rows);
    },
    async setRequirement(stepId, paperId, requirement, reason) {
      await run(sql`
        UPDATE task_papers SET requirement = ${requirement}::paper_requirement, requirement_reason = ${reason}
        WHERE id = ${paperId}::uuid AND task_step_id = ${stepId}::uuid
          AND (requirement::text, requirement_reason) IS DISTINCT FROM (${requirement}::text, ${reason}::text)
        RETURNING id`);
    },
    async replace(attemptId, paperIds, staffId, byAttemptId) {
      if (paperIds.length === 0) throw new Error("replace: no paper to close");
      // 28.4: replaced_by_submission_id marks it (same step and task: composite FK); the text is for the history.
      await run(sql`
        INSERT INTO submission_reviews (submission_id, task_step_id, task_id, sequence, status, checks, reasons,
          feedback, reviewer_id, paper_id, notify_student, replaced_by_submission_id)
        SELECT a.id, a.task_step_id, a.task_id,
          (SELECT count(*)::int FROM submission_reviews r WHERE r.submission_id = a.id) + p.ord::int,
          'changes_requested', '{}'::jsonb, '[]'::jsonb, ${REPLACED_FEEDBACK}, ${staffId}::int, p.id, false,
          ${byAttemptId}::uuid
        FROM submission a, unnest(${paperIds}::uuid[]) WITH ORDINALITY AS p(id, ord)
        WHERE a.id = ${attemptId}::uuid
        RETURNING id`);
      await run(sql`
        UPDATE submission SET status = 'changes_requested', updated_at = now() WHERE id = ${attemptId}::uuid RETURNING id`);
    },
    async insertAttempt(a) {
      const [inserted] = await run(sql`
        INSERT INTO submission (task_id, task_step_id, attempt, acknowledgments, request_id, submitted_by)
        SELECT ${a.taskId}::uuid, ${a.stepId}::uuid, COALESCE(MAX(attempt), 0) + 1, '[]'::jsonb, ${a.requestId}::uuid, ${a.staffId}::int
        FROM submission WHERE task_step_id = ${a.stepId}::uuid
        RETURNING id::text`);
      const id = z.object({ id: z.string() }).parse(inserted).id;
      const fileIds = a.files.map((f) => f.fileId);
      await run(sql`
        INSERT INTO submission_file (submission_id, task_id, journey_id, evidence_file_id, sort_order)
        SELECT ${id}::uuid, ${a.taskId}::uuid, ${a.journeyId}, f.id, f.ord - 1
        FROM unnest(${fileIds}::uuid[]) WITH ORDINALITY AS f(id, ord)
        RETURNING id`);
      const papered = a.files.flatMap((f) => (f.paperId ? [{ fileId: f.fileId, paperId: f.paperId, side: f.side ?? null }] : []));
      if (papered.length === 0) return id;
      await run(sql`
        INSERT INTO submission_papers (submission_id, task_step_id, task_id, paper_id)
        SELECT DISTINCT ${id}::uuid, ${a.stepId}::uuid, ${a.taskId}::uuid, x."paperId"
        FROM jsonb_to_recordset(${json(papered)}) AS x("paperId" uuid)
        RETURNING paper_id`);
      await run(sql`
        INSERT INTO submission_file_paper (submission_file_id, submission_id, task_id, paper_id, side)
        SELECT sf.id, sf.submission_id, sf.task_id, x."paperId", x.side
        FROM jsonb_to_recordset(${json(papered)}) AS x("fileId" uuid, "paperId" uuid, side text)
          JOIN submission_file sf ON sf.submission_id = ${id}::uuid AND sf.evidence_file_id = x."fileId"
        RETURNING submission_file_id`);
      return id;
    },
  };
}

export const dbUploadStore: UploadStore = {
  transact: (fn) => dbTransact((run) => fn(sqlUploadTx(run))),
};
