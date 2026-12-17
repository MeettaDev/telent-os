import "server-only";
import { z } from "zod";
import {
  checklistViews,
  longTermTaskKeys,
  workflowStatuses,
  type ChecklistContent,
  type ChecklistStep,
  type ChecklistView,
  type StudentChecklistPage,
} from "@/features/students/types/checklist";
import { actorSchema, kindSchema, requirementSchema, type Text } from "@/features/task-templates/schemas";
import { reviewDocumentOfStep, staffItemDocumentId, taskRowStepKeys } from "@/features/students/review-documents";
import { isProtectedKey, PROTECTED_KEYS } from "@/shared/steps/protected-keys";
import { byStageOrder, opensOnForRead, parseStages } from "@/shared/checklist/status";
import { topikTarget } from "@/shared/goals/targets";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { staffUploadStep } from "./staff-upload-steps";
import { inRun, sameApplicationRun } from "./step-records";
import { currentRegistrations } from "./topik-current-registrations";

// Checklist process view (feature doc 06.3), read-only, any staff member. Mirrors the mobile
// GET /api/checklist (meetta-v3 server/checklist): four reads, every child read scoped through
// student_checklist_tasks by the checklist and journey ids taken from the journey row. Selects
// only what the screen shows (title, status, kind, dates, paper requirement) plus the keys that
// build the tree; ordering columns stay in ORDER BY.
// shortcut: a confirm racing these reads may mix lists; from 07 run them in one read-only transaction.

type GetStaff = () => Promise<{ userId: number } | null>;

/** journey_id null: no active journey. checklist_id null: nothing confirmed (or the pointer is dangling). */
export type HeaderRow = {
  journey_id: string | null;
  has_previous: boolean;
  checklist_id: string | null;
  is_previous: boolean;
  plan_version: number | null;
  template_revision: number | null;
  assigned_at: Date | null;
  school: string | null;
  course: string | null;
  level: string | null;
  /** 09.0 TOPIK target inputs from the checklist's program and route (min_topik). */
  program_min_topik?: number | string | null;
  route_min_topik?: number | string | null;
  /** 35.5: student_checklists.stages (NULL = the six built-ins). */
  stages?: unknown;
};

type TaskRow = {
  id: string;
  task_key: string;
  stage: string;
  status: string;
  due_at: Date | null;
  completed_at: Date | null;
  content: unknown;
};

type StepRow = {
  id: string;
  task_id: string;
  step_key: string;
  parent_step_id: string | null;
  kind: string;
  actor: string;
  status: string;
  due_at: Date | null;
  completed_at: Date | null;
  content: unknown;
  /** config->>'opensAt' (09.0). */
  opens_at?: string | null;
  /** 36.1: task_steps.completion and config->>'reviewScope' (staffUploadStep). */
  completion?: string;
  review_scope?: string | null;
};

type PaperRow = {
  task_step_id: string;
  paper_code: string;
  requirement: string;
};

/** 07.2/09.0: per task, the row attempt across its on-row review steps (submitted first, then newest). */
type AttemptRow = {
  task_id: string;
  step_key: string;
  attempt: number;
  submitted_at: Date;
  status: string;
  decided_by: string | null;
  decided_at: Date | null;
};

/** 28.1: the journey's newest task_skip_events row per task key, with its staff name. */
type SkipEventRow = {
  task_key: string;
  last_event_id: string;
  action: string;
  acted_at: Date;
  by_name: string;
};

/** 35.4: a step record on a staff-added step key (latestRecord scope), newest first. */
type ItemRecordRow = {
  id: string;
  step_key: string;
  kind: string;
  outcome: string | null;
  details: unknown;
};

/** 35.4: the newest attempt of each staff-added upload step of the checklist. */
type ItemAttemptRow = Omit<AttemptRow, "task_id"> & { task_step_id: string };

/** The session of the journey's current-cycle topik_registration (dates YYYY-MM-DD), or null. */
export type SessionRow = { test_date: string; score_release_on: string } | null;

