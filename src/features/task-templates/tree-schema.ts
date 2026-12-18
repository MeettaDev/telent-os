import { z } from "zod";
import { hostOf, isBuiltInStage, STAGE_ICONS, stagesSchema } from "@/shared/checklist/status";
import {
  actorSchema,
  completionSchema,
  kindSchema,
  requirementSchema,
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

/**
 * 39.1 (L2): an upload side of a paper (config.slots, submission_file_paper.side). The same rule as
 * the SQL CHECK submission_file_paper_side_slot and meetta-v3 server/evidence/rules.ts.
 */
export const SLOT_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const slotIdSchema = z.string().min(1).max(40).regex(SLOT_ID_PATTERN);
export type SlotId = z.infer<typeof slotIdSchema>;

/** 39.1 (L6): a sample image the server stored; any other key is refused (never a student file). */
export const TEMPLATE_SAMPLE_KEY =
  /^template-samples\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

export const GUIDE_LIMITS = { samples: 10, gallery: 8, waitTips: 6, checks: 20, stageChecks: 50 } as const;

const uniqueIds = (list: readonly { id: string }[]) =>
  new Set(list.map((item) => item.id)).size === list.length;

/**
 * 39.1 (L1): upload guidance on an upload step's or a paper's config. On a slot paper `samples`
 * holds one entry per slot (id = the slot id, the side's name and sample); elsewhere it is a free
 * gallery (ids sample-1, sample-2…, at most 8). Display only: the app reads it live.
 */
export const guideSchema = z.strictObject({
  preparation: descriptionSchema.optional(),
  samples: z
    .array(
      z.strictObject({
        id: slotIdSchema,
        label: titleSchema,
        image: z
          .strictObject({ key: z.string().regex(TEMPLATE_SAMPLE_KEY) })
          .optional(),
      }),
    )
    .max(GUIDE_LIMITS.samples)
    .refine(uniqueIds, "duplicate sample")
    .optional(),
  waitTips: z
    .array(localized(TEXT_LIMITS.guidanceLine))
    .max(GUIDE_LIMITS.waitTips)
    .optional(),
  /** Area 39 (user's ask 2026-12-18): section titles; absent = the app's "What we check" / "While you wait". */
  checkTitle: titleSchema.optional(),
  waitTitle: titleSchema.optional(),
});
export type Guide = z.infer<typeof guideSchema>;

/** 39.1 (L1): a paper's own What we check (rule part, copied at plan confirmation). */
export const paperCheckSchema = z.strictObject({
  id: z.string().max(40).regex(/^check-[1-9][0-9]{0,2}$/),
  label: titleSchema,
});
export type PaperCheck = z.infer<typeof paperCheckSchema>;
export const paperChecksSchema = z
  .array(paperCheckSchema)
  .max(GUIDE_LIMITS.checks)
  .refine(uniqueIds, "duplicate check");

/** A paper step's stage What we check: string labels (revision 1) or { en, mm } (39.1 editor; new ids check-<n>). */
export const stepCheckSchema = z.strictObject({
  // Lowercase ids only (check-1-1, check-3): what paperReasonSchema accepts as a Fix reason.
  id: slotIdSchema,
  label: z.union([short, titleSchema]),
});
export type StepCheck = z.infer<typeof stepCheckSchema>;
export const stepChecksSchema = z
  .array(stepCheckSchema)
  .max(GUIDE_LIMITS.stageChecks)
  .refine(uniqueIds, "duplicate check");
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
  preparationChecks: stepChecksSchema.optional(),
  /** 39.1: the step's guide; on a paper step also the stage fallback of its papers. */
  guide: guideSchema.optional(),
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
    slots: z.array(slotIdSchema).max(10).optional(),
    requiresFreshIssueDate: z.boolean().optional(),
    reuseEarlierEvidence: z.boolean().optional(),
    /** 09.0 bank papers: required only when the latest report's owner is one of these. */
    requiredWhenAccountOwner: z.array(slug).max(10).optional(),
    guide: guideSchema.optional(),
    preparationChecks: paperChecksSchema.optional(),
  }),
  applicability: applicabilitySchema,
});

/**
 * 39.1: what a paper's guide breaks, or null: a slot paper's samples are exactly its slots in
 * order (each side's name); a paper without slots has a free gallery of at most 8.
 */
export function guideIssue(config: {
  slots?: readonly string[];
  guide?: Guide;
}): string | null {
  const samples = config.guide?.samples;
  if (!samples) return null;
  const slots = config.slots ?? [];
  if (slots.length === 0)
    return samples.length > GUIDE_LIMITS.gallery ? "too many samples" : null;
  return samples.map((s) => s.id).join() === slots.join()
    ? null
    : "samples are not the slots";
}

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

