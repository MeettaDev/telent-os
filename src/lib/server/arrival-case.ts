import "server-only";
import { z } from "zod";
import { arcDueOn } from "@/shared/arrival/dates";
import type { WorkflowStatus } from "@/shared/checklist/status";
import { recordSchemas, type RecordInput } from "@/shared/steps/record-kinds";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { runDb, type RunSql } from "./sql";
import { sendBlock, type SendBlock } from "./staff-upload-steps";
import { fillPlaceholders } from "./student-checklist";
import { latestRecord, readChecklist, type RecordRow } from "./step-records";
import type { AttemptSummary } from "./visa-case";

// The Arrival card's read (feature doc 12.1, GET /api/students/[id]/arrival): any staff member, the
// student's active checklist only, no case while the arrival task is locked (visa not Issued) or
// missing. The itinerary is the latest arrival_itinerary row (latestRecord, journey-wide); its id is
// the dialog's expectedLatestId. Staff fields (the staff note) are included: staff only.
// shortcut: reads run one after another outside a transaction, like the Visa card's read.

const sql = Prisma.sql;

/** 36.2 UAT: the active checklist's plan values that fill the send guidance (student-checklist fillPlaceholders). */
export type PlanFill = Parameters<typeof fillPlaceholders>[0];
const NO_PLAN: PlanFill = { school: null, course: null, level: null };
const planRow = z.object({
  school: z.string().nullable(),
  course: z.string().nullable(),
  level: z.string().nullable(),
  program_min_topik: z.number().nullable(),
  route_min_topik: z.number().nullable(),
});
const ARRIVAL_TASK = "arrival";
type UploadKey = "book-flight" | "school-check-in" | "alien-registration";
type ConfirmKey = "before-flight" | "confirm-arrival";

type StepFact = {
  id: string; key: string; status: WorkflowStatus; completedAt: string | null;
  /** 36.2: the step's config and content (the send block's file rules and guidance). */
  config?: unknown; content?: unknown;
};

/** What the reader loads for the builder: raw rows, no rules applied. */
export type ArrivalCaseFacts = {
  task: { id: string; status: WorkflowStatus };
  steps: StepFact[];
  /** Newest attempt per upload step (null: none). */
  attempts: Record<UploadKey, AttemptSummary | null>;
  itinerary: RecordRow | null;
  /** staff_note of the latest staff-written arrival_itinerary row. */
  staffNote: string | null;
  /** 36.4: the latest step_confirmed per confirm step (absent: none read). */
  confirmed?: Record<ConfirmKey, RecordRow | null>;
  /** 36.2 UAT: the plan values that fill the send guidance's placeholders; absent: fallbacks. */
  plan?: PlanFill | null;
};

export type ArrivalCaseReader = {
  /** student false: no such student. facts null: no active checklist or no arrival task. */
  load(studentId: number): Promise<{ student: boolean; facts: ArrivalCaseFacts | null }>;
};

type Base = { stepId: string; status: WorkflowStatus; completedAt: string | null };
type Upload<D extends string> = Base & {
  documentId: D;
  latestAttempt: AttemptSummary | null;
  /** 36.2: the Send for student pill (null: hidden). */
  send: SendBlock | null;
};

export type ArrivalCase = {
  taskId: string;
  taskStatus: WorkflowStatus;
  steps: {
    bookFlight: Upload<"arrival-ticket"> | null;
    /** 36.4: latestRecordId is the latest step_confirmed id (Confirm for student's expectedLatestId); null: none. */
    beforeFlight: (Base & { latestRecordId: string | null }) | null;
    confirmArrival: (Base & { latestRecordId: string | null }) | null;
    schoolCheckIn: Upload<"arrival-contract"> | null;
    alienRegistration: Upload<"arrival-arc"> | null;
  };
  itinerary: {
    id: string;
    details: RecordInput<"arrival_itinerary">["details"];
    recordedAt: string;
    staffNote: string | null;
  } | null;
  /** YYYY-MM-DD: Korea date of I arrived + 90 days; null before I arrived. */
  arcDueOn: string | null;
};

/** A stored row that does not fit its schema; the code names the kind (no student data). */
class ArrivalCaseError extends Error {
  constructor(readonly code: string) {
    super(`Arrival case row does not fit the contract: ${code}`);
  }
}

