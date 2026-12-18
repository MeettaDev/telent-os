import "server-only";
import { z } from "zod";
import type { WorkflowStatus } from "@/shared/checklist/status";
import { workflowStatuses } from "@/features/students/types/checklist";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { defaultR2, viewLink, type R2Reader } from "./r2";
import { runDb, type RunSql } from "./sql";
import { sendBlock, type SendBlock } from "./staff-upload-steps";
import { sqlApplicationTx } from "./application-records";
import { applicationStartSql, sameApplicationRun } from "./step-records";
import { fillPlaceholders } from "./student-checklist";

// The University application card's read (feature doc 10.2, Read; GET /api/students/[id]/application):
// any staff member, the student's active checklist's university-application task. Records of the
// current application (09.0 same-application run, newest first, staff note and recorder included:
// staff only), the writing and receipt attempts of the active copy, practice bookings (mobile's
// rule), the Visa-started and pending-plan flags for the guards, and Earlier applications (other
// programs). shortcut: reads run one after another outside a transaction, like the checklist read.

const sql = Prisma.sql;
const TASK = "university-application";
const RECORD_STEPS = ["application-submit", "school-interview", "application-result", "acceptance-tuition"];
const ATTEMPT_STEPS = ["self-introduction", "study-plan", "tuition-receipt"];

export type Text = { en: string; mm: string };
export type FileLink = { id: string; name: string; mimeType: string; url: string | null; expiresAt: string | null };
export type AppRecord = {
  id: string;
  stepId: string;
  stepKey: string;
  kind: string;
  outcome: string | null;
  details: Record<string, unknown>;
  staffNote: string | null;
  recordedBy: { id: number; name: string };
  recordedAt: string;
  files: FileLink[];
};
export type Attempt = { id: string; attempt: number; status: "submitted" | "changes_requested" | "approved"; submittedAt: string };
export type Practice = {
  id: string;
  mode: string;
  startsAt: string;
  timezone: string;
  status: "scheduled" | "delayed" | "completed" | "cancelled" | "no_show";
  meetingLink: string | null;
  completedAt: string | null;
};
export type EarlierApplication = {
  checklistId: string;
  school: string | null;
  program: string | null;
  result: { outcome: "accepted" | "rejected"; decidedOn: string } | null;
  /** The first top-level step not completed on its newest checklist; null when all are. */
  reachedStepKey: string | null;
  date: string;
  records: AppRecord[];
};
export type ApplicationCase = {
  task: { id: string; status: WorkflowStatus };
  school: string | null;
  program: string | null;
  steps: { id: string; key: string; parentKey: string | null; status: WorkflowStatus; title: Text }[];
  records: AppRecord[];
  attempts: { selfIntroduction: Attempt | null; studyPlan: Attempt | null; tuitionReceipt: (Attempt & { files: FileLink[] }) | null };
  /** 36.2: the tuition row's Send for student pill (null: hidden). */
  send: { tuitionReceipt: SendBlock | null };
  practice: { bookings: Practice[]; open: Practice | null };
  visaStarted: boolean;
  pendingReplacementPlan: { version: number } | null;
  earlierApplications: EarlierApplication[];
};
export type ApplicationRead = { task: null } | ApplicationCase;

// --- facts (raw rows) -----------------------------------------------------------------------------

const iso = z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString());
const isoOrNull = iso.nullable();
const status = z.enum(workflowStatuses);
const attemptStatus = z.enum(["submitted", "changes_requested", "approved"]);

