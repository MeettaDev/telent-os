import "server-only";
import { z } from "zod";
import {
  canAllMatch,
  itemApplicability,
  normalizeApplies,
  selectForPlan,
} from "@/features/task-templates/select";
import {
  planPreviewQuerySchema,
  type PlanPreview,
  type PageItem,
  type PageNode,
  type TemplatePage,
  type TemplateSummary,
} from "@/features/task-templates/schemas";
import {
  isProtected,
  isSingleItem,
  stagesOf,
  taskPerItem,
  templateTreeSchema,
  type Content,
  type TemplateTree,
  type TreeStep,
  type TreeTask,
} from "@/features/task-templates/tree-schema";
import { db } from "./db";
import {
  dbCatalog,
  readCatalog,
  referenceWarnings,
  resolve,
  type CatalogReader,
} from "./task-template-applies";

// The master task template for staff: the list's summary (live tables, owned by meetta-v3,
// docs/features/00-task-templates.md) and the 18.2 page model (task_template_revisions).
// Reads leave the role check to callers.

export type TaskTemplateReader = CatalogReader & {
  master(): Promise<unknown[]>;
};

const dbReader: TaskTemplateReader = {
  master: () => db.$queryRaw<unknown[]>`
    SELECT m.revision, m.updated_at AS "publishedAt",
      (SELECT count(*)::int FROM tasks_template) AS tasks,
      (SELECT count(*)::int FROM task_steps_template) AS steps,
      (SELECT count(*)::int FROM task_papers_template) AS papers,
      (SELECT version FROM task_template_revisions WHERE revision IS NULL) AS "draftVersion"
    FROM task_template_master m`,
  catalog: dbCatalog.catalog,
};

// Lenient on read (a stored tree already passed the strict schema); a list with a {} is everyone.
const applicabilitySchema = z
  .array(
    z.object({
      routeId: z.string().optional(),
      visaId: z.string().optional(),
      universityId: z.string().optional(),
      universityProgramId: z.string().optional(),
    }),
  )
  .transform(normalizeApplies);

const masterRow = z.object({
  revision: z.number().int(),
  publishedAt: z.date(),
  tasks: z.number().int(),
  steps: z.number().int(),
  papers: z.number().int(),
  draftVersion: z.number().int().nullable(),
});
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

export type PageReader = CatalogReader & {
  /** The draft (revision NULL) and the latest published row, each with its editor's name. */
  revisions(): Promise<unknown[]>;
};

export const dbPageReader: PageReader = {
  catalog: dbCatalog.catalog,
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

/** The draft (else the latest published) row and tree; null when nothing is published. */
async function loadTree(reader: PageReader) {
  const rows = z.array(revisionRow).parse(await reader.revisions());
  const live = rows.find((row) => row.revision !== null);
  if (!live?.revision || !live.publishedAt) return null;
  const draft = rows.find((row) => row.revision === null) ?? null;
  // A stored tree that breaks the schema is a server error (500), never shown half-parsed.
  const tree = templateTreeSchema.parse((draft ?? live).tree);
  return {
    live: { ...live, revision: live.revision, publishedAt: live.publishedAt },
    draft,
    tree,
  };
}

/** Stage → Item → Sub-item, in the tree's stage order. Documents and staff stage items are tasks; elsewhere items are the stage's top-level steps. */
export async function buildStages(
  reader: Pick<PageReader, "catalog">,
  tree: TemplateTree,
): Promise<TemplatePage["stages"]> {
  const filtersOf = (node: { applicability: unknown }) =>
    applicabilitySchema.parse(node.applicability);
  const stepsOf = (task: TreeTask, parentKey: string | null) =>
    task.steps.filter((step) => step.parentKey === parentKey).sort(bySortOrder);
  const find = await readCatalog(
    reader,
    tree.tasks.flatMap((task) =>
      task.steps.flatMap((step) => [
        ...filtersOf(step),
        ...step.papers.flatMap(filtersOf),
      ]),
    ),
  );
  const universityOf = (programId: string) =>
    find("program", programId)?.universityId ?? undefined;
  /** What a step's papers live within: its item's conditions and its own. */
  const stepLists = (task: TreeTask, step: TreeStep) => {
    const parent = task.steps.find((s) => s.key === step.parentKey);
    return [...(parent ? [filtersOf(parent)] : []), filtersOf(step)];
  };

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
    applies: resolve(find, filtersOf(step)),
    warnings: referenceWarnings(find, filtersOf(step)),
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
        guide: paper.config.guide ?? null,
        preparationChecks: paper.config.preparationChecks ?? [],
        applies: resolve(find, filtersOf(paper)),
        warnings: [
          ...(canAllMatch(
            [...stepLists(task, step), filtersOf(paper)],
            universityOf,
          )
            ? []
            : [{ code: "PAPER_NEVER_SHOWS" as const }]),
          ...referenceWarnings(find, filtersOf(paper)),
        ],
        protected: isProtected(step.key, paper.code),
      })),
    protected: isProtected(step.key),
    guide: step.config.guide ?? null,
    preparationChecks:
      step.config.reviewScope === "paper"
        ? (step.config.preparationChecks ?? []).map(({ id, label }) => ({
            id,
            label: typeof label === "string" ? { en: label, mm: "" } : label,
          }))
        : null,
  });
  // Sub-items follow their item: no warnings of their own.
  const subItem = (task: TreeTask, step: TreeStep): PageNode => ({
    ...stepNode(task, step),
    warnings: [],
  });
  const withChildren = (task: TreeTask, step: TreeStep): PageItem => ({
    ...stepNode(task, step),
    subItems: stepsOf(task, step.key).map((child) => subItem(task, child)),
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
    const filters = itemApplicability(top);
    return {
      id: task.key,
      taskKey: task.key,
      stepKey: null,
      kind: null,
      actor: task.actor,
      completion: task.completion,
      required: task.required,
      text: nodeText(task.content),
      applies: resolve(find, filters),
      warnings: referenceWarnings(find, filters),
      papers: [],
      protected: isProtected(task.key),
      guide: null,
      preparationChecks: null,
      subItems: top.map((step) => subItem(task, step)),
    };
  };

  return stagesOf(tree).map(({ key: stage, custom }) => {
    const tasks = tree.tasks
      .filter((task) => task.stage === stage)
      .sort(bySortOrder);
    return {
      stage,
      custom,
      items: taskPerItem(stage)
        ? tasks.map(documentsItem)
        : tasks.flatMap((task) =>
            stepsOf(task, null).map((step) => withChildren(task, step)),
          ),
    };
  });
}