/** The card from the loaded rows; null when the arrival task is locked. */
export function buildArrivalCase(f: ArrivalCaseFacts): ArrivalCase | null {
  if (f.task.status === "locked") return null;
  const step = (key: string): Base | null => {
    const s = f.steps.find((x) => x.key === key);
    return s ? { stepId: s.id, status: s.status, completedAt: s.completedAt } : null;
  };
  const upload = <D extends string>(key: UploadKey, documentId: D): Upload<D> | null => {
    const s = step(key);
    const fact = f.steps.find((x) => x.key === key);
    if (!s || !fact) return null;
    // Only a sent step shows its file: a step that reopened or re-locked never shows an old "Sent".
    const sent = s.status === "submitted" || s.status === "completed";
    const send = sendBlock({ stepId: s.stepId, status: s.status, config: fact.config, content: fact.content }, fillPlaceholders(f.plan ?? NO_PLAN));
    return { ...s, documentId, latestAttempt: sent ? f.attempts[key] : null, send };
  };
  let itinerary: ArrivalCase["itinerary"] = null;
  if (f.itinerary) {
    const parsed = recordSchemas.arrival_itinerary.safeParse({ outcome: f.itinerary.outcome, details: f.itinerary.details });
    if (!parsed.success) throw new ArrivalCaseError("arrival_itinerary");
    itinerary = { id: f.itinerary.id, details: parsed.data.details, recordedAt: f.itinerary.recordedAt, staffNote: f.staffNote };
  }
  const confirmStep = (key: ConfirmKey) => {
    const s = step(key);
    return s && { ...s, latestRecordId: f.confirmed?.[key]?.id ?? null };
  };
  const confirmArrival = confirmStep("confirm-arrival");
  const arrivedAt = confirmArrival?.status === "completed" ? confirmArrival.completedAt : null;
  return {
    taskId: f.task.id,
    taskStatus: f.task.status,
    steps: {
      bookFlight: upload("book-flight", "arrival-ticket"),
      beforeFlight: confirmStep("before-flight"),
      confirmArrival,
      schoolCheckIn: upload("school-check-in", "arrival-contract"),
      alienRegistration: upload("alien-registration", "arrival-arc"),
    },
    itinerary,
    arcDueOn: arrivedAt ? arcDueOn(arrivedAt) : null,
  };
}

// --- the SQL reader ------------------------------------------------------------------------------

const iso = z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString());
const attemptRow = z.object({
  id: z.string(),
  attempt: z.number().int(),
  status: z.enum(["submitted", "changes_requested", "approved"]),
  submittedAt: iso,
});

async function latestAttemptOf(run: RunSql, stepId: string | undefined): Promise<AttemptSummary | null> {
  if (!stepId) return null;
  const [row] = await run(sql`
    SELECT a.id::text, a.attempt, a.status::text AS status, a.submitted_at AS "submittedAt"
    FROM submission a WHERE a.task_step_id = ${stepId}::uuid ORDER BY a.attempt DESC LIMIT 1`);
  return row ? attemptRow.parse(row) : null;
}

