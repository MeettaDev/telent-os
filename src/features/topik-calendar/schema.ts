import { z } from "zod";
import { yangonToday } from "@/shared/checklist/status";

// TOPIK calendar rules (09.1): the one source for the dialog and the Server Actions; the 09.0 SQL
// CHECKs back it. Issue messages are error keys (`topikCalendar.errors.<key>`).

export type TopikFieldErrorKey =
  | "labelTooLong"
  | "testDateRequired"
  | "testDatePast"
  | "scoreReleaseRequired"
  | "scoreReleaseAfterTest"
  | "registrationAfterTest";

/** Trimmed text, or null when empty. */
const blankToNull = z
  .string()
  .nullish()
  .transform((value) => value?.trim() || null);

/** A real YYYY-MM-DD calendar date. */
const isDate = (value: string | null): value is string =>
  value !== null && z.iso.date().safeParse(value).success;

export const topikSessionFormSchema = z
  .object({
    label: blankToNull,
    registrationClosesOn: blankToNull,
    testDate: blankToNull,
    scoreReleaseOn: blankToNull,
  })
  .transform((input, ctx) => {
    const issue = (path: string, message: TopikFieldErrorKey) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    const { label, registrationClosesOn, testDate, scoreReleaseOn } = input;

    if (label !== null && label.length > 80) issue("label", "labelTooLong");
    if (!isDate(testDate)) issue("testDate", "testDateRequired");
    else if (testDate < yangonToday()) issue("testDate", "testDatePast");
    if (!isDate(scoreReleaseOn)) issue("scoreReleaseOn", "scoreReleaseRequired");
    else if (isDate(testDate) && scoreReleaseOn <= testDate)
      issue("scoreReleaseOn", "scoreReleaseAfterTest");
    // A malformed optional date counts as after the test date: the picker never sends one.
    if (
      registrationClosesOn !== null &&
      (!isDate(registrationClosesOn) || (isDate(testDate) && registrationClosesOn > testDate))
    )
      issue("registrationClosesOn", "registrationAfterTest");

    if (!isDate(testDate) || !isDate(scoreReleaseOn)) return z.NEVER;
    return { label, registrationClosesOn, testDate, scoreReleaseOn };
  });

/** What the dialog holds (date inputs give "" when empty). */
export type TopikSessionForm = z.input<typeof topikSessionFormSchema>;
export type TopikSessionFields = z.output<typeof topikSessionFormSchema>;

const idSchema = z.object({ id: z.uuid() });

export const updateTopikSessionInputSchema = z
  .object({
    id: z.uuid(),
    expectedVersion: z.number().int().min(1).max(2147483647),
    label: z.string().nullish(),
    registrationClosesOn: z.string().nullish(),
    testDate: z.string().nullish(),
    scoreReleaseOn: z.string().nullish(),
  })
  .transform(({ id, expectedVersion, ...fields }, ctx) => {
    const parsed = topikSessionFormSchema.safeParse(fields);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
      return z.NEVER;
    }
    return { id, expectedVersion, fields: parsed.data };
  });
export type UpdateTopikSessionInput = TopikSessionForm & { id: string; expectedVersion: number };

export const retireTopikSessionInputSchema = idSchema;
export type TopikSessionIdInput = z.input<typeof idSchema>;

export const topikActionErrors = [
  "INVALID",
  "NOT_FOUND",
  "STALE_VERSION",
  "DUPLICATE_TEST_DATE",
  "DATES_LOCKED",
] as const;
export type TopikActionError = (typeof topikActionErrors)[number];
export type TopikActionResult = { ok: true } | { ok: false; error: TopikActionError };

/** The dictionary key (`topikCalendar.errors.<key>`) of an action error. */
export const topikActionErrorKey: Record<TopikActionError, string> = {
  INVALID: "invalid",
  NOT_FOUND: "staleVersion",
  STALE_VERSION: "staleVersion",
  DUPLICATE_TEST_DATE: "duplicateTestDate",
  DATES_LOCKED: "datesLocked",
};

/** One row of GET /api/topik-sessions. */
export const topikSessionRowSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  registrationClosesOn: z.string().nullable(),
  testDate: z.string(),
  scoreReleaseOn: z.string(),
  version: z.number().int(),
  status: z.enum(["upcoming", "past", "retired"]),
  /** Active journeys whose current registration (not followed by a retake) is this session. */
  pickedBy: z.number().int(),
  /** A student ever registered for it: Edit is refused (DATES_LOCKED). */
  datesLocked: z.boolean(),
});
export type TopikSessionRow = z.infer<typeof topikSessionRowSchema>;

export const topikSessionListSchema = z.object({ rows: z.array(topikSessionRowSchema) });
export type TopikSessionList = z.infer<typeof topikSessionListSchema>;

// --- 09.4 staff TOPIK roster and results ----------------------------------------------------------

const studentId = z.number().int().positive().max(2147483647);
const level = z.number().int().min(1).max(6);
const totalScore = z.number().int().min(0).max(300);

