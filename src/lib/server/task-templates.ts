import "server-only";
import { z } from "zod";
import {
  stageSchema,
  type Applies,
  type PageItem,
  type PageNode,
  type TemplatePage,
  type TemplateSummary,
} from "@/features/task-templates/schemas";
import {
  isProtected,
  isSingleItem,
  templateTreeSchema,
  type Content,
  type TreeStep,
  type TreeTask,
} from "@/features/task-templates/tree-schema";
import { db } from "./db";

// The master task template for staff: the list's summary (live tables, owned by meetta-v3,
// docs/features/00-task-templates.md) and the 18.2 page model (task_template_revisions).
// Reads leave the role check to callers.

type CatalogIds = { routes: string[]; visas: string[]; programs: string[] };

export type TaskTemplateReader = {
  master(): Promise<unknown[]>;
  /** Routes, visas and university programs by id, in one read. */
  catalog(ids: CatalogIds): Promise<unknown[]>;
};

const dbReader: TaskTemplateReader = {
  master: () => db.$queryRaw<unknown[]>`
    SELECT m.revision, m.updated_at AS "publishedAt",
      (SELECT count(*)::int FROM tasks_template) AS tasks,
      (SELECT count(*)::int FROM task_steps_template) AS steps,
      (SELECT count(*)::int FROM task_papers_template) AS papers,
      (SELECT version FROM task_template_revisions WHERE revision IS NULL) AS "draftVersion"
    FROM task_template_master m`,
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

// A filter with no parts matches everyone, as on mobile: the row applies to all.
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
  draftVersion: z.number().int().nullable(),
});
const catalogRow = z.object({
  kind: z.enum(["route", "visa", "program"]),
  id: z.string(),
  label: z.string().nullable(),
  university: z.string().nullable(),
  retired: z.boolean(),
});

