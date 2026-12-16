import { z } from "zod";
import { stagesSchema } from "@/shared/checklist/status";
import { actorSchema, dateSchema } from "./student";

// Students list contract (feature doc 02.1): GET /api/students?page=&pageSize=&q=&turn=&attention=&changes=&review=&owner=&deactivated=&plans=&route=&confirm=&deadline=
// 23.1 Board: GET /api/students/board with the same params (page and pageSize ignored).

export const journeyStages = [
  "consultation",
  "documents",
  "application",
  "visa",
  "arrival",
  "study",
] as const;

/** 23.1 route chips: caregiver = routes care and care_ba; other = every other route and no route. */
export const routeGroups = ["e7m", "root", "caregiver", "other"] as const;

/** Query params. Omit `q`/`turn` for "everyone"; a bad page, size or turn is a 400. */
export const studentsListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // The sizes the shared Pagination offers.
  pageSize: z.enum(["5", "10", "25", "100"]).default("5").transform(Number),
  // Name, email, or the active journey's phone or NRC (23.1), case-insensitive; blank means no search.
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
  // plans=1 (20.1 Plans tile): a plan to write (completed consultation, no plan) or a pending change request.
  plans: z
    .literal("1")
    .optional()
    .transform((p) => p === "1"),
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
  // 23.1 route chip, from the active journey's plan route.
  route: z.enum(routeGroups).optional(),
  // 23.1 confirm=1 (Plans to confirm): the active journey's plan was sent and waits on the student.
  confirm: z
    .literal("1")
    .optional()
    .transform((c) => c === "1"),
  // 23.1 deadline=week: next check from the Yangon today through today + 6.
  deadline: z
    .literal("week")
    .optional()
    .transform((d) => d === "week"),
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
  /** 35.5: the effective stage key (a built-in or a staff stage). */
  stage: z.string().nullable(),
  /** 35.5: the active checklist's stage order (keys); null = the six built-ins. */
  stageOrder: z.array(z.string()).nullable(),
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
  // 23.1, from the active journey's plan (null without a plan): route, university text, status.
  route: z.object({ id: z.string(), code: z.string() }).nullable(),
  school: z.string().nullable(),
  planStatus: z.enum(["draft", "sent", "confirmed", "changeRequested"]).nullable(),
  // 23.1, from the active journey: start date, contact channel as stored (e.g. "viber").
  startDate: dateSchema.nullable(),
  contactChannel: z.string().nullable(),
});

const count = z.number().int();
/**
 * 23.1 chip, tile and column counts; the same in the list and board responses. Each number uses
 * every other filter and the search, never its own group (see studentCounts in the server read).
 * `all` and `turn.all` are the route group's and the status group's All chips.
 */
export const studentCountsSchema = z.object({
  all: count,
  /** 35.5: one count per key of the response's `stages` (the six built-ins and every staff stage). */
  stage: z.record(z.string(), count),
  turn: z.object({
    all: count,
    meetta: count,
    student: count,
    office: count,
    noOne: count,
    attention: count,
  }),
  route: z.object({ e7m: count, root: count, caregiver: count, other: count }),
  plansToConfirm: count,
  deadlineThisWeek: count,
});

/**
 * 35.5: the six built-ins in enum order plus every staff stage on an active checklist (title and icon
 * from the newest checklist that has it), each after its host built-in: Board columns, row titles.
 */
const listStagesSchema = z.array(stagesSchema.element);

export const studentsListSchema = z.object({
  stages: listStagesSchema,
  rows: z.array(studentListRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  counts: studentCountsSchema,
});

/** 23.1 Board: active-journey students matching the filters, newest first, at most 500 rows. */
export const studentsBoardSchema = z.object({
  stages: listStagesSchema,
  rows: z.array(studentListRowSchema),
  // Every matching active-journey student (may exceed rows when truncated).
  total: z.number().int(),
  truncated: z.boolean(),
  // Matching students with no active journey (not on the Board).
  withoutJourney: z.number().int(),
  counts: studentCountsSchema,
});

export type StudentsListQuery = z.infer<typeof studentsListQuerySchema>;
export type StudentListRow = z.infer<typeof studentListRowSchema>;
export type StudentsList = z.infer<typeof studentsListSchema>;
export type StudentsBoard = z.infer<typeof studentsBoardSchema>;
export type StudentCounts = z.infer<typeof studentCountsSchema>;
export type RouteGroup = (typeof routeGroups)[number];
export type JourneyStage = (typeof journeyStages)[number];
