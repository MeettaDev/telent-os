import { z } from "zod";
import { yangonToday } from "../lib/student-workflow";
import { journeyStages, studentListRowSchema } from "./list";
import { actorSchema, dateSchema } from "./student";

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

/** GET /api/students/[id] */
export const studentDetailSchema = studentListRowSchema
  .pick({ id: true, name: true, email: true, image: true, signUp: true })
  .extend({
    journey: studentJourneySchema.nullable(),
    onboarding: studentOnboardingSchema.nullable(),
    savedUniversities: z.array(savedUniversitySchema),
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
export type StudentDetail = z.infer<typeof studentDetailSchema>;
export type SetNextActionInput = z.input<typeof setNextActionInputSchema>;

/** STALE: someone changed the journey since it was read; reload and try again. */
export type SetNextActionResult =
  | { ok: true }
  | { ok: false; code: "STALE" | "INVALID" | "NOT_FOUND" | "FORBIDDEN" };