const checklistRow = z.object({
  id: z.string(),
  programId: z.string().nullable(),
  assignedAt: iso,
  inRun: z.boolean(),
  active: z.boolean(),
  school: z.string().nullable(),
  program: z.string().nullable(),
});
const stepRow = z.object({
  id: z.string(),
  key: z.string(),
  parentKey: z.string().nullable(),
  status,
  title: z.unknown(),
  checklistId: z.string(),
  taskId: z.string(),
  taskStatus: status,
  /** 36.2: the step's config and content (the send block). */
  config: z.unknown().optional(),
  content: z.unknown().optional(),
});
const recordRow = z.object({
  id: z.string(),
  stepId: z.string(),
  stepKey: z.string(),
  checklistId: z.string().nullable(),
  kind: z.string(),
  outcome: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
  staffNote: z.string().nullable(),
  recordedBy: z.number().int(),
  recorderName: z.string().nullable(),
  recordedAt: iso,
});
const fileRow = z.object({ ownerId: z.string(), id: z.string(), name: z.string(), mimeType: z.string(), storageKey: z.string() });
const attemptRow = z.object({
  id: z.string(),
  stepKey: z.string(),
  checklistId: z.string(),
  attempt: z.number().int(),
  status: attemptStatus,
  submittedAt: iso,
});
const practiceRow = z.object({
  id: z.string(),
  mode: z.string(),
  startsAt: iso,
  timezone: z.string(),
  status: z.enum(["scheduled", "delayed", "completed", "cancelled", "no_show"]),
  meetingLink: z.string().nullable(),
  completedAt: isoOrNull,
});

export type ApplicationFacts = {
  checklists: z.infer<typeof checklistRow>[];
  steps: z.infer<typeof stepRow>[];
  records: z.infer<typeof recordRow>[];
  /** Files of records (ownerId = record id) and of the receipt attempt (ownerId = attempt id). */
  files: z.infer<typeof fileRow>[];
  attempts: z.infer<typeof attemptRow>[];
  practice: Practice[];
  openPractice: Practice | null;
  visaStarted: boolean;
  pendingPlanVersion: number | null;
};

export type ApplicationReader = {
  /** student false: no such student. facts null: no active checklist or no application task. */
  load(studentId: number): Promise<{ student: boolean; facts: ApplicationFacts | null }>;
};

const PRACTICE_COLUMNS = sql`b.id::text, b.mode, b.starts_at AS "startsAt", b.timezone, b.status::text AS status,
  b.meeting_link AS "meetingLink", b.completed_at AS "completedAt"`;

/**
 * The one checklist a task copy is read under (a task can sit on several checklists): the active
 * one, else one in the current same-program run, else the newest. Needs the sameApplicationRun CTEs.
 */
const homeChecklist = (taskId: Prisma.Sql) => sql`(
  SELECT ct.checklist_id::text FROM student_checklist_tasks ct JOIN student_checklists c ON c.id = ct.checklist_id
  WHERE ct.task_id = ${taskId}
  ORDER BY c.id IN (SELECT id FROM active) DESC, c.id IN (SELECT id FROM run) DESC, c.assigned_at DESC, c.id DESC
  LIMIT 1)`;

/** Every record on the application's record steps of the journey, newest first, with its checklist. */
export const recordsSql = (journeyId: string) => sql`
  WITH ${sameApplicationRun(journeyId)}
  SELECT r.id::text, r.task_step_id::text AS "stepId", s.step_key AS "stepKey",
    ${homeChecklist(sql`r.task_id`)} AS "checklistId",
    r.kind, r.outcome, r.details, r.staff_note AS "staffNote", r.recorded_by AS "recordedBy",
    u.name::text AS "recorderName", r.recorded_at AS "recordedAt"
  FROM step_records r
    JOIN task_steps s ON s.id = r.task_step_id AND s.task_id = r.task_id
    JOIN tasks t ON t.id = r.task_id AND t.journey_id = r.journey_id AND t.task_key = ${TASK}
    LEFT JOIN users u ON u.id = r.recorded_by
  WHERE r.journey_id = ${journeyId} AND s.step_key = ANY(${RECORD_STEPS}::text[])
  ORDER BY r.recorded_at DESC, r.id DESC`;

