import { z } from "zod";
import { bookingModeSchema } from "@/features/consultations/types";
import { consultationOutcomes, consultationResults } from "../lib/consultation-outcome";
import { yangonToday } from "../lib/student-workflow";
import { longTermTaskKeys } from "./checklist";
import { stagesSchema } from "@/shared/checklist/status";
import { studentListRowSchema } from "./list";
import { APP_SIGNUP, cameInByChannels, heardFromOptions } from "./create";
import { confirmationMethods, planStatuses } from "./plan";
import { actorSchema, contactPeople, dateSchema } from "./student";

// Student detail contract (feature doc 02.3). Client-safe: the dialog validates with the same
// input schema; the Server Action re-parses everything. Issue messages are i18n keys.

export const studentJourneySchema = z.object({
  id: z.string(),
  /** 35.5: the effective stage key (a built-in or a staff stage). */
  stage: z.string(),
  /** 35.5: the stages the app shows (visibleStages of the active checklist; all of them without one), in order, with staff titles and icons. */
  stages: z.array(stagesSchema.element),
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

/** The UI names the route from `routeId` (admin dictionary). */
export const savedUniversitySchema = z.object({
  universityId: z.string(),
  universityName: z.string(),
  routeId: z.string().nullable(),
});

/**
 * 36.6 (staff only): her latest snapshot as stored, for the staff onboarding dialog. Raw codes ("" when
 * empty; legacy codes as stored, countryCode null on legacy rows); `id` is the dialog's baseSubmissionId.
 * Only her snapshot, never the intake phone or contact (security B2). Saved rows with no route are left
 * out; `valid` false: the pair's route is inactive or its program retired (the save would be SAVED_INVALID).
 * `writtenByStaff` ("Filled in by Meetta"): never the staff id or name.
 */
export const onboardingLatestSchema = z.object({
  id: z.string(),
  writtenByStaff: z.boolean(),
  countryCode: z.string().nullable(),
  highSchoolGraduationYear: z.number().int().nullable(),
  answers: z.object({
    edu: z.string(),
    goal: z.string(),
    field: z.array(z.string()),
    birth: z.string(),
    grade: z.string(),
    topik: z.string(),
    eng: z.string(),
    when: z.string(),
  }),
  contact: z.object({ phone: z.string(), contactBy: z.string(), passport: z.string() }),
  savedUniversities: z.array(savedUniversitySchema.extend({ routeId: z.string(), valid: z.boolean() })),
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
  // 36.6: the same snapshot as the staff onboarding dialog's prefill.
  latest: onboardingLatestSchema,
});

/** 36.6: one university the onboarding picker offers, with the routes meetta-v3 checkSavedUniversities accepts. */
export const savedUniversityOptionSchema = z.object({
  universityId: z.string(),
  universityName: z.string(),
  routeIds: z.array(z.string()).min(1),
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

/** 02.5: the journey's latest completed booking (a walk-in saves one too). 02.7 adds the booking. */
export const detailLastCompletedSchema = z.object({
  bookingId: z.string(),
  startsAt: z.iso.datetime(),
  date: dateSchema,
  time: z.string().regex(/^\d{2}:\d{2}$/),
  mode: bookingModeSchema,
  completedAt: z.iso.datetime(),
  completedByName: z.string().nullable(),
});

/** 02.7: one consultation outcome row (staff only; never in a student response). */
export const outcomeEntrySchema = z.object({
  id: z.string(),
  bookingId: z.string(),
  result: z.enum(consultationResults),
  outcome: z.enum(consultationOutcomes).nullable(),
  routeId: z.string().nullable(),
  notes: z.string().nullable(),
  // Moved only: the old and new start.
  previousStartsAt: z.iso.datetime().nullable(),
  newStartsAt: z.iso.datetime().nullable(),
  recordedAt: z.iso.datetime(),
  recordedByName: z.string(),
});

export const activityKinds = [
  "added",
  "signed_up",
  "booked",
  "completed",
  "no_show",
  "cancelled",
  "outcome",
  "plan_sent",
  "plan_confirmed",
  "plan_withdrawn",
  "owner_changed",
  "task_skipped",
  "task_skip_undone",
] as const;

/** 15.3: why a journey's owner changed (enum owner_change_reason). */
export const ownerChangeReasons = [
  "intake",
  "change_owner",
  "next_action",
  "consultation",
  "deactivation",
] as const;

/**
 * 02.7: one Activity card row, built from existing rows. `startsAt`: the booking's time (booked,
 * completed, no_show, cancelled). Outcome rows carry result/outcome/route and, for moved, old/new
 * start. Plan rows carry `version` (plan_withdrawn: the withdrawn one); plan_confirmed also `method`. 15.3 owner_changed rows carry
 * `fromName`/`toName` (null = Unassigned), `reason`, and `byName` = who changed it. 28.1 task_skipped /
 * task_skip_undone rows carry `taskKey` and `byName` = the staff member. Unused fields are null.
 */
export const activityEntrySchema = z.object({
  kind: z.enum(activityKinds),
  at: z.iso.datetime(),
  byName: z.string().nullable(),
  startsAt: z.iso.datetime().nullable(),
  result: z.enum(consultationResults).nullable(),
  outcome: z.enum(consultationOutcomes).nullable(),
  routeId: z.string().nullable(),
  previousStartsAt: z.iso.datetime().nullable(),
  newStartsAt: z.iso.datetime().nullable(),
  version: z.number().int().nullable(),
  method: z.enum(confirmationMethods).nullable(),
  fromName: z.string().nullable(),
  toName: z.string().nullable(),
  reason: z.enum(ownerChangeReasons).nullable(),
  taskKey: z.enum(longTermTaskKeys).nullable(),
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

/** 16.2: the student page's read-only banner. */
export const studentDeactivationSchema = z.object({
  at: z.iso.datetime(),
  kind: z.enum(["self", "staff"]),
  byName: z.string().nullable(),
});
export type StudentDeactivation = z.infer<typeof studentDeactivationSchema>;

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
    // 36.6: her name and the city of her app profile (null when never set); editable when signedUp and active.
    profile: z.object({ name: z.string(), city: z.string().nullable() }),
    // 36.6: an app sign-up, or a staff-created student who claimed the account.
    signedUp: z.boolean(),
    journey: studentJourneySchema.nullable(),
    onboarding: studentOnboardingSchema.nullable(),
    // 36.6: the staff onboarding dialog's university picker (the same for every student).
    savedUniversityOptions: z.array(savedUniversityOptionSchema),
    savedUniversities: z.array(savedUniversitySchema),
    // 02.5 layout. All null/false when there is no active journey.
    openBooking: detailOpenBookingSchema.nullable(),
    // 36.5 (staff only): the open interview practice (one open booking per journey, so at most one of the two).
    openPractice: detailOpenBookingSchema.nullable(),
    // 36.5: the active checklist's school-interview step and whether a practice_done record exists; null = no step.
    practice: z
      .object({
        stepStatus: z.enum(["locked", "current", "submitted", "changes_requested", "completed"]),
        done: z.boolean(),
      })
      .nullable(),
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
    // 02.7: the latest `completed` outcome row of lastCompleted's booking (step 3, banner, View notes).
    latestOutcome: outcomeEntrySchema.nullable(),
    // 02.7: every outcome row on the journey, newest first (View notes history).
    outcomes: z.array(outcomeEntrySchema),
    // 02.7: the Activity card, newest first, every row (the card shows 20, then Show all).
    activity: z.array(activityEntrySchema),
    // 16.2: null when active. "self": deleted by the student (byName null); "staff": byName is who deactivated.
    deactivation: studentDeactivationSchema.nullable(),
  });

/** 16.2: deactivateStudent / reactivateStudent input. users.id is a Postgres int4. */
export const studentAccountInputSchema = z.object({
  studentId: z.number().int().positive().max(2_147_483_647),
});
export type StudentAccountInput = z.input<typeof studentAccountInputSchema>;

/** 16.2: reactivateStudent also sends the kind the page showed; a different kind now is "changed". */
export const reactivateStudentInputSchema = studentAccountInputSchema.extend({
  expectedKind: studentDeactivationSchema.shape.kind,
});
export type ReactivateStudentInput = z.input<typeof reactivateStudentInputSchema>;

/**
 * 16.2: a signed-out or deactivated caller is redirected to /login (throws). invalid: malformed
 * input; notFound: no such student; forbidden: the caller is no longer active staff; busy: a lock
 * wait passed 5 s (try again); changed (reactivate only): the marker's kind is no longer the one
 * the page showed (reload). Already in the requested state is { ok: true }.
 */
export type DeactivateStudentResult =
  | { ok: true }
  | { ok: false; error: "invalid" | "notFound" | "forbidden" | "busy" | "changed" };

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

/** 15.3 Change owner. `ownerId` null unassigns. */
export const changeOwnerInputSchema = z.object({
  studentId: z.number().int().positive(),
  journeyId: z.string().min(1).max(64),
  expectedRevision: z.number().int().min(0),
  ownerId: z.number().int().min(1).max(2147483647).nullable(),
});

export type StudentJourney = z.infer<typeof studentJourneySchema>;
export type StudentOnboarding = z.infer<typeof studentOnboardingSchema>;
export type SavedUniversity = z.infer<typeof savedUniversitySchema>;
export type OnboardingLatest = z.infer<typeof onboardingLatestSchema>;
export type SavedUniversityOption = z.infer<typeof savedUniversityOptionSchema>;
export type ContactEntry = z.infer<typeof contactEntrySchema>;
export type OutcomeEntry = z.infer<typeof outcomeEntrySchema>;
export type ActivityEntry = z.infer<typeof activityEntrySchema>;
export type StudentDetail = z.infer<typeof studentDetailSchema>;
export type SetNextActionInput = z.input<typeof setNextActionInputSchema>;

/**
 * STALE: someone changed the journey since it was read; reload and try again.
 * OWNER_UNAVAILABLE: the picked owner is deactivated or no longer staff.
 * STUDENT_DEACTIVATED (16.1): the student's account is closed.
 */
export type SetNextActionResult =
  | { ok: true }
  | { ok: false; code: "STALE" | "INVALID" | "NOT_FOUND" | "FORBIDDEN" | "OWNER_UNAVAILABLE" | "STUDENT_DEACTIVATED" };

export type ChangeOwnerInput = z.input<typeof changeOwnerInputSchema>;
export type OwnerChangeReason = (typeof ownerChangeReasons)[number];

/**
 * 15.3, checked in this order: FORBIDDEN (no staff session), INVALID (malformed input), NOT_FOUND
 * (not this student's active journey), ok (the owner already is that person: nothing written),
 * STALE (the revision moved), OWNER_UNAVAILABLE (the new owner isn't active staff).
 */
export type ChangeOwnerResult =
  | { ok: true }
  | { ok: false; code: "FORBIDDEN" | "INVALID" | "NOT_FOUND" | "STALE" | "OWNER_UNAVAILABLE" | "STUDENT_DEACTIVATED" };