export function sqlArrivalCaseReader(run: RunSql): ArrivalCaseReader {
  return {
    async load(studentId) {
      // The student's newest active journey; every later read is keyed by its ids.
      const [row] = await run(sql`
        SELECT j.id AS "journeyId", j.active_checklist_id::text AS "checklistId",
          -- 36.2 UAT: the plan values the send guidance's placeholders take (as the checklist header).
          c.plan_snapshot->>'university' AS school, c.plan_snapshot->>'program' AS course, c.plan_snapshot->>'topik' AS level,
          up.min_topik::float8 AS program_min_topik, ro.min_topik::float8 AS route_min_topik
        FROM users u
          LEFT JOIN LATERAL (SELECT id, active_checklist_id FROM student_journeys
            WHERE student_id = u.id AND status = 'active' ORDER BY created_at DESC LIMIT 1) j ON true
          LEFT JOIN student_checklists c ON c.id = j.active_checklist_id AND c.journey_id = j.id
          LEFT JOIN university_programs up ON up.id = c.university_program_id
          LEFT JOIN routes ro ON ro.id = c.route_id
        WHERE u.id = ${studentId}::int AND u.role = 'student'`);
      if (!row) return { student: false, facts: null };
      const at = z.object({ journeyId: z.string().nullable(), checklistId: z.string().nullable() }).parse(row);
      const plan = planRow.parse(row);
      if (!at.journeyId || !at.checklistId) return { student: true, facts: null };
      const { journeyId } = at;

      const list = await readChecklist(run, at.checklistId);
      const task = list.tasks.find((t) => t.key === ARRIVAL_TASK);
      if (!task) return { student: true, facts: null };
      const base = { task: { id: task.id, status: task.status } };
      if (task.status === "locked")
        return { student: true, facts: { ...base, steps: [], attempts: noAttempts(), itinerary: null, staffNote: null } };

      const steps = z
        .array(z.object({
          id: z.string(),
          key: z.string(),
          status: z.enum(["locked", "current", "submitted", "changes_requested", "completed"]),
          completedAt: iso.nullable(),
          config: z.unknown(),
          content: z.unknown(),
        }))
        .parse(await run(sql`
          SELECT s.id::text, s.step_key AS key, s.status::text AS status, s.completed_at AS "completedAt",
            s.config, s.content
          FROM task_steps s WHERE s.task_id = ${task.id}::uuid ORDER BY s.sort_order, s.id`));
      const idOf = (key: UploadKey) => steps.find((s) => s.key === key)?.id;
      const [note] = await run(sql`
        SELECT r.staff_note AS "staffNote" FROM step_records r
          JOIN task_steps s ON s.id = r.task_step_id AND s.task_id = r.task_id
          JOIN users u ON u.id = r.recorded_by AND u.role IN ('admin', 'super_admin')
        WHERE r.journey_id = ${journeyId} AND s.step_key = 'book-flight' AND r.kind = 'arrival_itinerary'
        ORDER BY r.recorded_at DESC, r.id DESC LIMIT 1`);
      return {
        student: true,
        facts: {
          ...base,
          steps,
          attempts: {
            "book-flight": await latestAttemptOf(run, idOf("book-flight")),
            "school-check-in": await latestAttemptOf(run, idOf("school-check-in")),
            "alien-registration": await latestAttemptOf(run, idOf("alien-registration")),
          },
          itinerary: await latestRecord(run, journeyId, "book-flight", "arrival_itinerary"),
          plan,
          staffNote: note ? z.object({ staffNote: z.string().nullable() }).parse(note).staffNote : null,
          confirmed: {
            "before-flight": await latestRecord(run, journeyId, "before-flight", "step_confirmed"),
            "confirm-arrival": await latestRecord(run, journeyId, "confirm-arrival", "step_confirmed"),
          },
        },
      };
    },
  };
}

const noAttempts = (): ArrivalCaseFacts["attempts"] => ({
  "book-flight": null,
  "school-check-in": null,
  "alien-registration": null,
});

// --- entry points ---------------------------------------------------------------------------------

type GetStaff = () => Promise<{ userId: number } | null>;
type LogError = (line: string, error: unknown) => void;
type Deps = { getStaff: GetStaff; reader?: ArrivalCaseReader; logError?: LogError };

export type ArrivalCaseResult =
  | { ok: true; case: ArrivalCase | null }
  | { ok: false; code: "UNAUTHORIZED" | "NOT_FOUND" };

/** getArrivalCase(studentId): staff session first; NOT_FOUND for a non-student id. */
export async function getArrivalCase(
  studentId: number,
  { getStaff, reader = sqlArrivalCaseReader(runDb) }: Deps,
): Promise<ArrivalCaseResult> {
  if (!(await getStaff())) return { ok: false, code: "UNAUTHORIZED" };
  const loaded = await reader.load(studentId);
  if (!loaded.student) return { ok: false, code: "NOT_FOUND" };
  return { ok: true, case: loaded.facts ? buildArrivalCase(loaded.facts) : null };
}

const headers = { "Cache-Control": "no-store" };
// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

/** GET /api/students/[id]/arrival → { case: ArrivalCase | null }; 401 without staff, 404 bad id or non-student. */
export async function arrivalCaseResponse(id: string, deps: Deps): Promise<Response> {
  if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return Response.json({ error: "not_found" }, { status: 404, headers });
  try {
    const r = await getArrivalCase(studentId.data, deps);
    if (!r.ok)
      return r.code === "UNAUTHORIZED"
        ? Response.json({ error: "unauthorized" }, { status: 401, headers })
        : Response.json({ error: "not_found" }, { status: 404, headers });
    return Response.json({ case: r.case }, { headers });
  } catch (error) {
    const row = error instanceof ArrivalCaseError ? ` row=${error.code}` : "";
    (deps.logError ?? defaultLogError)(`arrival.read_failed student=${studentId.data}${row}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
