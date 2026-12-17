import "server-only";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { yangonToday } from "@/shared/checklist/status";
import { isProtectedKey } from "@/shared/steps/protected-keys";
import { STAFF_STEP_CONFIRM } from "@/shared/steps/record-kinds";
import { Prisma } from "./generated/prisma/client";
import { insertedNotificationId } from "./notifications";
import { txConflict } from "./pg-errors";
import { dbTransact, type RunSql } from "./sql";
import { recordInTx, sqlStepRecordTx, type RecordCode, type StepOnJourney, type StepRecordTx } from "./step-records";
import { fillPlaceholders } from "./student-checklist";
import { afterPush, storedForPush, type StudentPush } from "./student-push";
import { deriveVisa, loadVisaFacts, visaAttemptsOf, visaPapersOf } from "./visa-papers";
import { stageRequirement } from "./evidence-review-papers";

// 36.4 Staff confirms and choices (feature doc 36 "36.4"): staff do what the student does on Visa papers
// (finish), Before flight, Confirm arrival, TB (choose hospital) and a staff-added student confirmation
// step (Mark done), with the student's rules (meetta-v3 server/steps/actions.ts). One transaction under
// the journey lock: replay, STALE on expectedLatestId (first, so "someone did it first" is STALE), the
// explicit status gate, the step's own rule, then the record through the 09.0 core (recordInTx with
// staffConfirm) and the student's staff_confirmed notification; the push after the commit.

const studentId = z.number().int().positive().max(2147483647);
const uuid = z.uuid().transform((id) => id.toLowerCase());
const base = { studentId, stepId: uuid, requestId: uuid, expectedLatestId: uuid.nullable() };
const confirmSchema = z.strictObject(base);
const hospitalSchema = z.strictObject({ ...base, hospitalId: z.string().trim().min(1).max(80) });
const markDoneSchema = z.strictObject(base);

export type ConfirmForStudentInput = z.input<typeof confirmSchema>;
export type ChooseHospitalForStudentInput = z.input<typeof hospitalSchema>;
export type MarkItemDoneForStudentInput = z.input<typeof markDoneSchema>;

export type ConfirmCode =
  | "UNAUTHORIZED"
  | "INVALID"
  | "NOT_FOUND"
  | "STUDENT_DEACTIVATED"
  | "STALE"
  | "STEP_NOT_OPEN"
  | "REQUEST_REUSED"
  | "REQUIRED_PAPERS_MISSING";
/** `unchanged`: the hospital equals the latest choice; nothing written, `recordId` is that record. */
export type ConfirmForStudentResult =
  | { ok: true; recordId: string; replayed: boolean; unchanged: boolean }
  | { ok: false; code: ConfirmCode };

export type ConfirmTx = StepRecordTx & {
  /** A `submitted` attempt on the step (a send waiting for review). */
  openAttempt(stepId: string): Promise<boolean>;
  /** Every required visa paper derives Approved (reuse included), as the Visa card and the student's finish-papers. */
  requiredPapersApproved(journeyId: string, checklistId: string, stepId: string): Promise<boolean>;
  stepConfig(stepId: string): Promise<unknown>;
  /** The student's staff_confirmed row for this record; the inserted id, or null (exists, or no step title). */
  notifyConfirmed(recordId: string, actorId: number): Promise<string | null>;
  /** The stored staff_confirmed row of this record (a replay pushes it again), or null. */
  confirmedNotification(recordId: string): Promise<{ studentId: number; notificationId: string } | null>;
};
export type ConfirmStore = { transact<T>(fn: (tx: ConfirmTx) => Promise<T>): Promise<T> };

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  store?: ConfirmStore;
  push?: (p: StudentPush) => void;
  log?: (line: string) => void;
  today?: () => string;
};

