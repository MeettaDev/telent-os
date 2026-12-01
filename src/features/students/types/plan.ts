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

export const planStatuses = ["draft", "sent", "confirmed", "changeRequested"] as const;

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
  prefill: z
    .object({
      routeId: z.string(),
      universityProgramId: z.string().nullable(),
      visaId: z.string().nullable(),
    })
    .nullable(),
  options: planOptionsSchema,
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
  })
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
 * since it was read (reload, keep the form). PLAN_CONFIRMED: the student confirmed or asked
 * for a change (area 05). INVALID: bad input, not the student's active journey, or the visa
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
        | "FAILED";
    };