/** Record student: registered for the session; with a level (results out) also took the test + result. */
export const recordTopikStudentInputSchema = z
  .strictObject({
    studentId,
    sessionId: z.uuid().transform((id) => id.toLowerCase()),
    level: level.nullish().transform((v) => v ?? null),
    totalScore: totalScore.nullish().transform((v) => v ?? null),
    requestId: z.uuid().transform((id) => id.toLowerCase()),
    expectedLatestId: z.uuid().nullable(),
  })
  .refine((v) => v.level !== null || v.totalScore === null, { path: ["totalScore"], message: "totalScore needs a level" });
export type RecordTopikStudentInput = z.input<typeof recordTopikStudentInputSchema>;

/** Enter result: her level (and optional total) for the current-cycle registration. */
export const recordTopikResultInputSchema = z.strictObject({
  studentId,
  level,
  totalScore: totalScore.nullish().transform((v) => v ?? null),
  requestId: z.uuid().transform((id) => id.toLowerCase()),
  expectedLatestId: z.uuid().nullable(),
});
export type RecordTopikResultInput = z.input<typeof recordTopikResultInputSchema>;

export const topikStudentErrors = [
  "INVALID",
  "NOT_FOUND",
  "STALE",
  "REQUEST_REUSED",
  "STEP_NOT_OPEN",
  "SESSION_NOT_AVAILABLE",
  "LATER_STEP_STARTED",
  "ALREADY_REGISTERED",
  "CERTIFICATE_HELD",
  "NOT_YET_OPEN",
  // 16.1: the student's account is closed (copy: errors.studentDeactivated).
  "STUDENT_DEACTIVATED",
] as const;
export type TopikStudentError = (typeof topikStudentErrors)[number];
export type TopikStudentResult =
  | { ok: true; replayed: boolean }
  | {
      ok: false;
      error: Exclude<TopikStudentError, "ALREADY_REGISTERED" | "CERTIFICATE_HELD" | "NOT_YET_OPEN">;
    }
  | { ok: false; error: "ALREADY_REGISTERED"; session: { label: string | null; testDate: string } }
  | { ok: false; error: "CERTIFICATE_HELD"; level: number | null }
  | { ok: false; error: "NOT_YET_OPEN"; opensOn: string };

/** The dictionary key of an action error: `topikCalendar.students.errors.<CODE>`. */
export const topikStudentErrorKey = (error: TopikStudentError) => `topikCalendar.students.errors.${error}` as const;

const studentSession = z.object({
  id: z.string(),
  label: z.string().nullable(),
  testDate: z.string(),
  scoreReleaseOn: z.string(),
  retired: z.boolean(),
});

/** One row of GET /api/topik-sessions/students. */
export const topikStudentRowSchema = z.object({
  studentId: z.number().int(),
  name: z.string(),
  session: studentSession,
  level: z.number().int().nullable(),
  totalScore: z.number().int().nullable(),
  /** Derived against her current target; no target → passed; null with no score. */
  result: z.enum(["passed", "below_target"]).nullable(),
  /** From the score, else the registration. Staff names are admin-only. */
  enteredBy: z.discriminatedUnion("role", [
    z.object({ role: z.literal("student") }),
    z.object({ role: z.literal("staff"), name: z.string() }),
  ]),
  recordedAt: z.string(),
  /** expectedLatestId for Enter result. */
  scoreId: z.string().nullable(),
  /** Yangon today ≥ the session's score date. */
  resultOpen: z.boolean(),
  /** The certificate is submitted or approved: Enter result hidden. */
  certificateSent: z.boolean(),
});
export type TopikStudentRow = z.infer<typeof topikStudentRowSchema>;

export const topikStudentListSchema = z.object({
  today: z.string(),
  /** The applied filter; null = All. */
  sessionId: z.string().nullable(),
  sessions: z.array(studentSession.pick({ id: true, label: true, testDate: true, retired: true })),
  rows: z.array(topikStudentRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type TopikStudentList = z.infer<typeof topikStudentListSchema>;

/** One row of GET /api/topik-sessions/students/search. */
export const topikStudentSearchRowSchema = z.object({
  studentId: z.number().int(),
  name: z.string(),
  email: z.string(),
  /** expectedLatestId for Record student (current-cycle registration). */
  registrationId: z.string().nullable(),
  blocked: z
    .discriminatedUnion("reason", [
      z.object({
        reason: z.literal("ALREADY_REGISTERED"),
        session: z.object({ label: z.string().nullable(), testDate: z.string() }),
      }),
      z.object({ reason: z.literal("CERTIFICATE_HELD"), level: z.number().int().nullable() }),
      /** Her TOPIK steps aren't open for a registration (the task or Study is still locked). */
      z.object({ reason: z.literal("NOT_OPEN") }),
    ])
    .nullable(),
});
export type TopikStudentSearchRow = z.infer<typeof topikStudentSearchRowSchema>;
export const topikStudentSearchSchema = z.object({ rows: z.array(topikStudentSearchRowSchema) });
export type TopikStudentSearch = z.infer<typeof topikStudentSearchSchema>;