export type TreeRows = {
  tasks: TaskRow[];
  steps: StepRow[];
  papers: PaperRow[];
  attempts: AttemptRow[];
  session?: SessionRow;
  /** Asia/Yangon today (YYYY-MM-DD); the read passes the database's. */
  today?: string;
  skipEvents?: SkipEventRow[];
  itemRecords?: ItemRecordRow[];
  itemAttempts?: ItemAttemptRow[];
};

export type ChecklistStore = {
  /** The student (role = 'student') with the newest active journey and the chosen checklist; null otherwise. */
  header(studentId: number, view: ChecklistView): Promise<HeaderRow | null>;
  tree(checklistId: string, journeyId: string): Promise<TreeRows>;
};

const sql = Prisma.sql;
const member = (checklistId: string, journeyId: string) =>
  sql`ct.checklist_id = ${checklistId}::uuid AND ct.journey_id = ${journeyId}`;
/** 35.4: a staff-added step (key outside PROTECTED_KEYS). */
const staffAdded = sql`s.step_key <> ALL(${Object.keys(PROTECTED_KEYS)}::text[])`;
/** The attempt's latest review; a carried attempt shows its original's (07.1). Staff name only. */
const attemptDecision = sql`LEFT JOIN LATERAL (SELECT u.name::text AS name, sr.reviewed_at FROM submission_reviews sr
            JOIN users u ON u.id = sr.reviewer_id
          WHERE sr.submission_id IN (a.id, a.carried_from_id)
          ORDER BY (sr.submission_id = a.id) DESC, sr.sequence DESC LIMIT 1) r ON true`;

/**
 * The SQL store on a client. Named columns only; the plan snapshot is read as three fields.
 * The pointer is picked with CASE on the validated view: previous only when one is set on this journey.
 */