/** The latest attempt of each writing / receipt step copy of the journey, with its checklist. */
export const attemptsSql = (journeyId: string) => sql`
  WITH ${sameApplicationRun(journeyId)}
  SELECT DISTINCT ON (a.task_step_id) a.id::text, s.step_key AS "stepKey",
    ${homeChecklist(sql`t.id`)} AS "checklistId", a.attempt, a.status::text AS status, a.submitted_at AS "submittedAt"
  FROM submission a
    JOIN task_steps s ON s.id = a.task_step_id AND s.step_key = ANY(${ATTEMPT_STEPS}::text[])
    JOIN tasks t ON t.id = s.task_id AND t.journey_id = ${journeyId} AND t.task_key = ${TASK}
  ORDER BY a.task_step_id, a.attempt DESC`;

export function sqlApplicationReader(run: RunSql): ApplicationReader {
  return {
    async load(studentId) {
      const [row] = await run(sql`
        SELECT j.id AS "journeyId", j.active_checklist_id::text AS "checklistId"
        FROM users u
          LEFT JOIN LATERAL (SELECT id, active_checklist_id FROM student_journeys
            WHERE student_id = u.id AND status = 'active' ORDER BY created_at DESC LIMIT 1) j ON true
        WHERE u.id = ${studentId}::int AND u.role = 'student'`);
      if (!row) return { student: false, facts: null };
      const at = z.object({ journeyId: z.string().nullable(), checklistId: z.string().nullable() }).parse(row);
      if (!at.journeyId || !at.checklistId) return { student: true, facts: null };
      const { journeyId, checklistId } = at;

      const checklists = z.array(checklistRow).parse(
        await run(sql`
          WITH ${sameApplicationRun(journeyId)}
          SELECT c.id::text, c.university_program_id AS "programId", c.assigned_at AS "assignedAt",
            c.id IN (SELECT id FROM run) AS "inRun", c.id = ${checklistId}::uuid AS active,
            c.plan_snapshot->>'university' AS school, c.plan_snapshot->>'program' AS program
          FROM student_checklists c WHERE c.journey_id = ${journeyId}
          ORDER BY c.assigned_at, c.id`),
      );
      const steps = z.array(stepRow).parse(
        await run(sql`
          SELECT s.id::text, s.step_key AS key, p.step_key AS "parentKey", s.status::text AS status,
            s.content->'title' AS title, ct.checklist_id::text AS "checklistId", t.id::text AS "taskId",
            t.status::text AS "taskStatus",
            CASE WHEN s.step_key = 'tuition-receipt' THEN s.config END AS config,
            CASE WHEN s.step_key = 'tuition-receipt' THEN s.content END AS content
          FROM student_checklists c
            JOIN student_checklist_tasks ct ON ct.checklist_id = c.id
            JOIN tasks t ON t.id = ct.task_id AND t.task_key = ${TASK}
            JOIN task_steps s ON s.task_id = t.id
            LEFT JOIN task_steps p ON p.id = s.parent_step_id
          WHERE c.journey_id = ${journeyId}
          -- Template order: each top-level step, then its children.
          ORDER BY COALESCE(p.sort_order, s.sort_order), p.id IS NOT NULL, s.sort_order, s.step_key`),
      );
      if (!steps.some((s) => s.checklistId === checklistId)) return { student: true, facts: null };

      const records = z.array(recordRow).parse(await run(recordsSql(journeyId)));
      const attempts = z.array(attemptRow).parse(await run(attemptsSql(journeyId)));
      const receipt = attempts.find((a) => a.checklistId === checklistId && a.stepKey === "tuition-receipt");
      const recordIds = records.map((r) => r.id);
      const files = z.array(fileRow).parse([
        ...(recordIds.length === 0
          ? []
          : await run(sql`
              SELECT f.step_record_id::text AS "ownerId", e.id::text, e.name, e.mime_type AS "mimeType",
                e.storage_key AS "storageKey"
              FROM step_record_files f JOIN evidence_files e ON e.id = f.evidence_file_id
              WHERE f.step_record_id = ANY(${recordIds}::uuid[])
              ORDER BY f.step_record_id, f.sort_order`)),
        ...(!receipt
          ? []
          : await run(sql`
              SELECT f.submission_id::text AS "ownerId", e.id::text, e.name, e.mime_type AS "mimeType",
                e.storage_key AS "storageKey"
              FROM submission_file f JOIN evidence_files e ON e.id = f.evidence_file_id
              WHERE f.submission_id = ${receipt.id}::uuid ORDER BY f.sort_order`)),
      ]);
      // Practice of the current application (mobile server/application/repository.ts practiceSql).
      const practice = z.array(practiceRow).parse(
        await run(sql`
          SELECT ${PRACTICE_COLUMNS} FROM booking b
          WHERE b.journey_id = ${journeyId} AND b.purpose = 'interview_practice'
            AND b.created_at >= (SELECT "startedAt" FROM (${applicationStartSql(journeyId)}) s)
          ORDER BY b.created_at DESC, b.id DESC`),
      );
      const [open] = z.array(practiceRow).parse(
        await run(sql`
          SELECT ${PRACTICE_COLUMNS} FROM booking b
          WHERE b.journey_id = ${journeyId} AND b.purpose = 'interview_practice' AND b.status IN ('scheduled', 'delayed')
          ORDER BY b.starts_at, b.id LIMIT 1`),
      );
      const tx = sqlApplicationTx(run);
      return {
        student: true,
        facts: {
          checklists,
          steps,
          records,
          files,
          attempts,
          practice,
          openPractice: open ?? null,
          visaStarted: await tx.visaStarted(journeyId, checklistId),
          pendingPlanVersion: await tx.pendingPlanVersion(journeyId, checklistId),
        },
      };
    },
  };
}

