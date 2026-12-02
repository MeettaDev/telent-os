import "server-only";
import { z } from "zod";
import {
  checklistViews,
  workflowStatuses,
  type ChecklistContent,
  type ChecklistStep,
  type ChecklistView,
  type StudentChecklistPage,
} from "@/features/students/types/checklist";
import { journeyStages } from "@/features/students/types/list";
import { kindSchema, requirementSchema, type Text } from "@/features/task-templates/schemas";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";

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
  status: string;
  due_at: Date | null;
  completed_at: Date | null;
  content: unknown;
};

type PaperRow = {
  task_step_id: string;
  paper_code: string;
  requirement: string;
};

export type TreeRows = { tasks: TaskRow[]; steps: StepRow[]; papers: PaperRow[] };

export type ChecklistStore = {
  /** The student (role = 'student') with the newest active journey and the chosen checklist; null otherwise. */
  header(studentId: number, view: ChecklistView): Promise<HeaderRow | null>;
  tree(checklistId: string, journeyId: string): Promise<TreeRows>;
};

const sql = Prisma.sql;
const member = (checklistId: string, journeyId: string) =>
  sql`ct.checklist_id = ${checklistId}::uuid AND ct.journey_id = ${journeyId}`;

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
        c.plan_snapshot->>'topik' AS level
      FROM users u
        LEFT JOIN LATERAL (SELECT id, active_checklist_id, previous_checklist_id FROM student_journeys
          WHERE student_id = u.id AND status = 'active' ORDER BY created_at DESC LIMIT 1) j ON true
        LEFT JOIN student_checklists pc ON pc.id = j.previous_checklist_id AND pc.journey_id = j.id
        LEFT JOIN student_checklists c ON c.journey_id = j.id AND c.id =
          CASE WHEN ${view}::text = 'previous' AND pc.id IS NOT NULL THEN pc.id
            ELSE j.active_checklist_id END
      WHERE u.id = ${studentId} AND u.role = 'student'`;
    return row ?? null;
  },
  async tree(checklistId, journeyId) {
    const [tasks, steps, papers] = await Promise.all([
      client.$queryRaw<TaskRow[]>`
        SELECT t.id::text AS id, t.task_key, t.stage::text AS stage, t.status::text AS status,
          t.due_at, t.completed_at, t.content->'title' AS content
        FROM student_checklist_tasks ct
        JOIN tasks t ON t.id = ct.task_id AND t.journey_id = ct.journey_id
        WHERE ${member(checklistId, journeyId)}
        ORDER BY t.stage, t.sort_order, t.task_key`,
      client.$queryRaw<StepRow[]>`
        SELECT s.id::text AS id, s.task_id::text AS task_id, s.step_key,
          s.parent_step_id::text AS parent_step_id, s.kind::text AS kind, s.status::text AS status,
          s.due_at, s.completed_at, s.content->'title' AS content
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
    ]);
    return { tasks, steps, papers };
  },
});

// Template text: Myanmar is optional, so a missing mm reads as ''.
const storedText = z.object({ en: z.string(), mm: z.string().nullish().transform((v) => v ?? "") });
const stage = z.enum(journeyStages);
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

/** Literal replace of {{school}} {{course}} {{level}}; an empty plan value uses each language's fallback. */
function filler(header: HeaderRow): Fill {
  const value = (token: Token, lang: "en" | "mm") => header[token]?.trim() || fallbacks[token][lang];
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

export function buildChecklistPage(header: HeaderRow, rows: TreeRows | null): StudentChecklistPage {
  const hasJourney = header.journey_id !== null;
  const hasPrevious = hasJourney && header.has_previous;
  if (!hasJourney || !header.checklist_id || !rows) return { hasJourney, hasPrevious, checklist: null };

  const fill = filler(header);
  const papersByStep = Map.groupBy(rows.papers, (paper) => paper.task_step_id);
  const stepsByParent = Map.groupBy(rows.steps, (step) => step.parent_step_id ?? `task:${step.task_id}`);
  // Rows arrive in SQL order (sort_order, step_key); grouping keeps it.
  const toSteps = (key: string): ChecklistStep[] =>
    (stepsByParent.get(key) ?? []).map((step) =>
      named(`step:${step.step_key}`, () => ({
        id: step.id,
        stepKey: step.step_key,
        kind: kindSchema.parse(step.kind),
        status: status.parse(step.status),
        dueAt: iso(step.due_at),
        completedAt: iso(step.completed_at),
        content: toContent(step.content, fill),
        papers: (papersByStep.get(step.id) ?? []).map((paper) => ({
          paperCode: paper.paper_code,
          requirement: requirementSchema.parse(paper.requirement),
        })),
        steps: toSteps(step.id),
      })),
    );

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
      tasks: rows.tasks.map((task) =>
        named(`task:${task.task_key}`, () => ({
          id: task.id,
          taskKey: task.task_key,
          stage: stage.parse(task.stage),
          status: status.parse(task.status),
          dueAt: iso(task.due_at),
          completedAt: iso(task.completed_at),
          content: toContent(task.content, fill),
          steps: toSteps(`task:${task.id}`),
        })),
      ),
    },
  };
}

type LogError = (line: string, error: unknown) => void;
// Server log only, and only the error's name and code: a raw Prisma error can carry SQL values.
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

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
    return Response.json(buildChecklistPage(header, rows), { headers });
  } catch (error) {
    const row = error instanceof ChecklistRowError ? ` row=${error.code}` : "";
    logError(`checklist.read_failed student=${studentId.data}${row}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