/** Resolves every filter's ids with one catalog read (none when nothing is filtered). */
async function resolver(
  reader: Pick<TaskTemplateReader, "catalog">,
  lists: Filter[][],
) {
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
function taskApplicability(roots: Filter[][]): Filter[] {
  if (roots.some((filters) => filters.length === 0)) return [];
  const seen = new Map<string, Filter>();
  for (const filter of roots.flat())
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

export async function getTemplateSummary(
  reader: TaskTemplateReader = dbReader,
): Promise<TemplateSummary | null> {
  const [row] = z.array(masterRow).parse(await reader.master());
  if (!row) return null;
  return {
    revision: row.revision,
    publishedAt: row.publishedAt.toISOString(),
    counts: { tasks: row.tasks, steps: row.steps, papers: row.papers },
    draft: row.draftVersion === null ? null : { version: row.draftVersion },
  };
}

// ---- 18.2: the master page, from the shared draft or the latest published revision ----

export type PageReader = Pick<TaskTemplateReader, "catalog"> & {
  /** The draft (revision NULL) and the latest published row, each with its editor's name. */
  revisions(): Promise<unknown[]>;
};

export const dbPageReader: PageReader = {
  catalog: dbReader.catalog,
  revisions: () => db.$queryRaw<unknown[]>`
    SELECT r.revision, r.tree, r.version, r.updated_at AS "updatedAt",
      u.name AS "updatedByName", r.published_at AS "publishedAt"
    FROM task_template_revisions r JOIN users u ON u.id = r.updated_by
    WHERE r.revision IS NULL
      OR r.revision = (SELECT max(revision) FROM task_template_revisions)`,
};

const revisionRow = z.object({
  revision: z.number().int().nullable(),
  tree: z.unknown(),
  version: z.number().int(),
  updatedAt: z.date(),
  updatedByName: z.string(),
  publishedAt: z.date().nullable(),
});

const nodeText = ({ title, description, guidance }: Content) => ({
  title,
  description: description ?? null,
  guidance: guidance ?? [],
});

const bySortOrder = (
  a: { sortOrder: number; key: string },
  b: { sortOrder: number; key: string },
) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key);

/** Stage → Item → Sub-item. Documents items are tasks; elsewhere items are the stage's top-level steps. */
export async function getTemplatePage(
  reader: PageReader = dbPageReader,
): Promise<TemplatePage | null> {
  const rows = z.array(revisionRow).parse(await reader.revisions());
  const live = rows.find((row) => row.revision !== null);
  if (!live?.revision || !live.publishedAt) return null;
  const draft = rows.find((row) => row.revision === null) ?? null;
  // A stored tree that breaks the schema is a server error (500), never shown half-parsed.
  const tree = templateTreeSchema.parse((draft ?? live).tree);
  const filtersOf = (step: TreeStep) =>
    applicabilitySchema.parse(step.applicability);
  const stepsOf = (task: TreeTask, parentKey: string | null) =>
    task.steps.filter((step) => step.parentKey === parentKey).sort(bySortOrder);
  const applies = await resolver(
    reader,
    tree.tasks.flatMap((task) =>
      task.steps.flatMap((step) => [
        filtersOf(step),
        ...step.papers.map((paper) =>
          applicabilitySchema.parse(paper.applicability),
        ),
      ]),
    ),
  );

  const stepNode = (
    task: TreeTask,
    step: TreeStep,
    id = step.key,
  ): PageNode => ({
    id,
    taskKey: task.key,
    stepKey: step.key,
    kind: step.kind,
    actor: step.actor,
    completion: step.completion,
    required: step.required,
    text: nodeText(step.content),
    applies: applies(filtersOf(step)),
    papers: [...step.papers]
      .sort(
        (a, b) =>
          a.config.order - b.config.order || a.code.localeCompare(b.code),
      )
      .map((paper) => ({
        code: paper.code,
        title: paper.config.title,
        group: paper.config.group ?? null,
        order: paper.config.order,
        requirement: paper.requirement,
        slots: paper.config.slots ?? [],
        minimumFiles: paper.config.minimumFiles,
        requiresFreshIssueDate: paper.config.requiresFreshIssueDate ?? false,
        reuseEarlierEvidence: paper.config.reuseEarlierEvidence ?? false,
        applies: applies(applicabilitySchema.parse(paper.applicability)),
        protected: isProtected(step.key, paper.code),
      })),
    protected: isProtected(step.key),
  });
  const withChildren = (task: TreeTask, step: TreeStep): PageItem => ({
    ...stepNode(task, step),
    subItems: stepsOf(task, step.key).map((child) => stepNode(task, child)),
  });
  const documentsItem = (task: TreeTask): PageItem => {
    const top = stepsOf(task, null);
    if (isSingleItem(task))
      return {
        ...stepNode(task, task.steps[0], task.key),
        text: nodeText(task.content),
        protected: isProtected(task.key) || isProtected(task.steps[0].key),
        subItems: [],
      };
    return {
      id: task.key,
      taskKey: task.key,
      stepKey: null,
      kind: null,
      actor: task.actor,
      completion: task.completion,
      required: task.required,
      text: nodeText(task.content),
      applies: applies(taskApplicability(top.map(filtersOf))),
      papers: [],
      protected: isProtected(task.key),
      subItems: top.map((step) => stepNode(task, step)),
    };
  };

  return {
    liveRevision: live.revision,
    publishedAt: live.publishedAt.toISOString(),
    draft: draft && {
      version: draft.version,
      updatedAt: draft.updatedAt.toISOString(),
      updatedByName: draft.updatedByName,
    },
    stages: stageSchema.options.map((stage) => {
      const tasks = tree.tasks
        .filter((task) => task.stage === stage)
        .sort(bySortOrder);
      return {
        stage,
        items:
          stage === "documents"
            ? tasks.map(documentsItem)
            : tasks.flatMap((task) =>
                stepsOf(task, null).map((step) => withChildren(task, step)),
              ),
      };
    }),
  };
}