// --- the builder ------------------------------------------------------------------------------------

type Sign = (file: { id: string; storageKey: string; mimeType: string }) => Promise<{ url: string | null; expiresAt: string | null }>;

const storedText = z.object({ en: z.string(), mm: z.string().nullish() });
const resultDetails = z.object({ decidedOn: z.string() });

/** The card from the loaded rows; signs every file link (5 minutes). */
export async function buildApplication(f: ApplicationFacts, sign: Sign): Promise<ApplicationCase> {
  const active = f.checklists.find((c) => c.active);
  const activeSteps = f.steps.filter((s) => s.checklistId === active?.id);
  const fill = fillPlaceholders({ school: active?.school ?? null, course: active?.program ?? null, level: null });

  const linksOf = async (ownerId: string): Promise<FileLink[]> =>
    Promise.all(
      f.files
        .filter((x) => x.ownerId === ownerId)
        .map(async (x) => ({ id: x.id, name: x.name, mimeType: x.mimeType, ...(await sign(x)) })),
    );
  const shown = async (r: ApplicationFacts["records"][number]): Promise<AppRecord> => ({
    id: r.id,
    stepId: r.stepId,
    stepKey: r.stepKey,
    kind: r.kind,
    outcome: r.outcome,
    details: r.details,
    staffNote: r.staffNote,
    recordedBy: { id: r.recordedBy, name: r.recorderName ?? "" },
    recordedAt: r.recordedAt,
    files: await linksOf(r.id),
  });
  const inRun = new Set(f.checklists.filter((c) => c.inRun).map((c) => c.id));
  const attemptOf = (key: string): Attempt | null => {
    const a = f.attempts.find((x) => x.checklistId === active?.id && x.stepKey === key);
    return a ? { id: a.id, attempt: a.attempt, status: a.status, submittedAt: a.submittedAt } : null;
  };
  const receipt = attemptOf("tuition-receipt");
  const receiptStep = activeSteps.find((s) => s.key === "tuition-receipt");

  return {
    task: { id: activeSteps[0].taskId, status: activeSteps[0].taskStatus },
    school: active?.school?.trim() || null,
    program: active?.program?.trim() || null,
    steps: activeSteps.map((s) => {
      const t = storedText.safeParse(s.title);
      const en = t.success ? t.data.en : s.key;
      return { id: s.id, key: s.key, parentKey: s.parentKey, status: s.status, title: fill({ en, mm: (t.success && t.data.mm) || en }) };
    }),
    records: await Promise.all(f.records.filter((r) => r.checklistId && inRun.has(r.checklistId)).map(shown)),
    attempts: {
      selfIntroduction: attemptOf("self-introduction"),
      studyPlan: attemptOf("study-plan"),
      tuitionReceipt: receipt && { ...receipt, files: await linksOf(receipt.id) },
    },
    send: {
      tuitionReceipt: receiptStep
        ? sendBlock({ stepId: receiptStep.id, status: receiptStep.status, config: receiptStep.config, content: receiptStep.content }, fill)
        : null,
    },
    practice: { bookings: f.practice, open: f.openPractice },
    visaStarted: f.visaStarted,
    pendingReplacementPlan: f.pendingPlanVersion === null ? null : { version: f.pendingPlanVersion },
    earlierApplications: await earlierOf(f, active?.programId ?? null, shown),
  };
}

