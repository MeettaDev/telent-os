import "server-only";
import { z } from "zod";
import {
  actorSchema,
  completionSchema,
  kindSchema,
  requirementSchema,
  stageSchema,
  type Applies,
  type MasterTemplate,
  type StepDetail,
  type TaskDetail,
  type TemplateSummary,
  type Text,
} from "@/features/task-templates/schemas";
import { db } from "./db";

// The master task template for staff (18.1, read-only). Tables are owned by meetta-v3
// (docs/features/00-task-templates.md). Reads leave the role check to callers.

type CatalogIds = { routes: string[]; visas: string[]; programs: string[] };

/** Raw rows; ordering happens here, not in SQL. */
export type TaskTemplateReader = {
  master(): Promise<unknown[]>;
  tasks(taskKey: string | null): Promise<unknown[]>;
  /** With each step's paper count. */
  steps(taskKey: string | null): Promise<unknown[]>;
  papers(stepKey: string): Promise<unknown[]>;
  /** Routes, visas and university programs by id, in one read. */
  catalog(ids: CatalogIds): Promise<unknown[]>;
};

const dbReader: TaskTemplateReader = {
  master: () => db.$queryRaw<unknown[]>`
    SELECT m.revision, m.updated_at AS "publishedAt",
      (SELECT count(*)::int FROM tasks_template) AS tasks,
      (SELECT count(*)::int FROM task_steps_template) AS steps,
      (SELECT count(*)::int FROM task_papers_template) AS papers
    FROM task_template_master m`,
  tasks: (taskKey) => db.$queryRaw<unknown[]>`
    SELECT task_key AS key, stage::text, sort_order AS "order", actor::text, completion::text,
      required, content
    FROM tasks_template WHERE ${taskKey}::text IS NULL OR task_key = ${taskKey}::text`,
  steps: (taskKey) => db.$queryRaw<unknown[]>`
    SELECT s.step_key AS key, s.task_key AS "taskKey", s.parent_step_key AS "parentKey",
      s.kind::text, s.sort_order AS "order", s.actor::text, s.completion::text, s.required,
      s.content, s.applicability,
      (SELECT count(*)::int FROM task_papers_template p WHERE p.step_key = s.step_key) AS "paperCount"
    FROM task_steps_template s WHERE ${taskKey}::text IS NULL OR s.task_key = ${taskKey}::text`,
  papers: (stepKey) => db.$queryRaw<unknown[]>`
    SELECT paper_code AS code, requirement::text, config, applicability
    FROM task_papers_template WHERE step_key = ${stepKey}`,
  catalog: ({ routes, visas, programs }) => db.$queryRaw<unknown[]>`
    SELECT 'route' AS kind, id, NULL::text AS label, NULL::text AS university, false AS retired
      FROM routes WHERE id = ANY(${routes}::text[])
    UNION ALL
    SELECT 'visa', id, code::text, NULL, false FROM visas WHERE id = ANY(${visas}::text[])
    UNION ALL
    SELECT 'program', p.id, n.name::text, u.university_name::text, p.retired_at IS NOT NULL
      FROM university_programs p JOIN programs n ON n.id = p.program_id
      JOIN universities u ON u.id = p.university_id
      WHERE p.id = ANY(${programs}::text[])`,
};

const localized = z.object({ en: z.string(), mm: z.string().optional() });
const toText = ({ en, mm }: z.infer<typeof localized>): Text => ({
  en,
  mm: mm?.trim() || null,
});
const contentSchema = z.object({
  title: localized,
  description: localized.optional(),
  guidance: z.array(localized).optional(),
});
// A filter with no parts (unknown keys are stripped) matches everyone, as on mobile: the row applies to all.
const applicabilitySchema = z
  .array(
    z.object({
      routeId: z.string().optional(),
      visaId: z.string().optional(),
      universityProgramId: z.string().optional(),
    }),
  )
  .transform((filters) =>
    filters.some((filter) => Object.keys(filter).length === 0) ? [] : filters,
  );
type Filter = z.infer<typeof applicabilitySchema>[number];

