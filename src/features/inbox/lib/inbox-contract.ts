import { z } from "zod";
import { bookingModeSchema } from "@/features/consultations/types";
import { textSchema } from "@/features/task-templates/schemas";

// 13.4 response shapes, client-safe (no server imports): the server types are inferred from these
// (src/lib/server/inbox-file-request.ts, inbox-book-call.ts) and the client parses with them.

const iso = z.iso.datetime({ offset: true });
const yangonDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Why a paper can't be asked for; null = selectable. */
export const requestableReasonSchema = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("locked"), opensAfter: textSchema.nullable() }),
    z.object({ kind: z.literal("opens_on"), date: yangonDay }),
    z.object({ kind: z.literal("checking") }),
    z.object({ kind: z.literal("approved") }),
    z.object({ kind: z.literal("not_in_stage") }),
  ])
  .nullable();

/** One paper of the student's journey (GET /api/inbox/students/[studentId]/requestable-files). */
export const requestableFileSchema = z.object({
  taskId: z.string(),
  taskStepId: z.string(),
  /** task_papers.id; null for an upload step with no paper rows (then paperCode is the step_key). */
  paperId: z.string().nullable(),
  paperCode: z.string(),
  title: textSchema,
  taskTitle: textSchema,
  stepTitle: textSchema,
  stage: z.string(),
  /** 1-based among the step's papers the student sees; 0 for a paper not in the stage. */
  paperIndex: z.number().int(),
  paperCount: z.number().int(),
  state: z.enum(["needs_fix", "to_send", "checking", "approved", "locked"]),
  reason: requestableReasonSchema,
  /** Selectable and in the student's current stage: the drawer's top list. */
  current: z.boolean(),
  /** The step's due_at now (one date per step). */
  stepDueAt: iso.nullable(),
  /** When the newest attempt holding the paper was sent. */
  sentAt: iso.nullable(),
});

export const requestableFilesSchema = z.object({
  /** Selectable needs_fix, selectable to_send, then the rest in checklist order. */
  files: z.array(requestableFileSchema),
  /** No active journey or checklist. */
  noChecklist: z.boolean(),
  studentDeactivated: z.boolean(),
  /** Yangon date of the server's now: chips and the date picker count from it. */
  today: yangonDay,
});

export const openBookingSchema = z.object({
  id: z.string(),
  startsAt: iso,
  mode: bookingModeSchema,
  status: z.enum(["scheduled", "delayed"]),
  purpose: z.enum(["consultation", "interview_practice"]),
});

/** GET /api/inbox/students/[studentId]/booking-slots. */
export const bookingSlotsSchema = z.object({
  hasJourney: z.boolean(),
  // shortcut: optional until booking-slots sends it (13.4 follow-up N5).
  studentDeactivated: z.boolean().optional(),
  /** Yangon date of the server's now. */
  today: yangonDay,
  /** The journey's open booking of any purpose; a new one is refused while it exists. */
  openBooking: openBookingSchema.nullable(),
  /** A completed consultation is final: no new booking. */
  consultationCompleted: z.boolean(),
  /** 5 days × 12 times; open = in the window, 2 h ahead, not held, not blocked. Empty without a journey. */
  days: z.array(z.object({ date: yangonDay, times: z.array(z.object({ time: z.string(), open: z.boolean() })) })),
});

export type RequestableReason = z.infer<typeof requestableReasonSchema>;
export type RequestableFile = z.infer<typeof requestableFileSchema>;
export type RequestableFilesPage = z.infer<typeof requestableFilesSchema>;
export type OpenBooking = z.infer<typeof openBookingSchema>;
export type BookingSlotsPage = z.infer<typeof bookingSlotsSchema>;
