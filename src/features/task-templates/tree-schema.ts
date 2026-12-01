import { z } from "zod";
import {
  actorSchema,
  completionSchema,
  kindSchema,
  requirementSchema,
  stageSchema,
} from "./schemas";

// The master as stored in task_template_revisions.tree (draft and published revisions).
// Strict at every level: unknown keys are rejected, text is capped, URLs are https only.
// Client-safe: the edit dialogs validate text with the same pieces the server saves with.

export const TEXT_LIMITS = {
  title: 200,
  description: 2000,
  guidanceLine: 500,
  guidanceLines: 20,
} as const;

/** English must have text; Myanmar may be empty in a draft (the admin falls back to English). */
const localized = (max: number) =>
  z.strictObject({
    en: z
      .string()
      .max(max)
      .refine((value) => value.trim() !== "", "required"),
    mm: z.string().max(max),
  });

export const titleSchema = localized(TEXT_LIMITS.title);
export const descriptionSchema = localized(TEXT_LIMITS.description);
export const guidanceSchema = z
  .array(localized(TEXT_LIMITS.guidanceLine))
  .max(TEXT_LIMITS.guidanceLines);

export const contentSchema = z.strictObject({
  title: titleSchema,
  description: descriptionSchema.optional(),
  guidance: guidanceSchema.optional(),
});

/** What a pencil dialog sends: description null = none, guidance [] = none. */
export const textInputSchema = z.strictObject({
  title: titleSchema,
  description: descriptionSchema.nullable(),
  guidance: guidanceSchema,
});

const keySchema = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(?:[-:][a-z0-9]+)*$/);
/** A short machine value inside config (owner, attachment, mode, check id…). */
const slug = z
  .string()
  .max(100)
  .regex(/^[a-zA-Z0-9]+(?:[-_][a-zA-Z0-9]+)*$/);
const short = z.string().max(TEXT_LIMITS.title);
const httpsUrl = z.url({ protocol: /^https$/ }).max(500);
const order = z.number().int().min(0).max(10_000);
const files = z.number().int().min(0).max(50);

const prerequisiteSchema = z.strictObject({
  key: keySchema,
  state: z.literal("completed"),
  outcome: slug.optional(),
});

const applicabilitySchema = z
  .array(
    z.strictObject({
      routeId: short.optional(),
      visaId: short.optional(),
      universityProgramId: short.optional(),
    }),
  )
  .max(100);

const taskConfigSchema = z.strictObject({
  runsBeforeChecklistAssignment: z.boolean().optional(),
  duration: z.literal("long_term").optional(),
});

/** Every config field the mobile step types read (meetta-v3 server/task-templates/). */
const stepConfigSchema = z.strictObject({
  owner: slug.optional(),
  action: z.union([slug, titleSchema]).optional(),
  actions: z.array(slug).max(20).optional(),
  attachment: slug.optional(),
  minimumFiles: files.optional(),
  maxFileBytes: z
    .number()
    .int()
    .positive()
    .max(50 * 1024 * 1024)
    .optional(),
  formats: z
    .array(z.enum(["image", "pdf"]))
    .max(2)
    .optional(),
  reviewer: z.literal("meetta").optional(),
  reviewScope: z.enum(["attempt", "paper"]).optional(),
  guidanceHeading: titleSchema.optional(),
  modes: z
    .array(z.enum(["online", "office"]))
    .max(2)
    .optional(),
  completedBy: z.literal("meetta").optional(),
  completionOutcome: slug.optional(),
  checklistRequired: z.boolean().optional(),
  requiredChecklist: z.boolean().optional(),
  acceptedHospitals: z.array(slug).max(50).optional(),
  feePaidAt: slug.optional(),
  portalUrl: httpsUrl.optional(),
  phase: slug.optional(),
  preparationChecks: z
    .array(z.strictObject({ id: slug, label: short }))
    .max(50)
    .optional(),
  opensAt: slug.optional(),
  opensAtStep: keySchema.optional(),
  approvalCompletesStep: keySchema.optional(),
  expectedPapers: z
    .array(
      z.strictObject({
        id: slug,
        title: titleSchema,
        required: z.boolean(),
        requiredWhenAccountOwner: z.array(slug).max(10).optional(),
      }),
    )
    .max(50)
    .optional(),
});

export const paperSchema = z.strictObject({
  code: keySchema,
  requirement: requirementSchema,
  config: z.strictObject({
    title: titleSchema,
    order,
    minimumFiles: files,
    group: slug.optional(),
    slots: z.array(slug).max(10).optional(),
    requiresFreshIssueDate: z.boolean().optional(),
    reuseEarlierEvidence: z.boolean().optional(),
  }),
  applicability: applicabilitySchema,
});

export const stepSchema = z.strictObject({
  key: keySchema,
  /** A top-level step of the same task, or null. */
  parentKey: keySchema.nullable(),
  kind: kindSchema,
  sortOrder: order,
  actor: actorSchema,
  completion: completionSchema,
  required: z.boolean(),
  content: contentSchema,
  config: stepConfigSchema,
  prerequisites: z.array(prerequisiteSchema).max(50),
  applicability: applicabilitySchema,
  papers: z.array(paperSchema).max(100),
});

