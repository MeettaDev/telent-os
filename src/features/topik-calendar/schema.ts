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

/** 09.5 Delete: only a session no registration ever named; expectedVersion guards a just-edited row. */
export const deleteTopikSessionInputSchema = z.strictObject({
  id: z.uuid(),
  expectedVersion: z.number().int().min(1).max(2147483647),
});
export type DeleteTopikSessionInput = z.input<typeof deleteTopikSessionInputSchema>;

export const topikActionErrors = [
  "INVALID",
  "NOT_FOUND",
  "STALE_VERSION",
  "DUPLICATE_TEST_DATE",
  "DATES_LOCKED",
  // 09.5 delete: a registration ever named the session; STALE: the lock wait ran out.
  "IN_USE",
  "STALE",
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
  IN_USE: "inUse",
  STALE: "tryAgain",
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
    /** 36.2: the Register step id the TOPIK page read (registerSlip.stepId); the calendar dialog omits it. */
    expectedStepId: z.uuid().transform((id) => id.toLowerCase()).optional(),
    /** 36.2: the optional registration slip, staged on topik:register (1..5 distinct files); needs expectedStepId. */
    files: z
      .array(z.uuid().transform((id) => id.toLowerCase()))
      .min(1)
      .max(5)
      .refine((fs) => new Set(fs).size === fs.length)
      .optional(),
  })
  .refine((v) => v.level !== null || v.totalScore === null, { path: ["totalScore"], message: "totalScore needs a level" })
  .refine((v) => !v.files || v.expectedStepId !== undefined, { path: ["expectedStepId"], message: "a slip needs expectedStepId" });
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
  // 36.2: a slip file that is not this staff member's upload on topik:register.
  "FILE_NOT_OWNED",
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
  /** Yangon today ≥ the session's test date (Q37). */
  resultOpen: z.boolean(),
  /** The certificate is submitted or approved (current cycle): Enter result disabled. */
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

// --- 09.5 past exams ------------------------------------------------------------------------------
// Staff-entered history (feature doc 09 "09.5"): one source for the dialog and the Server Actions;
// the SQL CHECKs on topik_past_exams back it. Issue messages are keys under
// `topikCalendar.pastExams.errors.*`.

export type PastExamFieldErrorKey = "examName" | "testDate" | "futureDate" | "student" | "totalRange";

const lowerUuid = z.uuid().transform((id) => id.toLowerCase());

/** savePastExam: create (no id) or edit (id + expectedVersion). fileId null = no file / remove it. */
export const savePastExamInputSchema = z
  .strictObject({
    id: lowerUuid.optional(),
    expectedVersion: z.number().int().min(1).max(2147483647).optional(),
    studentId: z.number().nullish(),
    examLabel: z.string().nullish(),
    testDate: z.string().nullish(),
    level: level.nullable(),
    // Checked below so a bad number (NaN from the field) reads "totalRange".
    totalScore: z.unknown(),
    fileId: lowerUuid.nullable(),
  })
  .transform((input, ctx) => {
    const issue = (path: string, message: PastExamFieldErrorKey) => ctx.addIssue({ code: "custom", path: [path], message });
    const examLabel = input.examLabel?.trim() ?? "";
    const { testDate, studentId: student } = input;
    const total = input.totalScore ?? null;
    if (examLabel.length < 1 || examLabel.length > 80) issue("examLabel", "examName");
    if (!testDate || !isDate(testDate) || testDate < "1997-01-01") issue("testDate", "testDate");
    else if (testDate > yangonToday()) issue("testDate", "futureDate");
    if (!student || !studentId.safeParse(student).success) issue("studentId", "student");
    const totalOk = totalScore.safeParse(total);
    if (total !== null && !totalOk.success) issue("totalScore", "totalRange");
    if ((input.id === undefined) !== (input.expectedVersion === undefined))
      ctx.addIssue({ code: "custom", path: ["id"], message: "id and expectedVersion go together" });
    if (ctx.issues.length > 0 || !testDate || !student) return z.NEVER;
    return {
      ...(input.id === undefined ? {} : { id: input.id, expectedVersion: input.expectedVersion }),
      studentId: student,
      examLabel,
      testDate,
      level: input.level,
      totalScore: totalOk.success ? totalOk.data : null,
      fileId: input.fileId,
    };
  });
