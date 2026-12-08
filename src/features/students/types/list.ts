import { z } from "zod";
import { actorSchema, dateSchema } from "./student";

// Students list contract (feature doc 02.1): GET /api/students?page=&pageSize=&q=&turn=&attention=&changes=&review=&owner=&deactivated=

export const journeyStages = [
  "consultation",
  "documents",
  "application",
  "visa",
  "arrival",
  "study",
] as const;

/** Query params. Omit `q`/`turn` for "everyone"; a bad page, size or turn is a 400. */
export const studentsListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // The sizes the shared Pagination offers.
  pageSize: z.enum(["5", "10", "25", "100"]).default("5").transform(Number),
  // Name or email, case-insensitive; blank means no search.
  q: z
    .string()
    .trim()
    .max(100)
    // Postgres rejects NUL; no control character belongs in a name or email search.
    .refine((q) => !/[\u0000-\u001f\u007f]/.test(q))
    .optional()
    .transform((q) => q || undefined),
  turn: actorSchema.optional(),
  // attention=1: active journeys with no custom action or a past next check (the My Work tile).
  attention: z
    .literal("1")
    .optional()
    .transform((a) => a === "1"),
  // changes=1: the active journey has a pending change request (the My Work Change requests tile).
  changes: z
    .literal("1")
    .optional()
    .transform((c) => c === "1"),
  // review=waiting: the active checklist has a step whose latest attempt is submitted (07.2 tile).
  review: z
    .literal("waiting")
    .optional()
    .transform((r) => r === "waiting"),
  // 15.3: owner=me (the signed-in staff member, resolved on the server) or owner=none (Unassigned).
  owner: z.enum(["me", "none"]).optional(),
  // 16.2: deactivated=1 lists only deactivated students (deleted by themselves or by staff).
  deactivated: z
    .literal("1")
    .optional()
    .transform((d) => d === "1"),
});

export const studentListRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  email: z.string().nullable(),
  image: z.string().nullable(),
  // notSignedUp: staff-created and not claimed yet (`at` null); signedUp: claimedAt or createdAt.
  signUp: z.discriminatedUnion("state", [
    z.object({ state: z.literal("notSignedUp"), at: z.null() }),
    z.object({ state: z.literal("signedUp"), at: z.iso.datetime() }),
  ]),
  // From the active journey; all null when the student has none.
  stage: z.enum(journeyStages).nullable(),
  customAction: z.string().nullable(),
  nextCheck: dateSchema.nullable(),
  turn: actorSchema.nullable(),
  owner: z.object({ id: z.number().int(), name: z.string() }).nullable(),
  // 04.1: an onboarding submission exists; the active journey has a completed booking.
  onboardingDone: z.boolean(),
  consultationDone: z.boolean(),
  // 05: the active journey has a pending change request (same rule as ?changes=1).
  changePending: z.boolean(),
  // 16.2: the Deactivated badge; true only under ?deactivated=1.
  deactivated: z.boolean(),
});

export const studentsListSchema = z.object({
  rows: z.array(studentListRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});

/** GET /api/students/summary (02.4, 05.4, 07.2): the totals behind /students?attention=1, ?changes=1 and ?review=waiting. */
export const studentsSummarySchema = z.object({
  noNextAction: z.number().int(),
  changeRequests: z.number().int(),
  // 07.2: the total of /students?review=waiting.
  documentsToReview: z.number().int(),
});

export type StudentsListQuery = z.infer<typeof studentsListQuerySchema>;
export type StudentListRow = z.infer<typeof studentListRowSchema>;
export type StudentsList = z.infer<typeof studentsListSchema>;
export type JourneyStage = (typeof journeyStages)[number];