type Action = "confirm" | "hospital" | "markDone";
type Input = z.output<typeof confirmSchema> & { hospitalId?: string };
type Planned = { kind: "step_confirmed" | "tb_hospital" | "item_done"; outcome: string | null; details: Record<string, unknown> };
type Done = ConfirmForStudentResult & {
  written?: { journeyId: string; stepId: string };
  push?: { studentId: number; notificationId: string } | null;
};
const fail = (code: ConfirmCode): Done => ({ ok: false, code });
const LOG_NAME: Record<Action, string> = {
  confirm: "confirm_for_student",
  hospital: "choose_hospital_for_student",
  markDone: "mark_done_for_student",
};

/** Finish papers (visa-papers), Confirm (before-flight, confirm-arrival): the step's key decides. */
export const confirmForStudent = (raw: unknown, deps: Deps) => act("confirm", confirmSchema, raw, deps);
/** Choose hospital (tb-test): a hospital of the step's acceptedHospitals. */
export const chooseHospitalForStudent = (raw: unknown, deps: Deps) => act("hospital", hospitalSchema, raw, deps);
/** Mark done on a staff-added confirmation step the student completes by hand (actor student, completion manual). */
export const markItemDoneForStudent = (raw: unknown, deps: Deps) => act("markDone", markDoneSchema, raw, deps);

async function act(
  action: Action,
  schema: z.ZodType<Input, unknown>,
  raw: unknown,
  { getStaff, store = dbConfirmStore, push = afterPush, log = console.info, today = yangonToday }: Deps,
): Promise<ConfirmForStudentResult> {
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const input = parsed.data;
  let done: Done;
  try {
    done = await store.transact((tx) => confirmInTx(tx, action, input, staff.userId, today()));
  } catch (error) {
    const conflict = txConflict(error);
    if (conflict) return fail(conflict === "READ_ONLY" ? "STUDENT_DEACTIVATED" : conflict);
    throw error;
  }
  const { written, push: fresh, ...result } = done;
  const pushed =
    fresh ?? (result.ok && result.replayed ? await storedForPush(() => store.transact((tx) => tx.confirmedNotification(result.recordId))) : null);
  // After the commit, ids only (no names, emails or the hospital).
  if (written && result.ok)
    log(`${LOG_NAME[action]} actor=${staff.userId} student=${input.studentId} journey=${written.journeyId} step=${written.stepId} record=${result.recordId}`);
  if (pushed) push({ ...pushed, actorId: staff.userId });
  return result;
}

/** What the action writes on this step, or null when it is not the action's step. */
function plan(action: Action, step: StepOnJourney, input: Input, today: string): Planned | null {
  if (action === "confirm")
    return (STAFF_STEP_CONFIRM as readonly string[]).includes(step.key) ? { kind: "step_confirmed", outcome: null, details: {} } : null;
  if (action === "hospital")
    return step.key === "tb-test" && input.hospitalId ? { kind: "tb_hospital", outcome: null, details: { hospitalId: input.hospitalId } } : null;
  // The student's own findRow rule for a staff-added step.
  const confirmable = !isProtectedKey(step.key) && step.kind === "confirmation" && step.actor === "student" && step.completion === "manual";
  return confirmable ? { kind: "item_done", outcome: "done", details: { doneOn: today } } : null;
}

const hospitalsOf = (config: unknown) =>
  z.object({ acceptedHospitals: z.array(z.string()).default([]) }).safeParse(config ?? {}).data?.acceptedHospitals ?? [];

const coreCode = (code: RecordCode): ConfirmCode => {
  const passed = ["NOT_FOUND", "STALE", "STEP_NOT_OPEN", "REQUEST_REUSED", "STUDENT_DEACTIVATED"] as const;
  return passed.find((c) => c === code) ?? "INVALID";
};

