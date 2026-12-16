import { z } from "zod";
import {
  actorSchema,
  completionSchema,
  kindSchema,
  requirementSchema,
  STAGE_ICONS,
  stageIconSchema,
  stageSchema,
} from "./schemas";

export { STAGE_ICONS, stageIconSchema };

// The master as stored in task_template_revisions.tree (draft and published revisions).
// Strict at every level: unknown keys are rejected, text is capped, URLs are https only.
// Client-safe: the edit dialogs validate text with the same pieces the server saves with.

export const TEXT_LIMITS = {
  title: 200,
  description: 2000,
  guidanceLine: 500,
  guidanceLines: 20,
} as const;

/** English must have text; Myanmar may be empty (the admin and the app show English instead). */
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

/** universities.id (bigint) as a string. */
const universityIdSchema = z.string().regex(/^[1-9][0-9]{0,18}$/);

/**
 * One Applies-to condition: every set part must match the student's plan; a university covers
 * all its programs. In a list any one condition is enough; [] (or a {} in it) = everyone.
 */
export const filterSchema = z.strictObject({
  routeId: short.optional(),
  visaId: short.optional(),
  universityId: universityIdSchema.optional(),
  universityProgramId: short.optional(),
});
export type Filter = z.infer<typeof filterSchema>;

const applicabilitySchema = z.array(filterSchema).max(100);

/** What the picker sends: [] = all students; each condition has at least one part. */
export const appliesInputSchema = z
  .array(
    filterSchema.refine(
      (filter) => Object.values(filter).some((value) => value !== undefined),
      "empty",
    ),
  )
  .max(20);

const taskConfigSchema = z.strictObject({
  runsBeforeChecklistAssignment: z.boolean().optional(),
  duration: z.literal("long_term").optional(),
});

/** Every config field the mobile step types read (revision 1, meetta-v3 prisma/task-templates/revision-1.json). */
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
    /** 09.0 bank papers: required only when the latest report's owner is one of these. */
    requiredWhenAccountOwner: z.array(slug).max(10).optional(),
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

/** 35.3: a staff stage's key, made once from its English title. */
const staffStageKey = z
  .string()
  .max(60)
  .regex(/^stage-[a-z0-9]+(?:-[a-z0-9]+)*$/);
/** A stage key: a built-in (journey_stage) or a staff stage. */
export const stageKeySchema = z.union([stageSchema, staffStageKey]);

export type StageIcon = z.infer<typeof stageIconSchema>;

/** custom null = a built-in (the app names it); a staff stage carries its own title and icon. */
export const stageEntrySchema = z.strictObject({
  key: stageKeySchema,
  custom: z
    .strictObject({ title: titleSchema, icon: stageIconSchema })
    .nullable(),
});
export type StageEntry = z.infer<typeof stageEntrySchema>;
export const MAX_STAGES = 12;

