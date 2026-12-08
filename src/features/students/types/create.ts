import { z } from "zod";
import { contactChannels, contactPeople } from "./student";

// Add student, edit an unclaimed student (02.2), intake edit and contact history (02.6). Client-safe: the dialog validates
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

/** 02.6 "came in by": also every contact-history channel (student_contacts.channel). */
export const cameInByChannels = ["phone", "office", "viber", "facebook", "tiktok", "referral", "other"] as const;
export const heardFromOptions = ["tiktok", "facebook", "friend_family", "event", "other"] as const;
/** The Add student dialog's contact channels; `other` stays valid for rows written earlier. */
export const newContactChannels = ["phone", "viber", "facebook"] as const;
/** Shown as first channel for a self-signed-up student (derived, never stored). */
export const APP_SIGNUP = "app_signup";

/** Any format; trimmed, blank means none (stored as NULL, never ""). */
const phoneSchema = z
  .string()
  .trim()
  .max(40, "tooLong")
  .nullish()
  .transform((value) => value || null);
const heardFromSchema = z
  .enum(heardFromOptions)
  .nullish()
  .transform((value) => value ?? null);

export const createStudentInputSchema = z
  .object({
    ...identityShape,
    phone: phoneSchema,
    contactChannel: z.enum(newContactChannels, "required"),
    contactPerson: z.enum(contactPeople, "required"),
    cameInBy: z.enum(cameInByChannels, "required"),
    heardFrom: heardFromSchema,
    ownerId: z.number().int().positive().nullish(),
    // "Save as new student" after a name match: skips only the name match.
    overrideReason: z.string().trim().min(1, "required").max(500).nullish(),
  })
  .refine(sameEmail, mismatch);

/** Contact and intake pencil: any student with an active journey; every field may be cleared. */
export const updateIntakeInputSchema = z.object({
  studentId: z.number().int().positive().max(2147483647),
  journeyId: z.string().min(1).max(64),
  expectedRevision: z.number().int().min(0),
  phone: phoneSchema,
  contactChannel: z.enum(contactChannels).nullish().transform((value) => value ?? null),
  contactPerson: z.enum(contactPeople).nullish().transform((value) => value ?? null),
  cameInBy: z.enum(cameInByChannels).nullish().transform((value) => value ?? null),
  heardFrom: heardFromSchema,
});

/** Record contact: `requestId` is made when the card opens and kept across retries. */
export const recordContactInputSchema = z.object({
  studentId: z.number().int().positive().max(2147483647),
  channel: z.enum(cameInByChannels, "required"),
  note: z
    .string()
    .trim()
    .max(1000, "tooLong")
    .nullish()
    .transform((value) => value || null),
  requestId: z.uuid(),
});

export const updateUnclaimedStudentInputSchema = z
  .object({ studentId: z.number().int().positive(), ...identityShape })
  .refine(sameEmail, mismatch);

/** What the dialog passes (before trimming/lowercasing). */
export type CreateStudentInput = z.input<typeof createStudentInputSchema>;
export type UpdateUnclaimedStudentInput = z.input<typeof updateUnclaimedStudentInputSchema>;
export type UpdateIntakeInput = z.input<typeof updateIntakeInputSchema>;
export type RecordContactInput = z.input<typeof recordContactInputSchema>;
export type CameInBy = (typeof cameInByChannels)[number];

/**
 * The existing student a duplicate check found: no email, no note. A self-signed-up student
 * always shows channel "app_signup" and their sign-up time. A staff-added one shows their first
 * contact-history entry's time and channel (else when the row was created, and null).
 */
export type DuplicateMatch = {
  id: number;
  name: string;
  firstContactAt: string;
  channel: CameInBy | typeof APP_SIGNUP | null;
  phone: string | null;
};

/**
 * STUDENT_EXISTS: the email belongs to a student, `studentId` links to them. `signedUp` false means
 * staff already added them and they haven't signed in yet (e.g. a retry after a lost response).
 * No override ever saves past it.
 * NAME_MATCH: a student with the same name (case and repeated spaces ignored); resend the form
 * with `overrideReason` to save anyway.
 * EMAIL_IN_USE: the email belongs to a staff member (no id is ever given).
 * OWNER_UNAVAILABLE: the picked owner is deactivated or no longer staff.
 */
export type CreateStudentResult =
  | { ok: true; studentId: number }
  | { ok: false; code: "INVALID" | "EMAIL_IN_USE" | "FORBIDDEN" | "OWNER_UNAVAILABLE" }
  | { ok: false; code: "STUDENT_EXISTS"; studentId: number; signedUp: boolean; match: DuplicateMatch }
  | { ok: false; code: "NAME_MATCH"; match: DuplicateMatch };

/** STALE: the journey changed since it was read (same revision as Set next action). */
export type UpdateIntakeResult =
  | { ok: true }
  | { ok: false; code: "STALE" | "NOT_FOUND" | "INVALID" | "FORBIDDEN" | "STUDENT_DEACTIVATED" };

/** `studentName` (from the server row) is for the toast; a retried requestId is also ok. */
export type RecordContactResult =
  | { ok: true; studentName: string }
  | { ok: false; code: "NOT_FOUND" | "INVALID" | "FORBIDDEN" | "STUDENT_DEACTIVATED" };

/** CLAIMED: the student already uses the app (signed in), so name and email are theirs. */
export type UpdateUnclaimedStudentResult =
  | { ok: true }
  | { ok: false; code: "CLAIMED" | "EMAIL_IN_USE" | "NOT_FOUND" | "INVALID" | "FORBIDDEN" | "STUDENT_DEACTIVATED" };

/** GET /api/staff-options?q= → up to 10 staff (admin, super_admin) by name. */
export const staffOptionSchema = z.object({ id: z.number().int(), name: z.string() });
export const staffOptionsSchema = z.array(staffOptionSchema);
export type StaffOption = z.infer<typeof staffOptionSchema>;