export const sqlChecklistStore = (client: Pick<typeof db, "$queryRaw">): ChecklistStore => ({
  async header(studentId, view) {
    const [row] = await client.$queryRaw<HeaderRow[]>`
      SELECT j.id AS journey_id, (pc.id IS NOT NULL) AS has_previous,
        c.id::text AS checklist_id, (c.id IS NOT NULL AND c.id = pc.id) AS is_previous,
        c.plan_version, c.template_revision, c.assigned_at,
        c.plan_snapshot->>'university' AS school, c.plan_snapshot->>'program' AS course,
        c.plan_snapshot->>'topik' AS level,
        up.min_topik::float8 AS program_min_topik, ro.min_topik::float8 AS route_min_topik, c.stages
      FROM users u
        LEFT JOIN LATERAL (SELECT id, active_checklist_id, previous_checklist_id FROM student_journeys
          WHERE student_id = u.id AND status = 'active' ORDER BY created_at DESC LIMIT 1) j ON true
        LEFT JOIN student_checklists pc ON pc.id = j.previous_checklist_id AND pc.journey_id = j.id
        LEFT JOIN student_checklists c ON c.journey_id = j.id AND c.id =
          CASE WHEN ${view}::text = 'previous' AND pc.id IS NOT NULL THEN pc.id
            ELSE j.active_checklist_id END
        LEFT JOIN university_programs up ON up.id = c.university_program_id
        LEFT JOIN routes ro ON ro.id = c.route_id
      WHERE u.id = ${studentId} AND u.role = 'student'`;
    return row ?? null;
  },
  async tree(checklistId, journeyId) {
    const [tasks, steps, papers, attempts, sessions, days, skipEvents, itemRecords, itemAttempts] = await Promise.all([
      client.$queryRaw<TaskRow[]>`
        SELECT t.id::text AS id, t.task_key, COALESCE(t.stage_key, t.stage::text) AS stage, t.status::text AS status,
          t.due_at, t.completed_at, t.content->'title' AS content
        FROM student_checklist_tasks ct
        JOIN tasks t ON t.id = ct.task_id AND t.journey_id = ct.journey_id
        WHERE ${member(checklistId, journeyId)}
        -- 35.5: the stage order is the checklist's; buildChecklistPage sorts by it (stable).
        ORDER BY t.sort_order, t.task_key`,
      client.$queryRaw<StepRow[]>`
        SELECT s.id::text AS id, s.task_id::text AS task_id, s.step_key,
          s.parent_step_id::text AS parent_step_id, s.kind::text AS kind, s.actor::text AS actor, s.status::text AS status,
          s.due_at, s.completed_at, s.content->'title' AS content, s.config->>'opensAt' AS opens_at,
          s.completion::text AS completion, s.config->>'reviewScope' AS review_scope
        FROM task_steps s
        JOIN student_checklist_tasks ct ON ct.task_id = s.task_id
        WHERE ${member(checklistId, journeyId)}
        ORDER BY s.task_id, s.sort_order, s.step_key`,
      client.$queryRaw<PaperRow[]>`
        SELECT p.task_step_id::text AS task_step_id, p.paper_code,
          p.requirement::text AS requirement
        FROM task_papers p
        JOIN student_checklist_tasks ct ON ct.task_id = p.task_id
        WHERE ${member(checklistId, journeyId)}
        ORDER BY p.task_step_id, (p.config->>'order')::numeric NULLS LAST, p.paper_code`,
      client.$queryRaw<AttemptRow[]>`
        SELECT DISTINCT ON (s.task_id) s.task_id::text AS task_id, s.step_key, a.attempt, a.submitted_at,
          a.status::text AS status, r.name AS decided_by, r.reviewed_at AS decided_at
        FROM task_steps s
        JOIN student_checklist_tasks ct ON ct.task_id = s.task_id
        JOIN submission a ON a.task_step_id = s.id AND a.task_id = s.task_id
        ${attemptDecision}
        WHERE ${member(checklistId, journeyId)}
          AND s.step_key IN (${Prisma.join([...taskRowStepKeys])})
          AND a.attempt = (SELECT max(b.attempt) FROM submission b WHERE b.task_step_id = s.id)
        ORDER BY s.task_id, (a.status = 'submitted') DESC, a.submitted_at DESC, a.attempt DESC`,
      // 09.3: the current cycle's session (retake rule, currentRegistrations): none after a retake
      // until she registers again.
      client.$queryRaw<{ test_date: string; score_release_on: string }[]>`
        WITH ${currentRegistrations}
        SELECT ts.test_date::text AS test_date, ts.score_release_on::text AS score_release_on
        FROM current_registration x JOIN topik_sessions ts ON ts.id::text = x.session_id
        WHERE x.journey_id = ${journeyId}`,
      client.$queryRaw<{ today: string }[]>`
        SELECT (now() AT TIME ZONE 'Asia/Yangon')::date::text AS today`,
      // 28.1: newest skip event per key on the journey (any checklist), same order as every reader.
      client.$queryRaw<SkipEventRow[]>`
        SELECT DISTINCT ON (e.task_key) e.task_key, e.id::text AS last_event_id, e.action, e.acted_at,
          u.name::text AS by_name
        FROM task_skip_events e JOIN users u ON u.id = e.acted_by
        WHERE e.journey_id = ${journeyId}
        ORDER BY e.task_key, e.acted_at DESC, e.id DESC`,
      // 35.4: records on staff-added step keys, in latestRecord's scope (journey-wide; application
      // and visa tasks within the same-application run), newest first.
      client.$queryRaw<ItemRecordRow[]>`
        WITH ${sameApplicationRun(journeyId)}
        SELECT r.id::text AS id, s.step_key, r.kind, r.outcome, r.details
        FROM step_records r
          JOIN task_steps s ON s.id = r.task_step_id AND s.task_id = r.task_id
          JOIN tasks t ON t.id = r.task_id AND t.journey_id = r.journey_id
        WHERE r.journey_id = ${journeyId} AND ${staffAdded} AND ${inRun}
        ORDER BY r.recorded_at DESC, r.id DESC`,
      client.$queryRaw<ItemAttemptRow[]>`
        SELECT DISTINCT ON (s.id) s.id::text AS task_step_id, s.step_key, a.attempt, a.submitted_at,
          a.status::text AS status, r.name AS decided_by, r.reviewed_at AS decided_at
        FROM task_steps s
        JOIN student_checklist_tasks ct ON ct.task_id = s.task_id
        JOIN submission a ON a.task_step_id = s.id AND a.task_id = s.task_id
        ${attemptDecision}
        WHERE ${member(checklistId, journeyId)} AND s.kind = 'upload' AND ${staffAdded}
        ORDER BY s.id, a.attempt DESC`,
    ]);
    return {
      tasks, steps, papers, attempts, session: sessions[0] ?? null, today: days[0]?.today, skipEvents, itemRecords, itemAttempts,
    };
  },
});

