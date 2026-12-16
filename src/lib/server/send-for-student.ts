import "server-only";
import { z } from "zod";
import { settleStep } from "./evidence-review-actions";
import type { DecideTx, LockedJourney } from "./evidence-review-tx";
import { Prisma } from "./generated/prisma/client";
import { insertedNotificationId } from "./notifications";
import { txConflict } from "./pg-errors";
import { sqlUploadTx } from "./long-term-uploads";
import { dbTransact, type RunSql } from "./sql";
import { staffSendStep, uploadFileRules } from "./staff-upload-steps";
import { afterPush, storedForPush, type StudentPush } from "./student-push";

// 36.2 Send for student (feature doc 36 "36.2"): staff send the file of a step that completes on send
// (tuition receipt, embassy receipt, ticket, dorm contract, ARC) for the student. One transaction under
// the journey lock: a staff submission (stays `submitted`, no review, acknowledgments []), the step
// completed with the student send's unlocks and stage (settleStep, both stage columns), and the
// student's staff_sent notification; the push after the commit. No tx.write (it always inserts a
// review) and no readUploadTarget().waiting (attempts on these steps stay submitted).

export const SEND_STEP_KEYS = ["tuition-receipt", "embassy-submit", "book-flight", "school-check-in", "alien-registration"] as const;

const uuid = z.uuid().transform((id) => id.toLowerCase());
const sendSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  stepKey: z.enum(SEND_STEP_KEYS),
  expectedStepId: uuid,
  files: z.array(uuid).min(1).max(5).refine((fs) => new Set(fs).size === fs.length),
  requestId: uuid,
});
export type SendForStudentInput = z.input<typeof sendSchema>;
type SendInput = z.output<typeof sendSchema>;

export type SendError =
  | "UNAUTHORIZED"
  | "INVALID"
  | "NOT_FOUND"
  | "READ_ONLY"
  | "STEP_NOT_OPEN"
  | "STALE"
  | "FILE_NOT_OWNED"
  | "REQUEST_REUSED";
export type SendForStudentResult = { ok: true; attemptId: string; replayed: boolean } | { ok: false; error: SendError };

/** A send step on the active checklist (exactly one row that staffSendStep accepts). */
export type SendTarget = { stepId: string; taskId: string; stepKey: string; status: string; config: unknown };

export type SendTx = {
  /** The journey FOR UPDATE; throws StudentDeactivatedError for a deactivated student. */
  lockJourney(studentId: number): Promise<LockedJourney | null>;
  sendTarget(checklistId: string, stepKey: string): Promise<SendTarget | null>;
  attemptByRequest(stepId: string, requestId: string): Promise<{ id: string; submittedBy: number; fileKeys: string[] } | null>;
  /** This staff member's completed, unattached uploads on this journey and step, FOR UPDATE. */
  lockFiles(at: { journeyId: string; stepId: string; staffId: number }, ids: string[]): Promise<{ id: string; mimeType: string; sizeBytes: number }[]>;
  insertAttempt(a: {
    taskId: string; stepId: string; journeyId: string; requestId: string; staffId: number;
    files: { fileId: string; paperId: null }[];
  }): Promise<string>;
  /** The step completed, its unlocks, roll-up and stage (settleStep; the student send's completeSubmissionStep). */
  complete(journey: LockedJourney, checklistId: string, stepId: string): Promise<void>;
  /** The student's staff_sent row for this attempt; the inserted id, or null when it already exists. */
  notifySent(attemptId: string, actorId: number): Promise<string | null>;
  /** The stored staff_sent row of this attempt (a replay pushes it again), or null. */
  sentNotification(attemptId: string): Promise<{ studentId: number; notificationId: string } | null>;
};
export type SendStore = { transact<T>(fn: (tx: SendTx) => Promise<T>): Promise<T> };

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  store?: SendStore;
  push?: (p: StudentPush) => void;
  log?: (line: string) => void;
};
type Done = SendForStudentResult & {
  written?: { journeyId: string; stepId: string };
  push?: { studentId: number; notificationId: string } | null;
};
const fail = (error: SendError): Done => ({ ok: false, error });

