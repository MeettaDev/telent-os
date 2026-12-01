import { z } from "zod";

// Task template response shapes (18.1, read-only): the server layer returns these, client hooks parse them.
// Content is shown in the admin language (`my` → `mm`), falling back to `en` when `mm` is null.

/** journey_stage in enum order: the master's task order is stage, then `order`. */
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

/** Localized text; `mm` is null when the Myanmar text is missing or empty. */
export const textSchema = z.object({
  en: z.string(),
  mm: z.string().nullable(),
});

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
});

const content = {
  title: textSchema,
  description: textSchema.nullable(),
  guidance: z.array(textSchema),
};

/** GET /api/task-templates/master: tasks in stage order, then `order`. */
export const masterTemplateSchema = templateSummarySchema.extend({
  tasks: z.array(
    z.object({
      key: z.string(),
      stage: stageSchema,
      order: z.number().int(),
      actor: actorSchema,
      completion: completionSchema,
      required: z.boolean(),
      title: textSchema,
      stepCount: z.number().int(),
      /** The task's top-level steps' filters; [] when any top-level step applies to all. */
      applies: appliesSchema,
    }),
  ),
});

/** GET /api/task-templates/master/tasks/[taskKey]: steps depth-first, siblings by `order`. */
export const taskDetailSchema = z.object({
  key: z.string(),
  stage: stageSchema,
  order: z.number().int(),
  actor: actorSchema,
  completion: completionSchema,
  required: z.boolean(),
  ...content,
  applies: appliesSchema,
  steps: z.array(
    z.object({
      key: z.string(),
      parentKey: z.string().nullable(),
      /** 0 = top-level step, 1 = its sub-step, … */
      depth: z.number().int(),
      order: z.number().int(),
      kind: kindSchema,
      actor: actorSchema,
      completion: completionSchema,
      required: z.boolean(),
      ...content,
      paperCount: z.number().int(),
      applies: appliesSchema,
    }),
  ),
});

/** GET /api/task-templates/master/tasks/[taskKey]/steps/[stepKey]: papers by `config.order`. */
export const stepDetailSchema = z.object({
  taskKey: z.string(),
  taskTitle: textSchema,
  key: z.string(),
  parentKey: z.string().nullable(),
  kind: kindSchema,
  actor: actorSchema,
  completion: completionSchema,
  required: z.boolean(),
  ...content,
  applies: appliesSchema,
  papers: z.array(
    z.object({
      code: z.string(),
      title: textSchema,
      /** A group key such as "group-family"; null when ungrouped. */
      group: z.string().nullable(),
      order: z.number().int(),
      requirement: requirementSchema,
      /** e.g. ["front", "back"]; [] = one unnamed file slot. */
      slots: z.array(z.string()),
      minimumFiles: z.number().int(),
      applies: appliesSchema,
    }),
  ),
});

export type Text = z.infer<typeof textSchema>;
export type AppliesFilter = z.infer<typeof appliesFilterSchema>;
export type Applies = z.infer<typeof appliesSchema>;
export type TemplateSummary = z.infer<typeof templateSummarySchema>;
export type MasterTemplate = z.infer<typeof masterTemplateSchema>;
export type TaskDetail = z.infer<typeof taskDetailSchema>;
export type StepDetail = z.infer<typeof stepDetailSchema>;
