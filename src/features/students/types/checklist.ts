import { z } from "zod";
import { actorSchema, kindSchema, requirementSchema, textSchema } from "@/features/task-templates/schemas";
import { stagesSchema } from "@/shared/checklist/status";

// Checklist process view contract (feature doc 06.3): GET /api/students/[id]/checklist?view=active|previous
// The mobile GET /api/checklist tree, trimmed to what the admin screen shows, plus completedAt.

export const checklistViews = ["active", "previous"] as const;
export const workflowStatuses = ["locked", "current", "submitted", "changes_requested", "completed"] as const;

/** Task title, placeholders filled. `mm` may be empty: show `en` then. The admin locale `my` maps to `mm`. */
export const checklistContentSchema = z.object({ title: textSchema });

export const checklistPaperSchema = z.object({
  paperCode: z.string(),
  requirement: requirementSchema,
});

export type ChecklistStep = {
  id: string;
  stepKey: string;
  kind: z.infer<typeof kindSchema>;
  /** Who acts on the step (task_steps.actor): student, meetta or university. */
  actor: z.infer<typeof actorSchema>;
  status: (typeof workflowStatuses)[number];
  /** ISO strings or null. */
  dueAt: string | null;
  completedAt: string | null;
  content: z.infer<typeof checklistContentSchema>;
  papers: z.infer<typeof checklistPaperSchema>[];
  /** 09.0: a step gated by opensAt (TOPIK test, score) opens on this Asia/Yangon date; null once open or ungated. */
  opensOn?: string | null;
  /** 35.4: a staff-added step's actions data; null on a protected (built-in) step. */
  item?: StaffItem | null;
  /** 36.1: a staff upload is allowed on its review page (staffUploadStep; staff read only). */
  uploadable?: boolean;
  /**
   * 36.4: a staff-added confirmation step the student completes by hand (actor student, completion manual):
   * staff may Mark done for the student while it is current (staff read only).
   */
  confirmable?: boolean;
  /** Sub-steps, in order; nest to any depth. */
  steps: ChecklistStep[];
};

export const checklistStepSchema: z.ZodType<ChecklistStep> = z.object({
  id: z.string(),
  stepKey: z.string(),
  kind: kindSchema,
  actor: actorSchema,
  status: z.enum(workflowStatuses),
  dueAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  content: checklistContentSchema,
  papers: z.array(checklistPaperSchema),
  opensOn: z.string().nullable().optional(),
  item: z.lazy(() => staffItemSchema).nullable().optional(),
  uploadable: z.boolean().optional(),
  confirmable: z.boolean().optional(),
  steps: z.array(z.lazy(() => checklistStepSchema)),
});

/**
 * 07.2/09.0: the task row's attempt (the stage card's "sent" line and pill): among the task's
 * on-row review steps (registry onTaskRow, decidable), a submitted one first, else the newest.
 */
export const latestAttemptSchema = z.object({
  /** The step it is on, and that step's review page (registry id). */
  stepKey: z.string(),
  documentId: z.string(),
  attempt: z.number().int(),
  /** ISO. */
  submittedAt: z.string(),
  status: z.enum(["submitted", "changes_requested", "approved"]),
  /** Reviewer name (users.name) of the attempt's latest review; null until decided. */
  decidedBy: z.string().nullable(),
  /** ISO; null until decided. */
  decidedAt: z.string().nullable(),
});

/**
 * 35.4: what the row menu of a staff-added step needs (Set appointment, Mark done, Undo done, the
 * upload's review link). Records are read journey-wide by step key, newest first.
 */
export const staffItemSchema = z.object({
  /** The newest step record of any kind on the step: the actions' expectedLatestId. */
  latestRecordId: z.string().nullable(),
  /** The newest item_appointment. */
  appointment: z.object({ date: z.string(), time: z.string(), place: z.string() }).nullable(),
  /** Staff's Done date: the step is completed and its newest item_done is done; else null. */
  doneOn: z.string().nullable(),
  /** Upload steps: the step's newest attempt (documentId "item-<stepKey>"); else null. */
  latestAttempt: latestAttemptSchema.nullable(),
});
export type StaffItem = z.infer<typeof staffItemSchema>;

/** 28.1: the long-term tasks staff can skip for now (exact keys). */
export const longTermTaskKeys = ["topik", "bank-balance"] as const;
export type LongTermTaskKey = (typeof longTermTaskKeys)[number];

/**
 * 28.1 (staff only): the journey's newest task_skip_events row for this task key. `lastEventId` is
 * the action's expectedEventId; `skipped` is set while that row is a skip (its time and staff name).
 */
export const taskSkipSchema = z.object({
  lastEventId: z.string().nullable(),
  skipped: z.object({ at: z.string(), byName: z.string() }).nullable(),
});

export const checklistTaskSchema = z.object({
  id: z.string(),
  taskKey: z.string(),
  /** 35.5: the effective stage key (a built-in or a staff stage), one of the checklist's `stages`. */
  stage: z.string(),
  status: z.enum(workflowStatuses),
  dueAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  content: checklistContentSchema,
  /** Top-level steps only; sub-steps sit in each step's `steps`. */
  steps: z.array(checklistStepSchema),
  /** Null when no review step of the task has an attempt. */
  latestAttempt: latestAttemptSchema.nullable(),
  /** 28.1: set on `topik` and `bank-balance` only; null on every other task. */
  skip: taskSkipSchema.nullable(),
});

export const studentChecklistSchema = z.object({
  id: z.string(),
  /** The view actually shown: `previous` asked with none set comes back as `active`. */
  view: z.enum(checklistViews),
  readOnly: z.boolean(),
  planVersion: z.number().int(),
  templateRevision: z.number().int(),
  /** Confirmed date (student_checklists.assigned_at), ISO. */
  assignedAt: z.string(),
  /** Plan snapshot's school and program names; null when empty. */
  school: z.string().nullable(),
  program: z.string().nullable(),
  /** 35.5: the checklist's stage order with staff titles and icons (the six built-ins when it has none). */
  stages: stagesSchema,
  /** Ordered by stage (the checklist's order), sort order, taskKey. Stages without tasks are absent. */
  tasks: z.array(checklistTaskSchema),
});

/** No active journey: hasJourney false, checklist null. Before a confirm: hasJourney true, checklist null. */
export const studentChecklistPageSchema = z.object({
  hasJourney: z.boolean(),
  hasPrevious: z.boolean(),
  checklist: studentChecklistSchema.nullable(),
});

export type ChecklistView = (typeof checklistViews)[number];
export type ChecklistContent = z.infer<typeof checklistContentSchema>;
export type ChecklistPaper = z.infer<typeof checklistPaperSchema>;
export type ChecklistTask = z.infer<typeof checklistTaskSchema>;
export type TaskSkip = z.infer<typeof taskSkipSchema>;
export type LatestAttempt = z.infer<typeof latestAttemptSchema>;
export type StudentChecklist = z.infer<typeof studentChecklistSchema>;
export type StudentChecklistPage = z.infer<typeof studentChecklistPageSchema>;
export type WorkflowStatus = (typeof workflowStatuses)[number];