async function confirmInTx(tx: ConfirmTx, action: Action, input: Input, staffId: number, today: string): Promise<Done> {
  const journey = await tx.lockJourneyOfStep(input.stepId, input.studentId);
  if (!journey) return fail("NOT_FOUND");
  const step = await tx.step(journey.journeyId, input.stepId);
  if (!step) return fail("NOT_FOUND");
  const planned = plan(action, step, input, today);
  if (!planned) return fail("INVALID");

  // Replay first: this staff member's row of the same kind, outcome and details (a Mark done's date is the
  // day it was written, so only its outcome counts); its stored notification is pushed again.
  const prior = await tx.recordByRequest(step.id, input.requestId);
  if (prior) {
    const same =
      prior.recordedBy === staffId &&
      prior.kind === planned.kind &&
      prior.outcome === planned.outcome &&
      (planned.kind === "item_done" || isDeepStrictEqual(prior.details, planned.details));
    if (!same) return fail("REQUEST_REUSED");
    // The stored notification is looked up after the commit (a failed read here would abort the transaction).
    return { ok: true, recordId: prior.id, replayed: true, unchanged: false };
  }

  // STALE before the status: the plan was re-confirmed, or someone wrote on the step while the dialog was open.
  const checklistId = journey.activeChecklistId;
  if (!step.active || !checklistId) return fail("STALE");
  const latest = await tx.latestRecord(journey.journeyId, step.key, planned.kind === "item_done" ? null : planned.kind);
  if ((latest?.id ?? null) !== input.expectedLatestId) return fail("STALE");

  // Explicit status gates (the core's open check only means "not locked").
  const reviewStep = step.key === "visa-papers" || step.key === "tb-test";
  const openStatus = reviewStep ? step.status === "current" || step.status === "changes_requested" : step.status === "current";
  if (!openStatus) return fail("STEP_NOT_OPEN");
  if (reviewStep && (await tx.openAttempt(step.id))) return fail("STEP_NOT_OPEN");

  if (step.key === "visa-papers" && !(await tx.requiredPapersApproved(journey.journeyId, checklistId, step.id)))
    return fail("REQUIRED_PAPERS_MISSING");
  if (planned.kind === "tb_hospital") {
    if (!hospitalsOf(await tx.stepConfig(step.id)).includes(String(planned.details.hospitalId))) return fail("INVALID");
    // The same hospital again: nothing to write or tell the student.
    if (latest && isDeepStrictEqual(latest.details, planned.details))
      return { ok: true, recordId: latest.id, replayed: false, unchanged: true };
  }

  const r = await recordInTx(
    tx,
    { stepId: step.id, ...planned, requestId: input.requestId, expectedLatestId: input.expectedLatestId, studentId: input.studentId },
    staffId,
    { staffConfirm: true, today },
  );
  if (!r.ok) return fail(coreCode(r.code));
  const notificationId = await tx.notifyConfirmed(r.record.id, staffId);
  const row = notificationId ? await tx.confirmedNotification(r.record.id) : null;
  return {
    ok: true, recordId: r.record.id, replayed: false, unchanged: false,
    written: { journeyId: journey.journeyId, stepId: step.id },
    push: row,
  };
}

// --- SQL ----------------------------------------------------------------------------------------

const sql = Prisma.sql;
const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;
const dedupeOf = (recordId: string) => `staff-confirmed-${recordId.toLowerCase()}`;
const storedTitle = z.object({ en: z.string().min(1), mm: z.string().nullish().transform((v) => v ?? "") });
const titleRow = z.object({
  stepTitle: z.unknown(),
  school: z.string().nullable(),
  course: z.string().nullable(),
  level: z.string().nullable(),
  program_min_topik: z.number().nullable(),
  route_min_topik: z.number().nullable(),
});

/** The record's step title, placeholders filled from the active checklist's plan (as 36.2), or null. */
async function titleOfRecord(run: RunSql, recordId: string) {
  const [row] = await run(sql`
    SELECT s.content->'title' AS "stepTitle", c.plan_snapshot->>'university' AS school,
      c.plan_snapshot->>'program' AS course, c.plan_snapshot->>'topik' AS level,
      up.min_topik::float8 AS program_min_topik, ro.min_topik::float8 AS route_min_topik
    FROM step_records r
      JOIN task_steps s ON s.id = r.task_step_id
      JOIN student_journeys j ON j.id = r.journey_id
      LEFT JOIN student_checklists c ON c.id = j.active_checklist_id
      LEFT JOIN university_programs up ON up.id = c.university_program_id
      LEFT JOIN routes ro ON ro.id = c.route_id
    WHERE r.id = ${recordId}::uuid`);
  if (!row) return null;
  const r = titleRow.parse(row);
  const title = storedTitle.safeParse(r.stepTitle);
  return title.success ? fillPlaceholders(r)(title.data) : null;
}

