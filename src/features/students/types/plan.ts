import { z } from "zod";

// Plan form contract (feature doc 04.2). Client-safe: the form validates with the same input
// schema; the Server Action re-parses everything. Issue messages are i18n keys.

/**
 * The student's reasons, one per line: leading bullet (• * -) stripped, lines trimmed, blank lines
 * dropped. The server stores these joined by "\n", so the preview, the row and the app match.
 */
export const whyLines = (why: string) =>
  why
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[•*-]\s*/, "").trim())
    .filter(Boolean);

// The database enum still has a legacy `changeRequested`; nothing writes it. "Change requested" is
// derived from a pending request on the current version (changePending / changeRequest).
export const planStatuses = ["draft", "sent", "confirmed"] as const;

/** route_change_requests.category (CHECK route_change_requests_content_check). */
export const changeRequestCategories = ["route", "school", "start", "finished", "other"] as const;

/** The journey's pending change request (05.4), on any version. Written by the student in the app. */
export const changeRequestSchema = z.object({
  id: z.uuid(),
  category: z.enum(changeRequestCategories),
  message: z.string(),
  // The backup the student asked to switch to (its stored label), or null.
  requestedOptionLabel: z.string().nullable(),
  sourcePlanVersion: z.number().int(),
  requestedAt: z.iso.datetime(),
  // 36.5: staff logged it for the student (route_change_requests.logged_by set); "Logged by Meetta".
  loggedBy: z.boolean(),
});

/** How a plan was confirmed (student_plans.confirmation_method). */
export const confirmationMethods = ["student_acceptance", "admin_confirmation"] as const;
export type ConfirmationMethod = (typeof confirmationMethods)[number];

/** `optionKey` is the backup's university_programs id; `label` is the stored snapshot. */
export const planBackupSchema = z.object({ optionKey: z.string(), label: z.string() });

/** The current student_plans row. Text fields are label snapshots and staff text; "" = empty. */
export const studentPlanSchema = z.object({
  version: z.number().int(),
  status: z.enum(planStatuses),
  sentAt: z.iso.datetime().nullable(),
  university: z.string(),
  program: z.string(),
  schedule: z.string(),
  topik: z.string(),
  why: z.string(),
  backup: z.string(),
  switchIf: z.string(),
  note: z.string(),
  routeId: z.string().nullable(),
  universityProgramId: z.string().nullable(),
  visaId: z.string().nullable(),
  backups: z.array(planBackupSchema),
  // Set together once the plan is confirmed (05.1): in the app, or by staff for a student who agreed in person.
  confirmedAt: z.iso.datetime().nullable(),
  confirmedByName: z.string().nullable(),
  confirmationMethod: z.enum(confirmationMethods).nullable(),
});

/**
 * Active routes; non-retired programs on them (`label` is exactly what a send stores as
 * `program`, and "<universityName> · <label>" as a backup label); active visas.
 */
export const planOptionsSchema = z.object({
  routes: z.array(z.object({ id: z.string(), code: z.string(), labelKey: z.string() })),
  programs: z.array(
    z.object({
      id: z.string(),
      routeId: z.string(),
      universityName: z.string(),
      programName: z.string(),
      track: z.string().nullable(),
      label: z.string(),
      visaId: z.string().nullable(),
    }),
  ),
  visas: z.array(z.object({ id: z.string(), code: z.string(), labelKey: z.string() })),
});

/** GET /api/students/[id]/plan */
export const planPageSchema = z.object({
  student: z.object({ id: z.number().int(), name: z.string(), journeyId: z.string().nullable() }),
  plan: studentPlanSchema.nullable(),
  consultationDone: z.boolean(),
  // The journey owner's name, else the plan sender's, else null.
  counselorName: z.string().nullable(),
  // From the latest onboarding's first saved university (on an active route): the route, plus its
  // program and that program's visa only when the university has exactly one live program there.
  // 02.7: the latest Completed outcome's route (while active) wins; program and visa stay only on the same route.
  prefill: z
    .object({
      routeId: z.string(),
      universityProgramId: z.string().nullable(),
      visaId: z.string().nullable(),
    })
    .nullable(),
  options: planOptionsSchema,
  // A change request is pending on the current plan version: Confirm for student is refused until staff resolve it.
  changePending: z.boolean(),
  // The journey's pending request on any version, for the box above the form (decline is always possible).
  // A request left on an older version has changePending false (Confirm is allowed) but still shows here.
  changeRequest: changeRequestSchema.nullable(),
});

const id = z.string().trim().min(1).max(100);
const required = (max: number) => z.string().trim().min(1, "required").max(max);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value ?? "");

export const sendPlanInputSchema = z
  .strictObject({
    studentId: z.number().int().positive().max(2147483647),
    journeyId: id,
    // null for the first send; the shown plan's version after that.
    expectedPlanVersion: z.number().int().positive().nullable(),
    routeId: id,
    universityProgramId: id,
    visaId: id,
    schedule: required(100),
    topik: required(100),
    // One reason per line, stored normalised (whyLines).
    why: z
      .string()
      .max(2000)
      .transform((why) => whyLines(why).join("\n"))
      .pipe(z.string().min(1, "required")),
    backupProgramIds: z.array(id).max(2),
    switchIf: optional(1000),
    note: optional(2000),
    // true only from "Prepare replacement" on a confirmed plan (05.4); a plain send needs a sent plan.
    replace: z.boolean(),
  })
  .refine((value) => !value.replace || value.expectedPlanVersion !== null, { path: ["replace"] })
  .refine(
    (value) =>
      new Set([value.universityProgramId, ...value.backupProgramIds]).size ===
      value.backupProgramIds.length + 1,
    { path: ["backupProgramIds"], message: "backupDuplicate" },
  );

