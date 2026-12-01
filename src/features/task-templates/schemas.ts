import { z } from "zod";

// Task template response shapes: the server layer returns these, client hooks parse them.
// Content is shown in the admin language (`my` → `mm`), falling back to `en` when `mm` is empty.

/** journey_stage in enum order: the page's stage order. */
export const stageSchema = z.enum([
  "consultation",
  "documents",
  "application",
  "visa",
  "arrival",
  "study",
]);
export const kindSchema = z.enum([
  "task",
  "information",
  "checklist",
  "choice",
  "confirmation",
  "upload",
  "appointment",
  "goal_check_in",
  "external_milestone",
]);
export const actorSchema = z.enum([
  "student",
  "meetta",
  "university",
  "embassy",
  "system",
]);
export const completionSchema = z.enum([
  "none",
  "manual",
  "submission",
  "review",
  "children",
  "recorded_outcome",
]);
export const requirementSchema = z.enum([
  "required",
  "optional",
  "not_required",
  "pending_decision",
]);

/** Localized text exactly as stored: `mm` may be "" in a draft (show `en` then). */
export const textSchema = z.object({ en: z.string(), mm: z.string() });

/**
 * One applicability filter with its ids resolved from the live catalog. A student matches a
 * filter when every non-null part matches their plan. `found: false` = the id no longer exists;
 * a retired program is found but `retired: true` (both show "Not found").
 */
export const appliesFilterSchema = z.object({
  /** Labelled by id in the admin dictionaries. */
  route: z.object({ id: z.string(), found: z.boolean() }).nullable(),
  visa: z
    .object({ id: z.string(), code: z.string().nullable(), found: z.boolean() })
    .nullable(),
  program: z
    .object({
      id: z.string(),
      universityName: z.string().nullable(),
      programName: z.string().nullable(),
      retired: z.boolean(),
      found: z.boolean(),
    })
    .nullable(),
});
/** [] = all students. */
export const appliesSchema = z.array(appliesFilterSchema);

const counts = z.object({
  tasks: z.number().int(),
  steps: z.number().int(),
  papers: z.number().int(),
});

/** GET /api/task-templates: the list's one row. */
export const templateSummarySchema = z.object({
  revision: z.number().int(),
  publishedAt: z.iso.datetime(),
  counts,
  /** The shared draft, if one exists (the list's "Draft" badge). */
  draft: z.object({ version: z.number().int() }).nullable(),
});

export type Text = z.infer<typeof textSchema>;
export type AppliesFilter = z.infer<typeof appliesFilterSchema>;
export type Applies = z.infer<typeof appliesSchema>;
export type TemplateSummary = z.infer<typeof templateSummarySchema>;

// ---- 18.2: the master page (Stage → Item → Sub-item → dialog), from the draft or the live revision ----

const nodeText = z.object({
  title: textSchema,
  description: textSchema.nullable(),
  guidance: z.array(textSchema),
});

export const pagePaperSchema = z.object({
  code: z.string(),
  title: textSchema,
  group: z.string().nullable(),
  order: z.number().int(),
  requirement: requirementSchema,
  slots: z.array(z.string()),
  minimumFiles: z.number().int(),
  requiresFreshIssueDate: z.boolean(),
  reuseEarlierEvidence: z.boolean(),
  applies: appliesSchema,
  /** In PROTECTED_KEYS: can't be deleted (show a lock). */
  protected: z.boolean(),
});

/** An item or sub-item. `taskKey` + `stepKey` are the save target (saveText). */
export const pageNodeSchema = z.object({
  /** Selection id for `?item=`: a Documents item's task key, otherwise the step key. */
  id: z.string(),
  taskKey: z.string(),
  /** null = a Documents item with several steps (a task: no kind, no papers of its own). */
  stepKey: z.string().nullable(),
  kind: kindSchema.nullable(),
  actor: actorSchema,
  completion: completionSchema,
  required: z.boolean(),
  text: nodeText,
  applies: appliesSchema,
  /** By `order`; [] unless an upload step. */
  papers: z.array(pagePaperSchema),
  /** In PROTECTED_KEYS: can't be deleted; key, kind and completion fixed (show a lock). */
  protected: z.boolean(),
});

export const pageItemSchema = pageNodeSchema.extend({
  /** By order. [] = the item has no sub-items: a row click opens its dialog. */
  subItems: z.array(pageNodeSchema),
});

/** GET /api/task-templates/master/page. */
export const templatePageSchema = z.object({
  liveRevision: z.number().int(),
  publishedAt: z.iso.datetime(),
  /** The shared draft the page shows; null = the page shows the live revision. */
  draft: z
    .object({
      version: z.number().int(),
      updatedAt: z.iso.datetime(),
      updatedByName: z.string(),
    })
    .nullable(),
  /** All six stages in journey order, each with its items by order (possibly []). */
  stages: z.array(
    z.object({ stage: stageSchema, items: z.array(pageItemSchema) }),
  ),
});

export type PageNode = z.infer<typeof pageNodeSchema>;
export type PageItem = z.infer<typeof pageItemSchema>;
export type TemplatePage = z.infer<typeof templatePageSchema>;