// Template text: Myanmar is optional, so a missing mm reads as ''.
const storedText = z.object({ en: z.string(), mm: z.string().nullish().transform((v) => v ?? "") });
const status = z.enum(workflowStatuses);

// Same fallbacks as mobile (meetta-v3 server/checklist/build-checklist.ts).
const fallbacks = {
  school: { en: "your school", mm: "သင့်ကျောင်း" },
  course: { en: "your program", mm: "သင့်ဘာသာရပ်" },
  level: { en: "—", mm: "—" },
} as const;
type Token = keyof typeof fallbacks;
const tokens: Token[] = ["school", "course", "level"];
type Fill = (value: Text) => Text;

/**
 * Literal replace of {{school}} {{course}} {{level}}; an empty plan value uses each language's fallback.
 * The one admin filler: the checklist read and the document review read (08.3) both use it.
 */
export function fillPlaceholders(
  plan: Pick<HeaderRow, Token> & Partial<Pick<HeaderRow, "program_min_topik" | "route_min_topik">>,
): Fill {
  // 09.0: {{level}} is the TOPIK target number ("Level 2" → "2"), "—" without a target.
  const level = topikTargetLevel(plan.level, plan.program_min_topik, plan.route_min_topik);
  const raw = { ...plan, level: level === null ? null : String(level) };
  const value = (token: Token, lang: "en" | "mm") => raw[token]?.trim() || fallbacks[token][lang];
  // One pass over the template so a plan value holding "{{course}}" stays literal.
  const fill = (input: string, lang: "en" | "mm") =>
    input
      .split(/(\{\{(?:school|course|level)\}\})/)
      .map((part) => {
        const token = tokens.find((t) => part === `{{${t}}}`);
        return token ? value(token, lang) : part;
      })
      .join("");
  return (text) => ({ en: fill(text.en, "en"), mm: fill(text.mm, "mm") });
}

const minTopik = (v: number | string | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);

/** The TOPIK target level from the plan text, program and route (shared/goals/targets.ts). */
export const topikTargetLevel = (
  plan: string | null,
  programMin?: number | string | null,
  routeMin?: number | string | null,
): number | null =>
  topikTarget({ planTopik: plan, programMinTopik: minTopik(programMin), routeMinTopik: minTopik(routeMin) })
    ?.level ?? null;

/** opensOn for the read (shared/checklist/status.ts opensOnForRead). */
const stepOpensOn = (opensAt: string | null | undefined, session: SessionRow | undefined, today: string | undefined) =>
  session && today
    ? opensOnForRead(opensAt, { testDate: session.test_date, scoreReleaseOn: session.score_release_on }, today)
    : null;

/** A stored row that does not fit the contract; `code` names it by template key (no student data). */
class ChecklistRowError extends Error {
  constructor(readonly code: string) {
    super(`Checklist row does not fit the contract: ${code}`);
  }
}

function named<T>(code: string, map: () => T): T {
  try {
    return map();
  } catch (error) {
    if (error instanceof ChecklistRowError) throw error;
    throw new ChecklistRowError(code);
  }
}

/** `raw` is the stored content's title only (selected as content->'title'). */
const toContent = (raw: unknown, fill: Fill): ChecklistContent => ({ title: fill(storedText.parse(raw)) });

const iso = (date: Date | null) => date?.toISOString() ?? null;

// 35.4 stored item record details (shared/steps/record-kinds.ts wrote them).
const itemAppointment = z.object({ date: z.string(), time: z.string(), place: z.string() });
const itemDone = z.object({ doneOn: z.string() });
const yangonDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yangon" }).format(at);