export async function getTemplatePage(
  reader: PageReader = dbPageReader,
): Promise<TemplatePage | null> {
  const loaded = await loadTree(reader);
  if (!loaded) return null;
  const { live, draft, tree } = loaded;
  return {
    liveRevision: live.revision,
    publishedAt: live.publishedAt.toISOString(),
    draft: draft && {
      version: draft.version,
      updatedAt: draft.updatedAt.toISOString(),
      updatedByName: draft.updatedByName,
    },
    stages: await buildStages(reader, tree),
  };
}

// ---- 18.4: the sample-plan preview and the Applies-to picker's options ----

/**
 * What a student with this plan gets, from the draft (else the live revision), through the same
 * selectForPlan area 05 copies with. The program is optional; its university comes with it.
 * PLAN_MISMATCH: the program is offered on another route or visa than the chosen ones.
 * null (404) for a malformed query or an unknown id.
 */
export async function getPlanPreview(
  query: unknown,
  reader: PageReader = dbPageReader,
): Promise<PlanPreview | null> {
  const parsed = planPreviewQuerySchema.safeParse(query);
  if (!parsed.success) return null;
  const { routeId, visaId, universityProgramId } = parsed.data;
  const [find, loaded] = await Promise.all([
    readCatalog(reader, [parsed.data]),
    loadTree(reader),
  ]);
  const program = find("program", universityProgramId);
  if (
    !loaded ||
    !find("route", routeId) ||
    !find("visa", visaId) ||
    (universityProgramId !== undefined && !program?.universityId)
  )
    return null;
  const plan = {
    routeId,
    visaId,
    universityId: program?.universityId ?? undefined,
    universityProgramId,
  };
  const warnings: PlanPreview["warnings"] = [];
  if (program?.routeId && program.routeId !== routeId)
    warnings.push({
      code: "PLAN_MISMATCH",
      ref: "route",
      expected: program.routeId,
    });
  if (program?.visaId && program.visaId !== visaId)
    warnings.push({
      code: "PLAN_MISMATCH",
      ref: "visa",
      expected: program.visaId,
    });
  return {
    source: loaded.draft ? "draft" : "live",
    plan: {
      routeId,
      visaId,
      universityId: plan.universityId ?? null,
      universityProgramId: universityProgramId ?? null,
    },
    warnings,
    stages: await buildStages(reader, {
      ...selectForPlan(loaded.tree, plan),
      stages: loaded.tree.stages,
    }),
  };
}
