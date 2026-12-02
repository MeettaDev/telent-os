import { z } from "zod";
import {
  bookingModeSchema,
  consultationTimes,
} from "@/features/consultations/types";
import { yangonToday } from "../lib/student-workflow";
import { journeyStages, studentListRowSchema } from "./list";
import { APP_SIGNUP, cameInByChannels, heardFromOptions } from "./create";
import { confirmationMethods, planStatuses } from "./plan";
import { actorSchema, contactPeople, dateSchema } from "./student";

// Student detail contract (feature doc 02.3). Client-safe: the dialog validates with the same
// input schema; the Server Action re-parses everything. Issue messages are i18n keys.

export const studentJourneySchema = z.object({
  id: z.string(),
  stage: z.enum(journeyStages),
  customAction: z.string().nullable(),
  nextCheck: dateSchema.nullable(),
  turn: actorSchema,
  owner: z.object({ id: z.number().int(), name: z.string() }).nullable(),
  contactChannel: z.string().nullable(),
  revision: z.number().int(),
  // 02.6 intake, edited with updateIntake. Null when not given (always for an app sign-up).
  phone: z.string().nullable(),
  contactPerson: z.enum(contactPeople).nullable(),
  cameInBy: z.enum(cameInByChannels).nullable(),
  heardFrom: z.enum(heardFromOptions).nullable(),
});

/** 02.6: one contact-history entry (staff only; never in a student response). */
export const contactEntrySchema = z.object({
  id: z.string(),
  channel: z.enum(cameInByChannels),
  note: z.string().nullable(),
  recordedAt: z.iso.datetime(),
  recordedByName: z.string(),
});

/** Latest onboarding submission as raw app codes; the UI labels them. Empty answers are null. */
export const studentOnboardingSchema = z.object({
  submittedAt: z.iso.datetime(),
  goal: z.string(),
  timing: z.string(),
  education: z.string(),
  fields: z.array(z.string()),
  korean: z.string(),
  english: z.string().nullable(),
  passport: z.string(),
  birthYear: z.number().int().nullable(),
  phone: z.string().nullable(),
  contactBy: z.string().nullable(),
});

/** The UI names the route from `routeId` (admin dictionary). */
export const savedUniversitySchema = z.object({
  universityId: z.string(),
  universityName: z.string(),
  routeId: z.string().nullable(),
});

/** 02.5: the active journey's scheduled or delayed booking. `date`/`time` are Yangon wall time. */
export const detailOpenBookingSchema = z.object({
  id: z.string(),
  startsAt: z.iso.datetime(),
  date: dateSchema,
  time: z.string().regex(/^\d{2}:\d{2}$/),
  mode: bookingModeSchema,
  status: z.enum(["scheduled", "delayed"]),
});

/** 02.5: the journey's latest completed booking (Record consultation saves one too). */
export const detailLastCompletedSchema = z.object({
  completedAt: z.iso.datetime(),
  completedByName: z.string().nullable(),
});

/** 02.5: the journey's latest no-show or cancelled booking; `date` is its Yangon day. */
export const detailLastClosedSchema = z.object({
  status: z.enum(["no_show", "cancelled"]),
  date: dateSchema,
});

/**
 * 02.5: the journey's plan once sent (never a draft). Text is the stored snapshot, shown as is
 * (the plan page shows the same strings); `start` is the plan's schedule text.
 */
export const detailPlanSchema = z.object({
  version: z.number().int(),
  status: z.enum(planStatuses).exclude(["draft"]),
  university: z.string(),
  program: z.string(),
  start: z.string(),
  topik: z.string(),
  confirmedAt: z.iso.datetime().nullable(),
  confirmationMethod: z.enum(confirmationMethods).nullable(),
});

/** GET /api/students/[id] */
export const studentDetailSchema = studentListRowSchema
  .pick({
    id: true,
    name: true,
    email: true,
    image: true,
    signUp: true,
    onboardingDone: true,
    consultationDone: true,
  })
  .extend({
    journey: studentJourneySchema.nullable(),
    onboarding: studentOnboardingSchema.nullable(),
    savedUniversities: z.array(savedUniversitySchema),
    // 04.1: Yangon day of the active journey's scheduled or delayed booking, else null
    // (Record consultation is disabled and links to /consultations?day=<date>).
    openBookingDate: dateSchema.nullable(),
    // 02.5 layout. All null/false when there is no active journey.
    openBooking: detailOpenBookingSchema.nullable(),
    lastCompleted: detailLastCompletedSchema.nullable(),
    lastClosed: detailLastClosedSchema.nullable(),
    plan: detailPlanSchema.nullable(),
    // Any pending change request on the journey: the Change requests tile's rule.
    changePending: z.boolean(),
    // Staff-created students: who added them and when (users.createdAt); else null.
    addedBy: z.object({ name: z.string(), at: z.iso.datetime() }).nullable(),
    // 02.6: newest first. firstChannel is "app_signup" for a self-signed-up student (always, even
    // after staff record contacts); else the oldest entry's channel, null when there is none.
    contacts: z.array(contactEntrySchema),
    firstChannel: z.enum([...cameInByChannels, APP_SIGNUP]).nullable(),
  });

export const setNextActionInputSchema = z
  .object({
    studentId: z.number().int().positive(),
    journeyId: z.string().min(1).max(64),
    // Blank means none.
    customAction: z
      .string()
      .trim()
      .max(200)
      .nullish()
      .transform((value) => value || null),
    nextCheck: dateSchema
      .refine((date) => date >= yangonToday(), "pastDueDate")
      .nullish()
      .transform((value) => value ?? null),
    turn: actorSchema,
    // Omitted or null: no owner. The dialog sends the full state.
    ownerId: z
      .number()
      .int()
      .positive()
      .nullish()
      .transform((value) => value ?? null),
    expectedRevision: z.number().int().min(0),
  })
  .refine((value) => value.turn !== "meetta" || value.ownerId !== null, {
    path: ["ownerId"],
    message: "ownerRequired",
  });

export type StudentJourney = z.infer<typeof studentJourneySchema>;
export type StudentOnboarding = z.infer<typeof studentOnboardingSchema>;
export type SavedUniversity = z.infer<typeof savedUniversitySchema>;
export type ContactEntry = z.infer<typeof contactEntrySchema>;
export type StudentDetail = z.infer<typeof studentDetailSchema>;
export type SetNextActionInput = z.input<typeof setNextActionInputSchema>;

/** STALE: someone changed the journey since it was read; reload and try again. */
export type SetNextActionResult =
  | { ok: true }
  | { ok: false; code: "STALE" | "INVALID" | "NOT_FOUND" | "FORBIDDEN" };

/**
 * recordConsultation (04.1): a walk-in consultation that already happened, as a completed booking.
 * The server refuses a Yangon date+hour in the future (INVALID).
 */
export const recordConsultationInputSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  date: dateSchema,
  // The Consultations grid hours (09-20), so the record always shows on that page.
  hour: z
    .number()
    .int()
    .min(Number(consultationTimes[0].slice(0, 2)))
    .max(Number(consultationTimes[consultationTimes.length - 1].slice(0, 2))),
  mode: z.enum(["office", "online"]),
});

export type RecordConsultationInput = z.input<typeof recordConsultationInputSchema>;
export type RecordConsultationResult =
  | { ok: true }
  | {
      ok: false;
      code: "INVALID" | "NO_JOURNEY" | "OPEN_BOOKING" | "ALREADY_DONE" | "FORBIDDEN";
    };