/**
 * Earlier applications (H1): runs of consecutive same-program checklists outside the current one whose
 * program differs from the active one and that have records or attempts; newest first.
 */
async function earlierOf(
  f: ApplicationFacts,
  activeProgram: string | null,
  shown: (r: ApplicationFacts["records"][number]) => Promise<AppRecord>,
): Promise<EarlierApplication[]> {
  const runs: ApplicationFacts["checklists"][] = [];
  for (const c of f.checklists.filter((x) => !x.inRun)) {
    const last = runs.at(-1);
    const prev = last?.at(-1);
    if (last && prev && prev.programId === c.programId && f.checklists.indexOf(prev) === f.checklists.indexOf(c) - 1) last.push(c);
    else runs.push([c]);
  }
  const out: EarlierApplication[] = [];
  for (const run of runs.reverse()) {
    const newest = run[run.length - 1];
    if (newest.programId === activeProgram) continue;
    const ids = new Set(run.map((c) => c.id));
    const records = f.records.filter((r) => r.checklistId && ids.has(r.checklistId));
    const attempts = f.attempts.filter((a) => ids.has(a.checklistId));
    if (records.length === 0 && attempts.length === 0) continue;
    const result = records.find((r) => r.kind === "application_result");
    const decided = resultDetails.safeParse(result?.details);
    const outcome = z.enum(["accepted", "rejected"]).safeParse(result?.outcome);
    const topLevel = f.steps.filter((s) => s.checklistId === newest.id && s.parentKey === null);
    const dates = [...records.map((r) => r.recordedAt), ...attempts.map((a) => a.submittedAt)].sort();
    out.push({
      checklistId: newest.id,
      school: newest.school?.trim() || null,
      program: newest.program?.trim() || null,
      result: decided.success && outcome.success ? { outcome: outcome.data, decidedOn: decided.data.decidedOn } : null,
      reachedStepKey: topLevel.find((s) => s.status !== "completed")?.key ?? null,
      date: dates.at(-1) ?? newest.assignedAt,
      records: await Promise.all(records.map(shown)),
    });
  }
  return out;
}

// --- entry points -----------------------------------------------------------------------------------

type GetStaff = () => Promise<{ userId: number } | null>;
type LogError = (line: string, error: unknown) => void;
type Deps = { getStaff: GetStaff; reader?: ApplicationReader; r2?: () => R2Reader; logError?: LogError };

const headers = { "Cache-Control": "no-store" };
// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

/** GET /api/students/[id]/application → ApplicationRead; 401 without staff, 404 bad id or non-student. */
export async function applicationResponse(id: string, deps: Deps): Promise<Response> {
  if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return Response.json({ error: "not_found" }, { status: 404, headers });
  const logError = deps.logError ?? defaultLogError;
  try {
    const loaded = await (deps.reader ?? sqlApplicationReader(runDb)).load(studentId.data);
    if (!loaded.student) return Response.json({ error: "not_found" }, { status: 404, headers });
    if (!loaded.facts) return Response.json({ task: null } satisfies ApplicationRead, { headers });
    const sign: Sign = (file) => viewLink(file.id, file.storageKey, file.mimeType, deps.r2 ?? defaultR2, logError);
    return Response.json((await buildApplication(loaded.facts, sign)) satisfies ApplicationRead, { headers });
  } catch (error) {
    logError(`application.read_failed student=${studentId.data}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