/** A stage key: a built-in (journey_stage) or a staff stage "stage-<slug>" (the shared rule). */
export const stageKeySchema = stagesSchema.element.shape.key;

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
        if (step.config.guide?.samples && step.config.guide.samples.length > GUIDE_LIMITS.gallery)
          issue("too many samples", [...path, "config", "guide"]);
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
          const guide = guideIssue(paper.config);
          if (guide) issue(guide, [...path, "papers", p, "config", "guide"]);
        });
      });
    });
    if (!withinLimits(tree)) issue("tree too large", []);
  });

export type TemplateTree = z.infer<typeof templateTreeSchema>;

/** The tree's stage list; absent = the six built-ins in enum order. */
export const stagesOf = (tree: { stages?: StageEntry[] }): StageEntry[] =>
  tree.stages ?? stageSchema.options.map((key) => ({ key, custom: null }));
/** 35.5: each stage key's host, the nearest built-in at or before it in the tree's order (the enum value a row stores). */
export function stageHosts(tree: { stages?: StageEntry[] }) {
  const order = stagesOf(tree).map((s) => s.key);
  return Object.fromEntries(order.map((key) => [key, hostOf(key, order)]));
}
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
  /** 39.1: the step's guide (a single item: its one step). Undefined = unchanged, null = removed. */
  guide: guideSchema.nullable().optional(),
  /** 39.1: the stage's What we check, on a paper step only (else INVALID). Undefined = unchanged. */
  preparationChecks: stepChecksSchema.optional(),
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
/** 35.4: an information item has nothing to do, so it never holds a stage open (Publish: REQUIRED_INFORMATION). */
const informationNotRequired = <T extends { kind: NewKind; required: boolean }>(input: T): T =>
  input.kind === "information" ? { ...input, required: false } : input;

/** Adds an item to a stage: a Documents task with its first step, elsewhere a top-level step of the stage's task. */
export const addItemInputSchema = z
  .strictObject({
    ...newNode,
    /** A stage key of the tree (UNKNOWN_STAGE when it isn't in the draft's list). */
    stage: stageKeySchema,
    /** "Where is it used": [] = all students. */
    applies: appliesInputSchema.default([]),
  })
  .refine(milestoneActorOnly, { path: ["actor"] })
  .transform(informationNotRequired);

/** `itemId` is the page item's id (a Documents item's task key, otherwise its step key). */
export const addSubItemInputSchema = z
  .strictObject({ ...newNode, itemId: keySchema })
  .refine(milestoneActorOnly, { path: ["actor"] })
  .transform(informationNotRequired);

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
      .array(slotIdSchema)
      .max(10)
      .refine(
        (slots) => new Set(slots).size === slots.length,
        "duplicate slot",
      ),
    minimumFiles: files,
    requiresFreshIssueDate: z.boolean(),
    reuseEarlierEvidence: z.boolean(),
    /** 39.1: updatePaper: undefined = unchanged, null = removed; addPaper: absent = none. Send it with slots whenever they change. */
    guide: guideSchema.nullable().optional(),
    /** 39.1: updatePaper: undefined = unchanged, [] = removed. */
    preparationChecks: paperChecksSchema.optional(),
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

// 35.4: PROTECTED_KEYS moved to the shared file (byte copy in meetta-v3); isProtected keeps its name here.
export { PROTECTED_KEYS } from "@/shared/steps/protected-keys";
export { isProtectedKey as isProtected } from "@/shared/steps/protected-keys";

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

// ---- 39.1 sample images (template-samples.ts): results, codes only ----

/** imageHasLocation: "This photo carries location data. Take a screenshot of it and upload that." */
export type TemplateSampleRefusal = "imageInvalid" | "imageTooLarge" | "imageHasLocation";
/** `url` is a 300 s preview of the stored image; the dialog saves `key` into guide.samples[].image. */
export type TemplateSampleUploadResult =
  | { ok: true; key: string; url: string; expiresAt: string }
  | { ok: false; error: "INVALID"; reason: TemplateSampleRefusal }
  | { ok: false; error: "FAILED" };

/** Preview links for stored sample keys (TEMPLATE_SAMPLE_KEY only; any other key: INVALID). */
export const signTemplateSamplesInputSchema = z.strictObject({
  keys: z.array(z.string().regex(TEMPLATE_SAMPLE_KEY)).min(1).max(20),
});
export type SignTemplateSamplesInput = z.infer<typeof signTemplateSamplesInputSchema>;
export type SignTemplateSamplesResult =
  | { ok: true; links: Record<string, { url: string; expiresAt: string }> }
  | { ok: false; error: "INVALID" | "FAILED" };