export async function sendForStudent(raw: unknown, deps: Deps): Promise<SendForStudentResult> {
  const { getStaff, store = dbSendStore, push = afterPush, log = console.info } = deps;
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const parsed = sendSchema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const input = parsed.data;
  let done: Done;
  try {
    done = await store.transact((tx) => sendInTx(tx, input, staff.userId));
  } catch (error) {
    const conflict = txConflict(error);
    if (conflict) return fail(conflict);
    throw error;
  }
  const { written, push: pushed, ...result } = done;
  // After the commit, ids only (no names or emails).
  if (written && result.ok)
    log(`send_for_student actor=${staff.userId} student=${input.studentId} journey=${written.journeyId} step=${written.stepId} attempt=${result.attemptId}`);
  if (pushed) push({ ...pushed, actorId: staff.userId });
  return result;
}

async function sendInTx(tx: SendTx, input: SendInput, staffId: number): Promise<Done> {
  const journey = await tx.lockJourney(input.studentId);
  const checklistId = journey?.activeChecklistId;
  if (!journey || !checklistId) return fail("NOT_FOUND");
  const target = await tx.sendTarget(checklistId, input.stepKey);
  if (!target) return fail("NOT_FOUND");
  // The plan was re-confirmed (a new step copy) while the dialog was open.
  if (input.expectedStepId !== target.stepId.toLowerCase()) return fail("STALE");

  // Replay before the gates: this staff member's attempt with the same files; its stored row goes again.
  const prior = await tx.attemptByRequest(target.stepId, input.requestId);
  if (prior) {
    const same = prior.fileKeys.map((k) => k.split(":")[0]).sort().join() === [...input.files].sort().join();
    if (prior.submittedBy !== staffId || !same) return fail("REQUEST_REUSED");
    const stored = await storedForPush(() => tx.sentNotification(prior.id));
    return { ok: true, attemptId: prior.id, replayed: true, push: stored };
  }

  // Only current: the student's rule also allows changes_requested, which a submission step never reaches.
  if (target.status !== "current") return fail("STEP_NOT_OPEN");
  const files = await tx.lockFiles({ journeyId: journey.journeyId, stepId: target.stepId, staffId }, input.files);
  if (files.length !== input.files.length) return fail("FILE_NOT_OWNED");
  const rules = uploadFileRules(target.config);
  if (input.files.length < rules.minimumFiles) return fail("INVALID");
  if (files.some((f) => !rules.mimeTypes.includes(f.mimeType) || f.sizeBytes > rules.maxFileBytes)) return fail("INVALID");

  const attemptId = await tx.insertAttempt({
    taskId: target.taskId, stepId: target.stepId, journeyId: journey.journeyId, requestId: input.requestId, staffId,
    files: input.files.map((fileId) => ({ fileId, paperId: null })),
  });
  await tx.complete(journey, checklistId, target.stepId);
  const notificationId = await tx.notifySent(attemptId, staffId);
  const row = notificationId ? await tx.sentNotification(attemptId) : null;
  return {
    ok: true, attemptId, replayed: false,
    written: { journeyId: journey.journeyId, stepId: target.stepId },
    push: row,
  };
}

// --- SQL ----------------------------------------------------------------------------------------

const sql = Prisma.sql;
const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;
const completedAt = sql`CASE WHEN x.status = 'completed' THEN COALESCE(r.completed_at, now()) END`;
const sendRow = z.object({
  stepId: z.string(), taskId: z.string(), taskKey: z.string(), stepKey: z.string(),
  kind: z.string(), completion: z.string(), status: z.string(), config: z.unknown(),
});

/** The completion of a send step (step, unlocks, roll-up, both stage columns) through the shared settle path. */
export async function completeSend(tx: DecideTx, run: RunSql, journey: LockedJourney, checklistId: string, stepId: string) {
  const s = await settleStep(tx, journey, checklistId, stepId, "completed");
  await run(sql`
    UPDATE task_steps SET status = 'completed', completed_at = now() WHERE id = ${stepId}::uuid RETURNING id`);
  if (s.steps.length > 0)
    await run(sql`
      UPDATE task_steps r SET status = x.status::workflow_status, completed_at = ${completedAt}
      FROM jsonb_to_recordset(${json(s.steps)}) AS x(id uuid, status text) WHERE r.id = x.id RETURNING r.id`);
  if (s.tasks.length > 0)
    await run(sql`
      UPDATE tasks r SET status = x.status::workflow_status, completed_at = ${completedAt}
      FROM jsonb_to_recordset(${json(s.tasks)}) AS x(id uuid, status text) WHERE r.id = x.id RETURNING r.id`);
  if (s.currentStage)
    await run(sql`
      UPDATE student_journeys SET current_stage = ${s.currentStage.stage}::journey_stage,
        current_stage_key = ${s.currentStage.stageKey}
      WHERE id = ${journey.journeyId} RETURNING id`);
}