const masterRow = z.object({
  revision: z.number().int(),
  publishedAt: z.date(),
  tasks: z.number().int(),
  steps: z.number().int(),
  papers: z.number().int(),
});
const taskRow = z.object({
  key: z.string(),
  stage: stageSchema,
  order: z.number().int(),
  actor: actorSchema,
  completion: completionSchema,
  required: z.boolean(),
  content: contentSchema,
});
const stepRow = z.object({
  key: z.string(),
  taskKey: z.string(),
  parentKey: z.string().nullable(),
  kind: kindSchema,
  order: z.number().int(),
  actor: actorSchema,
  completion: completionSchema,
  required: z.boolean(),
  content: contentSchema,
  applicability: applicabilitySchema,
  paperCount: z.number().int(),
});
const paperRow = z.object({
  code: z.string(),
  requirement: requirementSchema,
  config: z.object({
    title: localized,
    group: z.string().optional(),
    order: z.number().int(),
    slots: z.array(z.string()).optional(),
    minimumFiles: z.number().int(),
  }),
  applicability: applicabilitySchema,
});
const catalogRow = z.object({
  kind: z.enum(["route", "visa", "program"]),
  id: z.string(),
  label: z.string().nullable(),
  university: z.string().nullable(),
  retired: z.boolean(),
});
type StepRow = z.infer<typeof stepRow>;

function content(row: z.infer<typeof contentSchema>) {
  return {
    title: toText(row.title),
    description: row.description ? toText(row.description) : null,
    guidance: (row.guidance ?? []).map(toText),
  };
}

/** Resolves every filter's ids with one catalog read (none when nothing is filtered). */
async function resolver(reader: TaskTemplateReader, lists: Filter[][]) {
  const filters = lists.flat();
  const ids = (pick: (filter: Filter) => string | undefined) => [
    ...new Set(filters.map(pick).filter((id) => id !== undefined)),
  ];
  const wanted: CatalogIds = {
    routes: ids((filter) => filter.routeId),
    visas: ids((filter) => filter.visaId),
    programs: ids((filter) => filter.universityProgramId),
  };
  const rows = filters.length
    ? z.array(catalogRow).parse(await reader.catalog(wanted))
    : [];
  const find = (kind: string, id: string) =>
    rows.find((row) => row.kind === kind && row.id === id);
  return (list: Filter[]): Applies =>
    list.map(({ routeId, visaId, universityProgramId }) => {
      const route = routeId === undefined ? undefined : find("route", routeId);
      const visa = visaId === undefined ? undefined : find("visa", visaId);
      const program =
        universityProgramId === undefined
          ? undefined
          : find("program", universityProgramId);
      return {
        route:
          routeId === undefined ? null : { id: routeId, found: Boolean(route) },
        visa:
          visaId === undefined
            ? null
            : { id: visaId, code: visa?.label ?? null, found: Boolean(visa) },
        program:
          universityProgramId === undefined
            ? null
            : {
                id: universityProgramId,
                universityName: program?.university ?? null,
                programName: program?.label ?? null,
                retired: program?.retired ?? false,
                found: Boolean(program),
              },
      };
    });
}

/** A task applies where any top-level step does (mobile selectTemplates keeps a task with any matching step). */
function taskApplicability(steps: StepRow[]): Filter[] {
  const roots = steps.filter((step) => step.parentKey === null);
  if (roots.some((step) => step.applicability.length === 0)) return [];
  const seen = new Map<string, Filter>();
  for (const filter of roots.flatMap((step) => step.applicability))
    seen.set(
      JSON.stringify([
        filter.routeId,
        filter.visaId,
        filter.universityProgramId,
      ]),
      filter,
    );
  return [...seen.values()];
}

const byOrder = (
  a: { order: number; key: string },
  b: { order: number; key: string },
) => a.order - b.order || a.key.localeCompare(b.key);