export const taskSchema = z.strictObject({
  key: keySchema,
  stage: stageKeySchema,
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

/**
 * Size guard below the table's 1 MiB CHECK (jsonb's text form adds spaces, so the byte cap
 * leaves room). Checked on every save, together with the per-level caps above.
 */
export const TREE_LIMITS = {
  tasks: 40,
  steps: 400,
  papers: 1000,
  bytes: 800_000,
} as const;

/** Whether a tree stays inside TREE_LIMITS (total counts and the byte cap). */
export function withinLimits(tree: {
  tasks: { steps: { papers: unknown[] }[] }[];
}) {
  const steps = tree.tasks.flatMap((task) => task.steps);
  const papers = steps.reduce((sum, step) => sum + step.papers.length, 0);
  return (
    tree.tasks.length <= TREE_LIMITS.tasks &&
    steps.length <= TREE_LIMITS.steps &&
    papers <= TREE_LIMITS.papers &&
    new TextEncoder().encode(JSON.stringify(tree)).length <= TREE_LIMITS.bytes
  );
}

/** Keys are unique (step keys across the master, paper codes per step); sub-steps sit one level under a top-level step of their own task. */
export const templateTreeSchema = z
  .strictObject({
    /** The revision this tree was published as, or (in a draft) copied from. */
    revision: z.number().int().min(1),
    tasks: z.array(taskSchema).max(100),
    /** 35.3: the stage order; absent = the six built-ins in enum order. */
    stages: z.array(stageEntrySchema).max(MAX_STAGES).optional(),
  })
  .superRefine((tree, ctx) => {
    const issue = (message: string, path: (string | number)[]) =>
      ctx.addIssue({ code: "custom", message, path });
    const stages = stagesOf(tree);
    const stageKeys = new Set(stages.map((s) => s.key));
    if (stageKeys.size !== stages.length) issue("duplicate stage", ["stages"]);
    if (stages[0]?.key !== "consultation")
      issue("consultation not first", ["stages"]);
    for (const builtIn of stageSchema.options)
      if (!stageKeys.has(builtIn)) issue("built-in stage missing", ["stages"]);
    stages.forEach((stage, i) => {
      if ((stage.custom === null) !== isBuiltInStage(stage.key))
        issue("custom only on staff stages", ["stages", i, "custom"]);
    });
    tree.tasks.forEach((task, t) => {
      if (!stageKeys.has(task.stage))
        issue("unknown stage", ["tasks", t, "stage"]);
    });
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
    if (!withinLimits(tree)) issue("tree too large", []);
  });

export type TemplateTree = z.infer<typeof templateTreeSchema>;

export const isBuiltInStage = (key: string) =>
  (stageSchema.options as readonly string[]).includes(key);

/** The tree's stage list; absent = the six built-ins in enum order. */
export const stagesOf = (tree: { stages?: StageEntry[] }): StageEntry[] =>
  tree.stages ?? stageSchema.options.map((key) => ({ key, custom: null }));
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
export type DraftError =
  | "STALE_VERSION"
  | "INVALID"
  | "NOT_FOUND"
  | "NO_DRAFT"
  /** 18.3: the node or paper is in PROTECTED_KEYS: it can't be deleted or get sub-items. */
  | "PROTECTED"
  /** 18.3: the save would pass TREE_LIMITS (counts or bytes). */
  | "TOO_LARGE"
  /** 18.3: another node still points at it (prerequisite, opensAtStep, approvalCompletesStep). */
  | "REFERENCED"
  /** 18.3: a stage's last item outside Documents (its task always keeps one step). */
  | "LAST_ITEM"
  /** 18.5: startDraft from a revision while a draft exists (ask, then send replace). */
  | "DRAFT_EXISTS"
  /** 35.2: the item can't go to that stage (a sub-item, Consultation, its own stage, sub-items leaving Documents). */
  | "CANT_MOVE"
  /** 35.2: the stage key is not a stage of the template. */
  | "UNKNOWN_STAGE"
  /** 35.3: a 13th stage. */
  | "TOO_MANY_STAGES"
  /** 35.3: a stage that still holds items can't be deleted. */
  | "STAGE_NOT_EMPTY"
  /** 35.3: Consultation stays first: it doesn't move, and nothing moves above it. */
  | "CONSULTATION_FIRST";
/**
 * 18.5 startDraft input. Left out: copy the latest revision or join the existing draft.
 * `fromRevision`: copy that revision (DRAFT_EXISTS when a draft exists); with `replace` and the
 * draft's `version` it overwrites the draft's tree instead (STALE_VERSION if it changed).
 */
export const startDraftInputSchema = z
  .union([
    z.strictObject({
      fromRevision: z.number().int().min(1),
      replace: z.literal(true),
      version,
    }),
    z.strictObject({ fromRevision: z.number().int().min(1).optional() }),
  ])
  .optional();
export type StartDraftInput = z.infer<typeof startDraftInputSchema>;

/** 18.5 publishDraft: the draft at `version` becomes the next revision. */
export const publishDraftInputSchema = z.strictObject({ version });
export type PublishDraftInput = z.infer<typeof publishDraftInputSchema>;
/** PUBLISH_BLOCKED: `problems` publish problems (GET publish-check lists them). */
export type PublishResult =
  | { ok: true; revision: number }
  | { ok: false; error: "PUBLISH_BLOCKED"; problems: number }
  | { ok: false; error: "STALE_VERSION" | "NO_DRAFT" | "INVALID" };

/** startDraft: created false = joined the draft that already existed (or replaced its tree). */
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

// ---- 18.3 structure actions: add, delete, reorder (inputs and results, codes only) ----

/** The five kinds staff add ("external_milestone" shows as "Milestone"). */
export const NEW_KINDS = [
  "information",
  "confirmation",
  "upload",
  "appointment",
  "external_milestone",
] as const;
const newKindSchema = z.enum(NEW_KINDS);
export type NewKind = z.infer<typeof newKindSchema>;

/** Completion a new node gets, by kind (revision 1's usual pairing). */
export const DEFAULT_COMPLETION = {
  information: "none",
  confirmation: "manual",
  upload: "review",
  appointment: "recorded_outcome",
  external_milestone: "recorded_outcome",
} as const satisfies Record<NewKind, z.infer<typeof completionSchema>>;

/** Who a new node is for: student, or for a milestone also meetta, university or embassy. */
export const newActorSchema = z.enum([
  "student",
  "meetta",
  "university",
  "embassy",
]);

const newNode = {
  version,
  kind: newKindSchema,
  actor: newActorSchema.default("student"),
  required: z.boolean(),
  title: titleSchema,
};
const milestoneActorOnly = (input: { kind: NewKind; actor: string }) =>
  input.actor === "student" || input.kind === "external_milestone";

/** Adds an item to a stage: a Documents task with its first step, elsewhere a top-level step of the stage's task. */
export const addItemInputSchema = z
  .strictObject({
    ...newNode,
    /** A stage key of the tree (UNKNOWN_STAGE when it isn't in the draft's list). */
    stage: stageKeySchema,
    /** "Where is it used": [] = all students. */
    applies: appliesInputSchema.default([]),
  })
  .refine(milestoneActorOnly, { path: ["actor"] });

/** `itemId` is the page item's id (a Documents item's task key, otherwise its step key). */
export const addSubItemInputSchema = z
  .strictObject({ ...newNode, itemId: keySchema })
  .refine(milestoneActorOnly, { path: ["actor"] });

/**
 * A page node: `taskKey` + `stepKey` as the page gives them (omit stepKey for a Documents item
 * with several steps). A Documents single item is its task, whether or not its step key is sent.
 */
const nodeTargetSchema = z.strictObject({
  taskKey: keySchema,
  stepKey: keySchema.optional(),
});

export const deleteNodeInputSchema = z.strictObject({
  version,
  target: nodeTargetSchema,
});

const moveDirectionSchema = z.enum(["up", "down"]);

/** Up/down arrows send `direction`; 35.2 drag sends `toIndex` (the final place among its own siblings). */
export const moveNodeInputSchema = z.union([
  z.strictObject({
    version,
    target: nodeTargetSchema,
    direction: moveDirectionSchema,
  }),
  z.strictObject({ version, target: nodeTargetSchema, toIndex: order }),
]);

// ---- 35.3 staff stages (custom: title and icon); built-ins are named by the app ----

const stageText = { title: titleSchema, icon: stageIconSchema };
/** A new staff stage goes last; its key comes from the English title. */
export const addStageInputSchema = z.strictObject({ version, ...stageText });
export const updateStageInputSchema = z.strictObject({
  version,
  stage: keySchema,
  ...stageText,
});
export const deleteStageInputSchema = z.strictObject({
  version,
  stage: keySchema,
});
/** `toIndex`: the stage's final place in the list (0 is Consultation's). */
export const moveStageInputSchema = z.strictObject({
  version,
  stage: keySchema,
  toIndex: z.number().int().min(0).max(MAX_STAGES),
});

/** 35.2: an item (not a sub-item) to the end of another stage (a stage key). */
export const moveToStageInputSchema = z.strictObject({
  version,
  target: nodeTargetSchema,
  stage: keySchema,
});

const paperTargetSchema = z.strictObject({
  taskKey: keySchema,
  stepKey: keySchema,
  code: keySchema,
});

/** Every field staff edit on a paper; the code is generated once and never edited. */
export const paperFieldsSchema = z
  .strictObject({
    title: titleSchema,
    group: slug.nullable(),
    requirement: requirementSchema,
    slots: z
      .array(slug)
      .max(10)
      .refine(
        (slots) => new Set(slots).size === slots.length,
        "duplicate slot",
      ),
    minimumFiles: files,
    requiresFreshIssueDate: z.boolean(),
    reuseEarlierEvidence: z.boolean(),
  })
  .refine((paper) => paper.minimumFiles >= Math.max(1, paper.slots.length), {
    path: ["minimumFiles"],
    message: "minimumFiles below max(1, slots)",
  });

/** Adds a paper to an upload step (`taskKey` + `stepKey` of that step). */
export const addPaperInputSchema = z.strictObject({
  version,
  step: z.strictObject({ taskKey: keySchema, stepKey: keySchema }),
  paper: paperFieldsSchema,
  /** 18.4: the paper's conditions; [] = everyone its item reaches. */
  applies: appliesInputSchema.default([]),
});

export const updatePaperInputSchema = z.strictObject({
  version,
  target: paperTargetSchema,
  paper: paperFieldsSchema,
  /** 18.4: replaces the paper's conditions; left out = unchanged. */
  applies: appliesInputSchema.optional(),
});

export const deletePaperInputSchema = z.strictObject({
  version,
  target: paperTargetSchema,
});

export const movePaperInputSchema = z.strictObject({
  version,
  target: paperTargetSchema,
  direction: moveDirectionSchema,
});

// ---- 18.4 Applies to (catalog ids are checked by the action, INVALID otherwise) ----

/** An item's conditions (a sub-item target is INVALID: sub-items follow their item). */
export const setAppliesInputSchema = z.strictObject({
  version,
  target: nodeTargetSchema,
  applies: appliesInputSchema,
});

/** A paper's conditions: they only narrow its item. */
export const setPaperAppliesInputSchema = z.strictObject({
  version,
  target: paperTargetSchema,
  applies: appliesInputSchema,
});

export type AppliesInput = z.infer<typeof appliesInputSchema>;
export type SetAppliesInput = z.infer<typeof setAppliesInputSchema>;
export type SetPaperAppliesInput = z.infer<typeof setPaperAppliesInputSchema>;

export type AddItemInput = z.input<typeof addItemInputSchema>;
export type AddSubItemInput = z.input<typeof addSubItemInputSchema>;
export type NodeTarget = z.infer<typeof nodeTargetSchema>;
export type DeleteNodeInput = z.infer<typeof deleteNodeInputSchema>;
export type MoveNodeInput = z.infer<typeof moveNodeInputSchema>;
export type MoveToStageInput = z.infer<typeof moveToStageInputSchema>;
export type AddStageInput = z.infer<typeof addStageInputSchema>;
export type UpdateStageInput = z.infer<typeof updateStageInputSchema>;
export type DeleteStageInput = z.infer<typeof deleteStageInputSchema>;
export type MoveStageInput = z.infer<typeof moveStageInputSchema>;
export type PaperFields = z.infer<typeof paperFieldsSchema>;
export type AddPaperInput = z.input<typeof addPaperInputSchema>;
export type UpdatePaperInput = z.infer<typeof updatePaperInputSchema>;
export type DeletePaperInput = z.infer<typeof deletePaperInputSchema>;
export type MovePaperInput = z.infer<typeof movePaperInputSchema>;

/** addItem / addSubItem: `id` is the new node's page id (a new Documents item's task key, otherwise the new step key). */
export type AddNodeResult =
  { ok: true; version: number; id: string } | { ok: false; error: DraftError };
/** moveToStage: `id` is the item's page id after the move (a new task key when it enters Documents). */
export type MoveToStageResult = AddNodeResult;
/** addPaper: the new paper's code. */
export type AddPaperResult =
  | { ok: true; version: number; code: string }
  | { ok: false; error: DraftError };

/**
 * Keys that app code or later areas rely on (from revision 1, the mobile
 * screens and feature docs 05–12). These nodes can't be deleted, and their key, kind and
 * completion never change. Papers are `<stepKey>/<code>`.
 */
export const PROTECTED_KEYS: Readonly<Record<string, string>> = {
  // Consultation (03/04/05)
  consultation:
    "05 marks it complete at checklist copy; runsBeforeChecklistAssignment",
  "consultation-call": "03 call screen; 05 marks it completed at copy",
  "plan-sent": "04 plan screen; 05 marks it completed at copy",
  "plan-confirmed":
    "04 plan screen; prerequisite of every Documents task and of university-application",
  // Documents (07/08/09)
  "passport-copy":
    "07 passport review; mobile document routes; visa `passport` paper reuses it",
  "passport-copy:upload":
    "07 passport review attempt model (upload/review/attempt)",
  "photo-x2": "08 photo review; mobile document routes",
  "photo-x2:upload": "08 photo review",
  "application-form": "08 application form upload; mobile document routes",
  "application-form:upload": "08 application form upload",
  "legalized-papers":
    "08 multi-stage screen; visa `school`/`identity` papers reuse it",
  "legalized-papers:stage-originals":
    "08 paper-scope review stage; sequential chain",
  "legalized-papers:stage-notary":
    "08 paper-scope review stage; sequential chain",
  "legalized-papers:stage-mofa":
    "08 paper-scope review stage; sequential chain",
  "legalized-papers:stage-embassy":
    "08 paper-scope review stage; sequential chain",
  topik:
    "09 long-term screens; university-application prerequisite; visa `topik` reuse",
  "topik:study": "09 TOPIK step UI (suffix `study`)",
  "topik:register": "09 registration slip auto-complete",
  "topik:test": "09 test date (opensAt testDate)",
  "topik:score": "09 outcome target-level-reached; topik:upload depends on it",
  "topik:upload": "09 certificate review",
  "bank-balance": "09 long-term screens and bank amount screen",
  "bank-balance:plan": "09 bank step UI (suffix `plan`)",
  "bank-balance:save": "09 goal check-in",
  "bank-balance:hold": "09; prerequisite of bank-balance:upload",
  "bank-balance:certificate":
    "09; target of opensAtStep and approvalCompletesStep",
  "bank-balance:upload": "09 expectedPapers review",
  // Application (10)
  "university-application": "10 application review; prerequisite chain to visa",
  "application-introduction": "10 per-step UI",
  "self-introduction": "10 evidence row",
  "study-plan": "10 evidence row",
  "application-submit": "10 per-step UI",
  "application-form-preview": "10 evidence row",
  "application-documents": "10 evidence row",
  "school-interview": "10 interview flow and its action slugs",
  "application-result": "10 outcome accepted; acceptance-tuition depends on it",
  "acceptance-tuition":
    "10 outcome admission-certificate-received; visa-application depends on it",
  "tuition-receipt": "10 receipt screen",
  "tuition-invoice": "10 evidence row",
  // Visa (11)
  "visa-application": "11 visa review",
  "visa-number": "11 visa phase mapping and progress payload",
  "tb-test": "11 TB certificate and accepted hospitals",
  "visa-papers": "11 paper-scope review",
  "embassy-submit": "11 embassy receipt",
  "visa-result": "11 outcome issued; arrival depends on it",
  "visa-papers/tb": "11 TB certificate detail screen and reuse",
  "visa-papers/bank-statement": "11 visa papers reuse logic",
  "visa-papers/identity": "11 reuses legalized papers",
  "visa-papers/school": "11 reuses the school paper",
  "visa-papers/passport": "11 reuses passport-copy",
  // Arrival and study (12)
  arrival: "12 arrival screens",
  "book-flight": "12 arrival UI",
  "before-flight": "12 arrival UI",
  "confirm-arrival":
    "12 arrival time is its completed_at; study-career depends on it",
  "school-check-in": "12 arrival UI",
  "alien-registration": "12 arrival UI",
  "study-career": "12 study screens",
  "semester-check-in": "12 typed study step id",
  "topik-goal": "12 typed study step id",
  "part-time-permit": "12 typed study step id (optional by id)",
  "stay-reminder": "12 typed study step id",
  "graduation-career": "12 typed study step id",
};

/** Whether a task, step or (with `code`) paper is protected. */
export const isProtected = (key: string, code?: string) =>
  Object.hasOwn(PROTECTED_KEYS, code === undefined ? key : `${key}/${code}`);

/** Stages that store each item as its own task: Documents and every staff stage. */
export const taskPerItem = (stage: string) =>
  stage === "documents" || !isBuiltInStage(stage);

/** A Documents task with one step is one item: its dialog edits the task's and the step's text together. */
export const isSingleItem = (task: Pick<TreeTask, "stage" | "steps">) =>
  taskPerItem(task.stage) && task.steps.length === 1;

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