const dedupeOf = (attemptId: string) => `staff-sent-${attemptId.toLowerCase()}`;

/**
 * The student's staff_sent row (36.2): audience student, actor the staff id, payload ids and the
 * step's title only (no staff name or note), target the step's task; one per attempt (dedupe key).
 */
export async function insertStaffSent(
  tx: Pick<DecideTx, "chatFacts">,
  run: RunSql,
  attemptId: string,
  actorId: number,
  log: (line: string) => void = console.warn,
) {
  const facts = await tx.chatFacts(attemptId, null);
  if (!facts) {
    // No step title: the send stands without its notification (ids only in the log).
    log(`send_for_student notify=skipped attempt=${attemptId}`);
    return null;
  }
  const title = { en: facts.title.en.slice(0, 200), mm: facts.title.mm.slice(0, 200) };
  return insertedNotificationId(await run(sql`
    INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified)
    SELECT j.student_id, ${actorId}::int, 'student', 'staff_sent',
      jsonb_build_object('taskId', t.id::text, 'stepId', s.id::text, 'submissionId', a.id::text, 'title', ${json(title)}),
      jsonb_build_object('kind', 'task', 'id', t.id::text, 'stageKey', COALESCE(t.stage_key, t.stage::text), 'stepKey', s.step_key),
      ${dedupeOf(attemptId)}, true
    FROM submission a
      JOIN task_steps s ON s.id = a.task_step_id
      JOIN tasks t ON t.id = a.task_id
      JOIN student_journeys j ON j.id = t.journey_id
    WHERE a.id = ${attemptId}::uuid
    ON CONFLICT DO NOTHING
    RETURNING id::text AS id`));
}

/** The stored staff_sent row of an attempt, for the push. */
export async function staffSentRow(run: RunSql, attemptId: string) {
  const [row] = await run(sql`
    SELECT n.student_id AS "studentId", n.id::text AS "notificationId" FROM notifications n
    WHERE n.student_id = (SELECT j.student_id FROM submission a JOIN tasks t ON t.id = a.task_id
        JOIN student_journeys j ON j.id = t.journey_id WHERE a.id = ${attemptId}::uuid)
      AND n.audience = 'student' AND n.dedupe_key = ${dedupeOf(attemptId)}`);
  return row ? z.object({ studentId: z.number().int(), notificationId: z.string() }).parse(row) : null;
}

export function sqlSendTx(run: RunSql): SendTx {
  const upload = sqlUploadTx(run);
  return {
    lockJourney: upload.lockJourney,
    async sendTarget(checklistId, stepKey) {
      const rows = z.array(sendRow).parse(await run(sql`
        SELECT s.id::text AS "stepId", t.id::text AS "taskId", t.task_key AS "taskKey", s.step_key AS "stepKey",
          s.kind::text AS kind, s.completion::text AS completion, s.status::text AS status, s.config
        FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id
          JOIN task_steps s ON s.task_id = t.id AND s.step_key = ${stepKey}
        WHERE ct.checklist_id = ${checklistId}::uuid`));
      const [row] = rows;
      return rows.length === 1 && row && staffSendStep(row) ? row : null;
    },
    attemptByRequest: upload.attemptByRequest,
    lockFiles: upload.lockFiles,
    insertAttempt: upload.insertAttempt,
    complete: (journey, checklistId, stepId) => completeSend(upload, run, journey, checklistId, stepId),
    notifySent: (attemptId, actorId) => insertStaffSent(upload, run, attemptId, actorId),
    sentNotification: (attemptId) => staffSentRow(run, attemptId),
  };
}

export const dbSendStore: SendStore = {
  transact: (fn) => dbTransact((run) => fn(sqlSendTx(run))),
};