/** Depth-first: each step by order, followed by its sub-steps. */
function stepTree(steps: StepRow[]) {
  const out: { step: StepRow; depth: number }[] = [];
  const visit = (parentKey: string | null, depth: number) => {
    for (const step of steps
      .filter((row) => row.parentKey === parentKey)
      .sort(byOrder)) {
      out.push({ step, depth });
      visit(step.key, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

export async function getTemplateSummary(
  reader: TaskTemplateReader = dbReader,
): Promise<TemplateSummary | null> {
  const [row] = z.array(masterRow).parse(await reader.master());
  if (!row) return null;
  return {
    revision: row.revision,
    publishedAt: row.publishedAt.toISOString(),
    counts: { tasks: row.tasks, steps: row.steps, papers: row.papers },
  };
}

export async function getMaster(
  reader: TaskTemplateReader = dbReader,
): Promise<MasterTemplate | null> {
  const [summary, taskRows, stepRows] = await Promise.all([
    getTemplateSummary(reader),
    reader.tasks(null),
    reader.steps(null),
  ]);
  if (!summary) return null;
  const tasks = z.array(taskRow).parse(taskRows);
  const steps = z.array(stepRow).parse(stepRows);
  const stepsOf = (key: string) => steps.filter((step) => step.taskKey === key);
  const filters = new Map(
    tasks.map((task) => [task.key, taskApplicability(stepsOf(task.key))]),
  );
  const applies = await resolver(reader, [...filters.values()]);
  const stages = stageSchema.options;
  return {
    ...summary,
    tasks: tasks
      .sort(
        (a, b) =>
          stages.indexOf(a.stage) - stages.indexOf(b.stage) || byOrder(a, b),
      )
      .map((task) => ({
        key: task.key,
        stage: task.stage,
        order: task.order,
        actor: task.actor,
        completion: task.completion,
        required: task.required,
        title: toText(task.content.title),
        stepCount: stepsOf(task.key).length,
        applies: applies(filters.get(task.key) ?? []),
      })),
  };
}

export async function getTask(
  taskKey: string,
  reader: TaskTemplateReader = dbReader,
): Promise<TaskDetail | null> {
  const [taskRows, stepRows] = await Promise.all([
    reader.tasks(taskKey),
    reader.steps(taskKey),
  ]);
  const [task] = z.array(taskRow).parse(taskRows);
  if (!task) return null;
  const steps = z.array(stepRow).parse(stepRows);
  const own = taskApplicability(steps);
  const applies = await resolver(reader, [
    own,
    ...steps.map((step) => step.applicability),
  ]);
  return {
    key: task.key,
    stage: task.stage,
    order: task.order,
    actor: task.actor,
    completion: task.completion,
    required: task.required,
    ...content(task.content),
    applies: applies(own),
    steps: stepTree(steps).map(({ step, depth }) => ({
      key: step.key,
      parentKey: step.parentKey,
      depth,
      order: step.order,
      kind: step.kind,
      actor: step.actor,
      completion: step.completion,
      required: step.required,
      ...content(step.content),
      paperCount: step.paperCount,
      applies: applies(step.applicability),
    })),
  };
}

export async function getStep(
  taskKey: string,
  stepKey: string,
  reader: TaskTemplateReader = dbReader,
): Promise<StepDetail | null> {
  const [taskRows, stepRows, paperRows] = await Promise.all([
    reader.tasks(taskKey),
    reader.steps(taskKey),
    reader.papers(stepKey),
  ]);
  const [task] = z.array(taskRow).parse(taskRows);
  const step = z
    .array(stepRow)
    .parse(stepRows)
    .find((row) => row.key === stepKey);
  if (!task || !step) return null;
  const papers = z
    .array(paperRow)
    .parse(paperRows)
    .sort(
      (a, b) => a.config.order - b.config.order || a.code.localeCompare(b.code),
    );
  const applies = await resolver(reader, [
    step.applicability,
    ...papers.map((paper) => paper.applicability),
  ]);
  return {
    taskKey: task.key,
    taskTitle: toText(task.content.title),
    key: step.key,
    parentKey: step.parentKey,
    kind: step.kind,
    actor: step.actor,
    completion: step.completion,
    required: step.required,
    ...content(step.content),
    applies: applies(step.applicability),
    papers: papers.map((paper) => ({
      code: paper.code,
      title: toText(paper.config.title),
      group: paper.config.group ?? null,
      order: paper.config.order,
      requirement: paper.requirement,
      slots: paper.config.slots ?? [],
      minimumFiles: paper.config.minimumFiles,
      applies: applies(paper.applicability),
    })),
  };
}
