import { z } from "zod";
import { STAGE_ICONS } from "@/shared/checklist/status";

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
  /** 18.4: a university covers all its programs. */
  university: z
    .object({ id: z.string(), name: z.string().nullable(), found: z.boolean() })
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

/**
 * 18.4 draft warnings. PAPER_NEVER_SHOWS (papers only): no student can meet the item's, the
 * step's and the paper's conditions together. INACTIVE_REFERENCE: `filter` is the condition's
 * index in `applies`; a route inactive, a program retired, or any id missing from the catalog.
 */
export const warningSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("PAPER_NEVER_SHOWS") }),
  z.object({
    code: z.literal("INACTIVE_REFERENCE"),
    filter: z.number().int(),
    ref: z.enum(["route", "visa", "university", "program"]),
    id: z.string(),
    reason: z.enum(["inactive", "retired", "missing"]),
  }),
]);
export type Warning = z.infer<typeof warningSchema>;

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
export type PageGuide = z.infer<typeof pageGuideSchema>;
export type AppliesFilter = z.infer<typeof appliesFilterSchema>;
export type Applies = z.infer<typeof appliesSchema>;
export type TemplateSummary = z.infer<typeof templateSummarySchema>;

// ---- 18.2: the master page (Stage → Item → Sub-item → dialog), from the draft or the live revision ----

const nodeText = z.object({
  title: textSchema,
  description: textSchema.nullable(),
  guidance: z.array(textSchema),
});

/** 39.1: a step's or paper's guide as stored (tree-schema guideSchema). */
export const pageGuideSchema = z.object({
  preparation: textSchema.optional(),
  samples: z
    .array(
      z.object({
        id: z.string(),
        label: textSchema,
        image: z.object({ key: z.string() }).optional(),
      }),
    )
    .optional(),
  waitTips: z.array(textSchema).optional(),
  checkTitle: textSchema.optional(),
  waitTitle: textSchema.optional(),
});
const pageCheckSchema = z.object({ id: z.string(), label: textSchema });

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
  /** 39.1: null = none. On a slot paper `samples` are its sides (id = slot id), in slot order. */
  guide: pageGuideSchema.nullable(),
  /** 39.1: the paper's own What we check; [] = none (the stage's list applies). */
  preparationChecks: z.array(pageCheckSchema),
  applies: appliesSchema,
  warnings: z.array(warningSchema),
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
  /** On items only; a sub-item follows its item and carries []. */
  warnings: z.array(warningSchema),
  /** By `order`; [] unless an upload step. */
  papers: z.array(pagePaperSchema),
  /** 39.1: the step's guide; null = none (and on a Documents task with several steps). */
  guide: pageGuideSchema.nullable(),
  /** 39.1: a paper step's stage What we check (string labels as { en, mm: "" }); null = not a paper step. */
  preparationChecks: z.array(pageCheckSchema).nullable(),
  /** In PROTECTED_KEYS: can't be deleted; key, kind and completion fixed (show a lock). */
  protected: z.boolean(),
});

export const pageItemSchema = pageNodeSchema.extend({
  /** By order. [] = the item has no sub-items: a row click opens its dialog. */
  subItems: z.array(pageNodeSchema),
});

/** 35.3: the icons a staff stage can show (STAGE_ICONS lives in the shared status.ts). */
export const stageIconSchema = z.enum(STAGE_ICONS);

/**
 * 35.3: the tree's stages in their order. `stage` is a built-in (journey_stage, custom null, the
 * app names it) or a staff stage "stage-<slug>" with its own title (mm "" = show en) and icon.
 */
const stagesSchema = z.array(
  z.object({
    stage: z.string(),
    custom: z.object({ title: textSchema, icon: stageIconSchema }).nullable(),
    items: z.array(pageItemSchema),
  }),
);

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
  /** The tree's stages in order (the six built-ins when it has no list), each with its items by order (possibly []). */
  stages: stagesSchema,
});

// ---- 18.4: the Applies-to picker's options and the sample-plan preview ----

/** GET /api/task-templates/catalog-options. Inactive routes and retired programs are included, flagged. */
export const catalogOptionsSchema = z.object({
  routes: z.array(
    z.object({ id: z.string(), labelKey: z.string(), active: z.boolean() }),
  ),
  visas: z.array(
    z.object({ id: z.string(), code: z.string(), active: z.boolean() }),
  ),
  universities: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      programs: z.array(
        z.object({ id: z.string(), name: z.string(), retired: z.boolean() }),
      ),
    }),
  ),
});