export type PlanBackup = z.infer<typeof planBackupSchema>;
export type StudentPlanRow = z.infer<typeof studentPlanSchema>;
export type PlanOptions = z.infer<typeof planOptionsSchema>;
export type PlanPage = z.infer<typeof planPageSchema>;
export type SendPlanInput = z.input<typeof sendPlanInputSchema>;

/**
 * NO_CONSULTATION: no completed booking on the journey. PROGRAM_UNAVAILABLE: the program or a
 * backup is retired, off the chosen route, or the route is inactive. STALE_PLAN: someone sent
 * since it was read (reload, keep the form). PLAN_CONFIRMED: a plain send (replace false) found
 * the plan confirmed; reload, keep the form. A replacement (replace true, 05.4) needs a confirmed
 * plan, makes it sent at N+1 and approves a pending change request. INVALID: bad input, not the student's active journey, or the visa
 * is unknown or inactive. FAILED: the server could not finish (try again).
 */
export type SendPlanResult =
  | { ok: true; version: number }
  | {
      ok: false;
      code:
        | "INVALID"
        | "NO_CONSULTATION"
        | "PROGRAM_UNAVAILABLE"
        | "STALE_PLAN"
        | "PLAN_CONFIRMED"
        | "FORBIDDEN"
        | "FAILED"
        | "STUDENT_DEACTIVATED";
    };

/**
 * Why a confirmation was refused (05.1), shared by the app's endpoint and staff Confirm for student.
 * NOT_FOUND: no such active journey for this student. STALE_PLAN: a newer version was sent
 * (reload). PLAN_NOT_SENT: the plan isn't sent (or is already confirmed). CHANGE_PENDING: a change
 * request is open on this version; decline it or send a replacement first. BOOKING_INCOMPLETE: the
 * plan's consultation isn't completed. OFFERING_UNAVAILABLE: the program is retired or off its
 * route, the route or the plan's visa is inactive, or the program has a different visa set.
 * TEMPLATE_INVALID (35.5): the published tree or its stage list fails validation.
 */
export const confirmCodes = [
  "NOT_FOUND",
  "STALE_PLAN",
  "PLAN_NOT_SENT",
  "CHANGE_PENDING",
  "BOOKING_INCOMPLETE",
  "OFFERING_UNAVAILABLE",
  "TEMPLATE_INVALID",
] as const;
export type ConfirmCode = (typeof confirmCodes)[number];

/** Staff Confirm for student (05.1): the shown journey and plan version, and the required "Student agreed in person" tick. */
export const confirmForStudentInputSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  journeyId: z.string().min(1).max(100),
  expectedPlanVersion: z.number().int().positive().max(2147483647),
  agreedInPerson: z.literal(true),
});
export type ConfirmForStudentInput = z.input<typeof confirmForStudentInputSchema>;

/** Retrying a confirmed version returns the same checklist. FAILED: the server could not finish (try again). */
export type ConfirmForStudentResult =
  | { ok: true; checklistId: string; planVersion: number; templateRevision: number }
  | { ok: false; code: ConfirmCode | "FORBIDDEN" | "INVALID" | "FAILED" | "STUDENT_DEACTIVATED" };

/** Decline the pending change request (05.4). The message is shown to the student in the app. */
export const declineChangeRequestInputSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  requestId: z.uuid(),
  messageToStudent: z
    .string()
    .trim()
    .min(1, "required")
    .max(500)
    .refine((m) => !m.includes("\u0000"), "invalid"),
  /** 19.1: Notify the student (push); unticked by default. */
  notifyStudent: z.boolean().default(false),
});
export type DeclineChangeRequestInput = z.input<typeof declineChangeRequestInputSchema>;

/**
 * NOT_FOUND: no such request on the student's active journey. ALREADY_RESOLVED: it is no longer
 * pending (declined already, or a replacement approved it); reload. FAILED: try again.
 */
export type DeclineChangeRequestResult =
  | { ok: true }
  | { ok: false; code: "FORBIDDEN" | "INVALID" | "NOT_FOUND" | "ALREADY_RESOLVED" | "FAILED" | "STUDENT_DEACTIVATED" };

/** 09.0 (10.2's Rejected → Accepted warning): withdraw a replacement plan sent over a confirmed checklist. */
export const withdrawPlanReplacementInputSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  expectedPlanVersion: z.number().int().positive(),
});
export type WithdrawPlanReplacementInput = z.input<typeof withdrawPlanReplacementInputSchema>;

/**
 * ok: the plan is the active checklist's again (status confirmed, version + 1). STALE_VERSION: the
 * plan moved since the page loaded (reload). NOT_FOUND: no replacement is out over a confirmed
 * checklist. FAILED: try again.
 */
export type WithdrawPlanReplacementResult =
  | { ok: true; version: number }
  | { ok: false; code: "FORBIDDEN" | "INVALID" | "NOT_FOUND" | "STALE_VERSION" | "FAILED" | "STUDENT_DEACTIVATED" };