/**
 * The student's staff_confirmed row (36.4): audience student, actor the staff id, payload { taskId, stepId,
 * title } only (no record id, staff name or note), target the step's task; one per record (dedupe key).
 */
export async function insertStaffConfirmed(run: RunSql, recordId: string, actorId: number, log: (line: string) => void = console.warn) {
  const found = await titleOfRecord(run, recordId);
  if (!found) {
    // No step title: the write stands without its notification (ids only in the log).
    log(`confirm_for_student notify=skipped record=${recordId}`);
    return null;
  }
  const title = { en: found.en.slice(0, 200), mm: found.mm.slice(0, 200) };
  return insertedNotificationId(await run(sql`
    INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified)
    SELECT j.student_id, ${actorId}::int, 'student', 'staff_confirmed',
      jsonb_build_object('taskId', t.id::text, 'stepId', s.id::text, 'title', ${json(title)}),
      jsonb_build_object('kind', 'task', 'id', t.id::text, 'stageKey', COALESCE(t.stage_key, t.stage::text), 'stepKey', s.step_key),
      ${dedupeOf(recordId)}, true
    FROM step_records r
      JOIN task_steps s ON s.id = r.task_step_id
      JOIN tasks t ON t.id = r.task_id
      JOIN student_journeys j ON j.id = r.journey_id
    WHERE r.id = ${recordId}::uuid
    ON CONFLICT DO NOTHING
    RETURNING id::text AS id`));
}

/** The stored staff_confirmed row of a record (this record's student only), for the push. */
export async function staffConfirmedRow(run: RunSql, recordId: string) {
  const [row] = await run(sql`
    SELECT n.student_id AS "studentId", n.id::text AS "notificationId" FROM notifications n
    WHERE n.student_id = (SELECT j.student_id FROM step_records r JOIN student_journeys j ON j.id = r.journey_id
        WHERE r.id = ${recordId}::uuid)
      AND n.audience = 'student' AND n.dedupe_key = ${dedupeOf(recordId)}`);
  return row ? z.object({ studentId: z.number().int(), notificationId: z.string() }).parse(row) : null;
}

/** The student's finish-papers rule: every required paper derives Approved (stepCompleted false, as mobile execute.ts). */
export async function requiredPapersApproved(run: RunSql, journeyId: string, checklistId: string, stepId: string) {
  const attempts = await visaAttemptsOf(run, stepId);
  const papers = await visaPapersOf(run, stepId);
  const facts = await loadVisaFacts(run, { journeyId, checklistId, stepId }, attempts);
  const derived = deriveVisa(papers, attempts, facts, false);
  return papers.every((p) => stageRequirement(p.requirement, p.config) !== "required" || derived.get(p.code)?.status === "approved");
}

export function sqlConfirmTx(run: RunSql): ConfirmTx {
  return {
    ...sqlStepRecordTx(run),
    async openAttempt(stepId) {
      const [row] = await run(sql`
        SELECT EXISTS (SELECT 1 FROM submission a WHERE a.task_step_id = ${stepId}::uuid AND a.status = 'submitted') AS open`);
      return z.object({ open: z.boolean() }).parse(row).open;
    },
    requiredPapersApproved: (journeyId, checklistId, stepId) => requiredPapersApproved(run, journeyId, checklistId, stepId),
    async stepConfig(stepId) {
      const [row] = await run(sql`SELECT s.config FROM task_steps s WHERE s.id = ${stepId}::uuid`);
      return z.object({ config: z.unknown() }).parse(row).config;
    },
    notifyConfirmed: (recordId, actorId) => insertStaffConfirmed(run, recordId, actorId),
    confirmedNotification: (recordId) => staffConfirmedRow(run, recordId),
  };
}

export const dbConfirmStore: ConfirmStore = {
  transact: (fn) => dbTransact((run) => fn(sqlConfirmTx(run))),
};