export type SavePastExamInput = z.input<typeof savePastExamInputSchema>;
/** The dialog's check: the same rules as the action. */
export const pastExamFormSchema = savePastExamInputSchema;
export type PastExamFields = z.output<typeof savePastExamInputSchema>;

export const createPastExamUploadInputSchema = z.strictObject({
  studentId,
  name: z.string().trim().min(1).max(200),
  mimeType: z.string().toLowerCase(),
  sizeBytes: z.number().int().positive(),
});
export type CreatePastExamUploadInput = z.input<typeof createPastExamUploadInputSchema>;

export const pastExamIdInputSchema = z.strictObject({ id: lowerUuid });
export type PastExamIdInput = z.input<typeof pastExamIdInputSchema>;

export const pastExamErrors = [
  "INVALID",
  "NOT_FOUND",
  "STALE_VERSION",
  "UNSUPPORTED_TYPE",
  "FILE_TOO_LARGE",
  "UPLOAD_MISMATCH",
  "TOO_MANY_PENDING",
  "UNAVAILABLE",
] as const;
export type PastExamError = (typeof pastExamErrors)[number];

/** The dictionary key (`topikCalendar.pastExams.errors.<key>`) of an action error. */
export const pastExamErrorKey: Record<PastExamError, string> = {
  INVALID: "invalid",
  NOT_FOUND: "notFound",
  STALE_VERSION: "stale",
  UNSUPPORTED_TYPE: "unsupportedType",
  FILE_TOO_LARGE: "fileTooLarge",
  UPLOAD_MISMATCH: "uploadAgain",
  TOO_MANY_PENDING: "tooManyPending",
  UNAVAILABLE: "failed",
};

export type CreatePastExamUploadResult =
  | {
      ok: true;
      fileId: string;
      upload: { url: string; method: "PUT"; headers: { "content-type": string }; expiresAt: string };
    }
  | { ok: false; error: Extract<PastExamError, "INVALID" | "NOT_FOUND" | "UNSUPPORTED_TYPE" | "FILE_TOO_LARGE" | "TOO_MANY_PENDING" | "UNAVAILABLE"> };
/** replayed: the file was already on an exam this staff member created (a double Save). */
export type SavePastExamResult =
  | { ok: true; id: string; replayed: boolean }
  | { ok: false; error: Extract<PastExamError, "INVALID" | "NOT_FOUND" | "STALE_VERSION" | "UPLOAD_MISMATCH" | "UNAVAILABLE"> };
export type DeletePastExamResult =
  | { ok: true }
  | { ok: false; error: Extract<PastExamError, "INVALID" | "NOT_FOUND" | "STALE_VERSION"> };
export type PastExamFileLinkResult =
  | { ok: true; url: string; expiresAt: string }
  | { ok: false; error: Extract<PastExamError, "INVALID" | "NOT_FOUND" | "UNAVAILABLE"> };

/** One row of GET /api/topik-sessions/past-exams. Never carries the storage key. */
export const pastExamRowSchema = z.object({
  id: z.string(),
  studentId: z.number().int(),
  name: z.string(),
  /** false: a deactivated student (name shown without a link). */
  studentActive: z.boolean(),
  examLabel: z.string(),
  testDate: z.string(),
  level: z.number().int().nullable(),
  totalScore: z.number().int().nullable(),
  /** file.id goes back as fileId on Edit to keep the file. */
  file: z.object({ id: z.string(), name: z.string(), mimeType: z.string() }).nullable(),
  addedBy: z.object({ name: z.string() }),
  createdAt: z.string(),
  version: z.number().int(),
});
export type PastExamRow = z.infer<typeof pastExamRowSchema>;
export const pastExamListSchema = z.object({
  rows: z.array(pastExamRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type PastExamList = z.infer<typeof pastExamListSchema>;

/** One past exam on the Long-term goals card (top-level `pastExams`). url: signed 5 min; null = unavailable. */
export const longTermPastExamSchema = z.object({
  id: z.string(),
  examLabel: z.string(),
  testDate: z.string(),
  level: z.number().int().nullable(),
  totalScore: z.number().int().nullable(),
  file: z.object({ name: z.string(), url: z.string().nullable() }).nullable(),
});
export type LongTermPastExam = z.infer<typeof longTermPastExamSchema>;
