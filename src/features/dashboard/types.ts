import { z } from "zod";
import { actorSchema, dateSchema } from "@/features/students/types/student";

// GET /api/dashboard (feature doc 20.1): tiles, Do first queue and sidebar counts in one read.

export const dashboardKinds = [
  "review",
  "chat",
  "consultation",
  "outcome",
  "plan",
  "changeRequest",
  "noNextAction",
] as const;
export const dashboardGroups = ["overdue", "today", "tomorrow", "later", "noNextAction"] as const;

// Stored step and task titles are bilingual; an empty Myanmar shows the English.
const titleSchema = z.object({ en: z.string(), mm: z.string() });

export const dashboardRowSchema = z.object({
  kind: z.enum(dashboardKinds),
  /** kind + student id (+ booking id for consultation and outcome rows). */
  key: z.string(),
  group: z.enum(dashboardGroups),
  /** Yangon day; null only for noNextAction rows. */
  dueDay: dateSchema.nullable(),
  /** Submitted, last student message, slot start, consultation, or request time. */
  at: z.iso.datetime().nullable(),
  student: z.object({ id: z.number().int(), name: z.string() }),
  /** The student's active journey; null on chat rows of a student who wrote before onboarding, and on booking rows of a student with no active journey. */
  journey: z
    .object({
      id: z.string(),
      revision: z.number().int(),
      turn: actorSchema,
      owner: z.object({ id: z.number().int(), name: z.string() }).nullable(),
    })
    .nullable(),
  /** Only the fields the kind uses. */
  detail: z.object({
    // review
    count: z.number().int().optional(),
    documentId: z.string().optional(),
    stepTitle: titleSchema.optional(),
    taskTitle: titleSchema.optional(),
    // chat
    text: z.string().optional(),
    // consultation, outcome
    mode: z.enum(["online", "office"]).optional(),
    purpose: z.enum(["consultation", "interview_practice"]).optional(),
    // noNextAction
    customAction: z.string().nullable().optional(),
    nextCheck: dateSchema.nullable().optional(),
  }),
});

export const dashboardSchema = z.object({
  /** The Yangon day the server grouped by. */
  today: dateSchema,
  counts: z.object({
    reviews: z.number().int(),
    /** null when Stream failed or took over 5 s. */
    chatReplies: z.number().int().nullable(),
    /** 13.6: the session user's unread student messages across every active student; null like chatReplies. */
    inboxUnread: z.number().int().nullable(),
    consultations: z.number().int(),
    plans: z.number().int(),
    noNextAction: z.number().int(),
    queue: z.number().int(),
    students: z.number().int(),
  }),
  /** Sorted: group order, due day, at. */
  rows: z.array(dashboardRowSchema),
});

export type DashboardRow = z.infer<typeof dashboardRowSchema>;
export type Dashboard = z.infer<typeof dashboardSchema>;