export const taskSchema = z.strictObject({
  key: keySchema,
  stage: stageSchema,
  sortOrder: order,
  actor: actorSchema,
  completion: completionSchema,
  required: z.boolean(),
  content: contentSchema,
  config: taskConfigSchema,
  prerequisites: z.array(prerequisiteSchema).max(50),
  /** Flat, linked by parentKey. */
  steps: z.array(stepSchema).max(200),
});

/** Keys are unique (step keys across the master, paper codes per step); sub-steps sit one level under a top-level step of their own task. */
export const templateTreeSchema = z
  .strictObject({
    /** The revision this tree was published as, or (in a draft) copied from. */
    revision: z.number().int().min(1),
    tasks: z.array(taskSchema).max(100),
  })
  .superRefine((tree, ctx) => {
    const issue = (message: string, path: (string | number)[]) =>
      ctx.addIssue({ code: "custom", message, path });
    const taskKeys = new Set<string>();
    const stepKeys = new Set<string>();
    tree.tasks.forEach((task, t) => {
      if (taskKeys.has(task.key))
        issue("duplicate task key", ["tasks", t, "key"]);
      taskKeys.add(task.key);
      const topLevel = new Set(
        task.steps.filter((s) => s.parentKey === null).map((s) => s.key),
      );
      task.steps.forEach((step, s) => {
        const path = ["tasks", t, "steps", s];
        if (stepKeys.has(step.key))
          issue("duplicate step key", [...path, "key"]);
        stepKeys.add(step.key);
        if (step.parentKey !== null && !topLevel.has(step.parentKey))
          issue("unknown parent step", [...path, "parentKey"]);
        const codes = new Set<string>();
        step.papers.forEach((paper, p) => {
          if (codes.has(paper.code))
            issue("duplicate paper code", [...path, "papers", p, "code"]);
          codes.add(paper.code);
        });
      });
    });
  });

export type TemplateTree = z.infer<typeof templateTreeSchema>;
export type TreeTask = z.infer<typeof taskSchema>;
export type TreeStep = z.infer<typeof stepSchema>;
export type TreePaper = z.infer<typeof paperSchema>;
export type Localized = z.infer<typeof titleSchema>;
export type Content = z.infer<typeof contentSchema>;
export type TextInput = z.infer<typeof textInputSchema>;

// ---- 18.2 draft actions: inputs and results (codes only) ----

const version = z.number().int().min(1);

export const discardDraftInputSchema = z.strictObject({ version });

export const saveTextInputSchema = z.strictObject({
  version,
  /** A page node's `taskKey` + `stepKey` (omit stepKey for a Documents task with several steps). */
  target: z.strictObject({ taskKey: keySchema, stepKey: keySchema.optional() }),
  text: textInputSchema,
});

/** NO_DRAFT: there is no draft (discarded or never started); NOT_FOUND: the target or a published revision is missing. */
export type DraftError = "STALE_VERSION" | "INVALID" | "NOT_FOUND" | "NO_DRAFT";
/** startDraft: created false = joined the draft that already existed. */
export type StartDraftResult =
  | { ok: true; version: number; created: boolean }
  | { ok: false; error: DraftError };
/** saveText: the draft's version after the save. */
export type DraftResult =
  { ok: true; version: number } | { ok: false; error: DraftError };
export type DiscardDraftResult =
  { ok: true } | { ok: false; error: DraftError };
export type DiscardDraftInput = z.infer<typeof discardDraftInputSchema>;
export type SaveTextInput = z.infer<typeof saveTextInputSchema>;

/** A Documents task with one step is one item: its dialog edits the task's and the step's text together. */
export const isSingleItem = (task: Pick<TreeTask, "stage" | "steps">) =>
  task.stage === "documents" && task.steps.length === 1;

// ---- {{placeholders}} the app fills in (e.g. {{level}}, {{school}}) ----

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/** The sorted placeholder names in some text; null when it has a brace form other than {{name}}. */
function placeholders(...values: string[]): string | null {
  const text = values.join("\n");
  if (/\{\{|\}\}/.test(text.replace(PLACEHOLDER, ""))) return null;
  return [...new Set(Array.from(text.matchAll(PLACEHOLDER), (m) => m[1]))]
    .sort()
    .join(" ");
}

/** Myanmar as shown: an empty one falls back to English. */
const shownMm = (t: Localized) => (t.mm.trim() === "" ? t.en : t.mm);

/** English keeps the stored English set; a non-empty Myanmar keeps the set the stored text showed in Myanmar. */
function fieldKeeps(stored: Localized[], next: Localized[]) {
  const nextEn = placeholders(...next.map((t) => t.en));
  if (nextEn === null || nextEn !== placeholders(...stored.map((t) => t.en)))
    return false;
  if (next.every((t) => t.mm.trim() === "")) return true;
  const nextMm = placeholders(...next.map(shownMm));
  return nextMm !== null && nextMm === placeholders(...stored.map(shownMm));
}

/**
 * Whether new text keeps the stored placeholders, field by field (title, description, guidance
 * lines together, so lines can be reordered). An empty Myanmar falls back to English and always
 * passes; only the exact {{name}} form counts. The dialogs can use it to warn before saving.
 */
export function placeholdersKept(stored: Content, text: TextInput) {
  const none: Localized[] = [];
  return (
    fieldKeeps([stored.title], [text.title]) &&
    fieldKeeps(
      stored.description ? [stored.description] : none,
      text.description ? [text.description] : none,
    ) &&
    fieldKeeps(stored.guidance ?? none, text.guidance)
  );
}