/** The preview's query: `?routeId=&visaId=&universityProgramId=`. */
export const planPreviewQuerySchema = z.strictObject({
  routeId: z.string().min(1).max(200),
  visaId: z.string().min(1).max(200),
  universityProgramId: z.string().min(1).max(200).optional(),
});

/** GET /api/task-templates/master/preview: what a student with this plan gets, from the draft (or live). */
export const planPreviewSchema = z.object({
  source: z.enum(["draft", "live"]),
  plan: z.object({
    routeId: z.string(),
    visaId: z.string(),
    /** From the program; null without one. */
    universityId: z.string().nullable(),
    universityProgramId: z.string().nullable(),
  }),
  /** The program is offered on another route or visa (`expected`) than the plan's. */
  warnings: z.array(
    z.object({
      code: z.literal("PLAN_MISMATCH"),
      ref: z.enum(["route", "visa"]),
      expected: z.string(),
    }),
  ),
  stages: stagesSchema,
});

export type CatalogOptions = z.infer<typeof catalogOptionsSchema>;
export type PlanPreviewQuery = z.infer<typeof planPreviewQuerySchema>;
export type PlanPreview = z.infer<typeof planPreviewSchema>;
export type PageNode = z.infer<typeof pageNodeSchema>;
export type PageItem = z.infer<typeof pageItemSchema>;
export type TemplatePage = z.infer<typeof templatePageSchema>;

/** The preview form while staff pick (any part may still be empty). */
export type SamplePlan = {
  routeId?: string;
  visaId?: string;
  universityProgramId?: string;
};

// ---- 18.5: publish check, history, a published revision read-only ----

export const PROBLEM_CODES = [
  "NO_STEPS",
  "CYCLE",
  "NO_REQUIRED_CHILDREN",
  "TOO_FEW_FILES",
  "PROTECTED_MISSING",
  "PROTECTED_CHANGED",
  "NOT_ALL_STUDENTS",
  "MISSING_REFERENCE",
  "BAD_APPLIES",
  "KEY_REUSED",
  /** 35.4: a staff-added step that is required with completion none (information). */
  "REQUIRED_INFORMATION",
  /** 35.4: a staff-added upload step with no papers. */
  "NO_PAPERS",
  /** 35.4: a staff-added upload step reviewed per paper (its review page is attempt scope only). */
  "UPLOAD_SCOPE",
] as const;

/** Why a draft can't be published. `nodeKey` is a task or step key (a paper's step); `detail` depends on `code` (doc 18.5). */
export const problemSchema = z.object({
  code: z.enum(PROBLEM_CODES),
  nodeKey: z.string().optional(),
  paperCode: z.string().optional(),
  detail: z.string().optional(),
});

/**
 * One line of a change summary; `key` is a task or step key, "<stepKey>/<code>" for a paper, or
 * a stage key (level "stage": title is a staff stage's own, else { en: key, mm: "" } for the app's name).
 */
export const changeSchema = z.object({
  kind: z.enum(["added", "removed", "changed", "moved"]),
  level: z.enum(["item", "subItem", "paper", "stage"]),
  key: z.string(),
  title: textSchema,
  /** 35.2 "moved" item: the stage key it moved to (absent on stage lines). */
  stage: z.string().optional(),
});

/** GET /api/task-templates/master/publish-check (404 without a draft). `changes`: the draft vs the live revision. */
export const publishCheckSchema = z.object({
  version: z.number().int(),
  liveRevision: z.number().int(),
  problems: z.array(problemSchema),
  changes: z.array(changeSchema),
});

/** GET /api/task-templates/history: newest first; publishedByName null = seeded; changes vs the previous revision. */
export const historySchema = z.object({
  revisions: z.array(
    z.object({
      revision: z.number().int(),
      publishedAt: z.iso.datetime(),
      publishedByName: z.string().nullable(),
      changes: z.number().int(),
    }),
  ),
});

/** GET /api/task-templates/history/[revision]: one published revision, read-only. */
export const revisionSchema = z.object({
  revision: z.number().int(),
  publishedAt: z.iso.datetime(),
  stages: stagesSchema,
});

export type Problem = z.infer<typeof problemSchema>;
export type Change = z.infer<typeof changeSchema>;
export type PublishCheck = z.infer<typeof publishCheckSchema>;
export type History = z.infer<typeof historySchema>;
export type RevisionPage = z.infer<typeof revisionSchema>;
