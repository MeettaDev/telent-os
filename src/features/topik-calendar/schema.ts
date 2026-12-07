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
