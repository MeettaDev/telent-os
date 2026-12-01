import { z } from "zod";
import { yangonToday } from "../lib/student-workflow";
import { contactChannels, dateSchema } from "./student";

// Add student and edit an unclaimed student (feature doc 02.2). Client-safe: the dialog validates
// with the same schemas; the Server Actions re-parse everything. Issue messages are i18n keys.

/** Trimmed and lowercased; Gmail dots and "+" are kept as typed (exact match at claim). */
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "required")
  .max(254, "invalidEmail")
  .pipe(z.email("invalidEmail"));

const identityShape = {
  name: z.string().trim().min(1, "required").max(120),
  email: emailSchema,
  emailConfirm: emailSchema,
};

/** Both emails are compared after the same trim + lowercase. */
const sameEmail = <T extends { email: string; emailConfirm: string }>(value: T) =>
  value.email === value.emailConfirm;
const mismatch = { path: ["emailConfirm"], message: "emailMismatch" };

export const createStudentInputSchema = z
  .object({
    ...identityShape,
    ownerId: z.number().int().positive().nullish(),
    contactChannel: z.enum(contactChannels).nullish(),
    // Blank means none.
    customAction: z
      .string()
      .trim()
      .max(200)
      .nullish()
      .transform((value) => value || null),
    nextCheck: dateSchema
      .refine((date) => date >= yangonToday(), "pastDueDate")
      .nullish(),
  })
  .refine(sameEmail, mismatch);

export const updateUnclaimedStudentInputSchema = z
  .object({ studentId: z.number().int().positive(), ...identityShape })
  .refine(sameEmail, mismatch);

/** What the dialog passes (before trimming/lowercasing). */
export type CreateStudentInput = z.input<typeof createStudentInputSchema>;
export type UpdateUnclaimedStudentInput = z.input<typeof updateUnclaimedStudentInputSchema>;

/**
 * STUDENT_EXISTS: the email belongs to a student, `studentId` links to them. `signedUp` false means
 * staff already added them and they haven't signed in yet (e.g. a retry after a lost response).
 * EMAIL_IN_USE: the email belongs to a staff member (no id is ever given).
 */
export type CreateStudentResult =
  | { ok: true; studentId: number }
  | { ok: false; code: "INVALID" | "EMAIL_IN_USE" | "FORBIDDEN" }
  | { ok: false; code: "STUDENT_EXISTS"; studentId: number; signedUp: boolean };

/** CLAIMED: the student already uses the app (signed in), so name and email are theirs. */
export type UpdateUnclaimedStudentResult =
  | { ok: true }
  | { ok: false; code: "CLAIMED" | "EMAIL_IN_USE" | "NOT_FOUND" | "INVALID" | "FORBIDDEN" };

/** GET /api/staff-options?q= → up to 10 staff (admin, super_admin) by name. */
export const staffOptionSchema = z.object({ id: z.number().int(), name: z.string() });
export const staffOptionsSchema = z.array(staffOptionSchema);
export type StaffOption = z.infer<typeof staffOptionSchema>;