const attemptStatus = z.enum(["submitted", "changes_requested", "approved"]);
const latestAttemptOf = (
  row: Omit<AttemptRow, "task_id"> | undefined,
  documentId: (stepKey: string) => string | null = reviewDocumentOfStep,
) =>
  row
    ? named("attempt", () => ({
        stepKey: row.step_key,
        documentId: z.string().parse(documentId(row.step_key)),
        attempt: z.number().int().parse(row.attempt),
        submittedAt: z.date().parse(row.submitted_at).toISOString(),
        status: attemptStatus.parse(row.status),
        decidedBy: row.decided_by,
        decidedAt: iso(row.decided_at),
      }))
    : null;

type LogError = (line: string, error: unknown) => void;
// Server log only, and only the error's name and code: a raw Prisma error can carry SQL values.
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

export function buildChecklistPage(
  header: HeaderRow,
  rows: TreeRows | null,
  logError: LogError = defaultLogError,
): StudentChecklistPage {
  const hasJourney = header.journey_id !== null;
  const hasPrevious = hasJourney && header.has_previous;
  if (!hasJourney || !header.checklist_id || !rows) return { hasJourney, hasPrevious, checklist: null };

  const fill = fillPlaceholders(header);
  const papersByStep = Map.groupBy(rows.papers, (paper) => paper.task_step_id);
  const attemptByTask = new Map(rows.attempts.map((a) => [a.task_id, a]));
  const skipByKey = new Map((rows.skipEvents ?? []).map((e) => [e.task_key, e]));
  const skipOf = (taskKey: string) => {
    if (!(longTermTaskKeys as readonly string[]).includes(taskKey)) return null;
    const event = skipByKey.get(taskKey);
    if (!event) return { lastEventId: null, skipped: null };
    return named("skip", () => ({
      lastEventId: event.last_event_id,
      skipped:
        event.action === "skip"
          ? { at: z.date().parse(event.acted_at).toISOString(), byName: event.by_name }
          : null,
    }));
  };
  // 35.4: staff-added steps' records (newest first) and upload attempts.
  const recordsByKey = Map.groupBy(rows.itemRecords ?? [], (r) => r.step_key);
  const itemAttemptByStep = new Map((rows.itemAttempts ?? []).map((a) => [a.task_step_id, a]));
  const itemOf = (step: StepRow) => {
    // The previous checklist is read-only, and its records are read journey-wide (they may be newer): no item data.
    if (header.is_previous || isProtectedKey(step.step_key)) return null;
    const records = recordsByKey.get(step.step_key) ?? [];
    const appointment = records.find((r) => r.kind === "item_appointment");
    const done = records.find((r) => r.kind === "item_done");
    // A stored record that doesn't fit its kind reads as null, logged by kind only (as mobile step-extras).
    const detailsOf = <T>(row: ItemRecordRow | undefined, schema: z.ZodType<T>): T | null => {
      if (!row) return null;
      const parsed = schema.safeParse(row.details);
      if (!parsed.success) logError(`checklist.item_record_invalid kind=${row.kind}`, null);
      return parsed.success ? parsed.data : null;
    };
    // As the app (step-extras): only while completed; the latest Done date, else the Yangon day it completed.
    const doneDetails = step.status === "completed" && done?.outcome === "done" ? detailsOf(done, itemDone) : null;
    const doneOn =
      step.status !== "completed" ? null : (doneDetails?.doneOn ?? (step.completed_at ? yangonDay(step.completed_at) : null));
    return named("item", () => ({
      latestRecordId: records[0]?.id ?? null,
      appointment: detailsOf(appointment, itemAppointment),
      doneOn,
      latestAttempt: step.kind === "upload" ? latestAttemptOf(itemAttemptByStep.get(step.id), staffItemDocumentId) : null,
    }));
  };
  const stepsByParent = Map.groupBy(rows.steps, (step) => step.parent_step_id ?? `task:${step.task_id}`);
  // 36.1 (edge-cases N-a): the step takes a staff upload on its review page (never on the previous checklist).
  const taskKeyById = new Map(rows.tasks.map((t) => [t.id, t.task_key]));
  const uploadable = (step: StepRow) =>
    !header.is_previous &&
    step.completion !== undefined &&
    staffUploadStep({
      taskKey: taskKeyById.get(step.task_id) ?? "", stepKey: step.step_key, kind: step.kind,
      completion: step.completion, config: { reviewScope: step.review_scope ?? undefined },
    });
  // 36.4: staff Mark done for the student on a staff-added confirmation step the student completes by hand
  // (the student's findRow rule); never on the previous checklist.
  const confirmable = (step: StepRow) =>
    !header.is_previous &&
    !isProtectedKey(step.step_key) &&
    step.kind === "confirmation" &&
    step.actor === "student" &&
    step.completion === "manual";
  // Rows arrive in SQL order (sort_order, step_key); grouping keeps it.
  const toSteps = (key: string): ChecklistStep[] =>
    (stepsByParent.get(key) ?? []).map((step) =>
      named(`step:${step.step_key}`, () => ({
        id: step.id,
        stepKey: step.step_key,
        kind: kindSchema.parse(step.kind),
        actor: actorSchema.parse(step.actor),
        status: status.parse(step.status),
        dueAt: iso(step.due_at),
        completedAt: iso(step.completed_at),
        content: toContent(step.content, fill),
        papers: (papersByStep.get(step.id) ?? []).map((paper) => ({
          paperCode: paper.paper_code,
          requirement: requirementSchema.parse(paper.requirement),
        })),
        opensOn: stepOpensOn(step.opens_at, rows.session, rows.today),
        item: itemOf(step),
        uploadable: uploadable(step),
        confirmable: confirmable(step),
        steps: toSteps(step.id),
      })),
    );

  // 35.5: the checklist's order (a bad snapshot reads as the six and is logged without values).
  const stages = parseStages(header.stages, { warn: () => logError("checklist.stages_invalid", null) });
  const order = stages.map((s) => s.key);
  // A task stage outside the order keeps its key and sorts last (inconsistent data degrades, no throw).
  const byOrder = rows.tasks.toSorted(byStageOrder(order));

  const view: ChecklistView = header.is_previous ? "previous" : "active";
  return {
    hasJourney,
    hasPrevious,
    checklist: {
      id: header.checklist_id,
      view,
      readOnly: view === "previous",
      planVersion: z.number().int().parse(header.plan_version),
      templateRevision: z.number().int().parse(header.template_revision),
      assignedAt: z.date().parse(header.assigned_at).toISOString(),
      school: header.school?.trim() || null,
      program: header.course?.trim() || null,
      stages,
      tasks: byOrder.map((task) =>
        named(`task:${task.task_key}`, () => ({
          id: task.id,
          taskKey: task.task_key,
          stage: z.string().parse(task.stage),
          status: status.parse(task.status),
          dueAt: iso(task.due_at),
          completedAt: iso(task.completed_at),
          content: toContent(task.content, fill),
          steps: toSteps(`task:${task.id}`),
          latestAttempt: latestAttemptOf(attemptByTask.get(task.id)),
          skip: skipOf(task.task_key),
        })),
      ),
    },
  };
}

const dbStore = sqlChecklistStore(db);
const headers = { "Cache-Control": "no-store" };
const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers });
// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));
const viewParam = z.enum(checklistViews).default("active");

/** GET /api/students/[id]/checklist?view= → StudentChecklistPage; 401 without staff, 404 bad id or non-student, 400 bad view. */
export async function checklistPageResponse(
  id: string,
  search: URLSearchParams,
  { getStaff, store = dbStore, logError = defaultLogError }: { getStaff: GetStaff; store?: ChecklistStore; logError?: LogError },
): Promise<Response> {
  if (!(await getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return notFound();
  const view = viewParam.safeParse(search.get("view") ?? undefined);
  if (!view.success) return Response.json({ error: "invalid_view" }, { status: 400, headers });
  try {
    const header = await store.header(studentId.data, view.data);
    if (header === null) return notFound();
    const rows =
      header.journey_id && header.checklist_id ? await store.tree(header.checklist_id, header.journey_id) : null;
    return Response.json(buildChecklistPage(header, rows, logError), { headers });
  } catch (error) {
    const row = error instanceof ChecklistRowError ? ` row=${error.code}` : "";
    logError(`checklist.read_failed student=${studentId.data}${row}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
