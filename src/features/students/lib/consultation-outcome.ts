import { z } from "zod";
import { consultationTimes } from "@/features/consultations/types";
import { dateSchema } from "../types/student";
import { addDays } from "./student-workflow";

// Consultation outcome rules (feature doc 02.7): the one source the Record outcome sheet and the
// Server Actions share. Client-safe.

export const consultationResults = ["completed", "no_show", "moved"] as const;
export const consultationOutcomes = [
  "ready_for_plan",
  "needs_help_choosing",
  "not_now",
  "not_eligible",
] as const;
export type ConsultationResult = (typeof consultationResults)[number];
export type ConsultationOutcome = (typeof consultationOutcomes)[number];

/** The outcome that needs Program interest (a route). */
export const ROUTE_REQUIRED: ConsultationOutcome = "ready_for_plan";
export const NOTES_MAX = 2000;

export type NextActionKey = "writePlan" | "followUpCall" | "checkBack" | "rebook";

/** Stored text is English, like Set next action; the UI labels it by key. */
export const nextActionText: Record<NextActionKey, string> = {
  writePlan: "Write your plan",
  followUpCall: "Follow-up call",
  checkBack: "Check back",
  rebook: "Rebook consultation",
};

/**
 * The next-action table. `null`: cleared (no next action); "unchanged": the journey's next action
 * is not touched.
 */
export function nextActionFor(
  result: ConsultationResult,
  outcome: ConsultationOutcome | null,
): { key: NextActionKey; days: number } | null | "unchanged" {
  if (result === "moved") return "unchanged";
  if (result === "no_show") return { key: "rebook", days: 1 };
  switch (outcome) {
    case "ready_for_plan":
      return { key: "writePlan", days: 2 };
    case "needs_help_choosing":
      return { key: "followUpCall", days: 3 };
    case "not_now":
      return { key: "checkBack", days: 30 };
    default:
      return null;
  }
}

/** The due date for a next action saved on Yangon day `today`. */
export const nextActionDue = (today: string, days: number) => addDays(today, days);

const firstHour = Number(consultationTimes[0].slice(0, 2));
const lastHour = Number(consultationTimes[consultationTimes.length - 1].slice(0, 2));

const id = z.uuid();
const studentId = z.number().int().positive().max(2147483647);
const instant = z.iso.datetime({ offset: true });
// Consultation hours, whole Yangon hours 09-20 (the Consultations grid).
const hour = z.number().int().min(firstHour).max(lastHour);
/** Trimmed; blank is null; at most 2000 characters after trimming. */
const notes = z
  .string()
  .trim()
  .max(NOTES_MAX, "notesTooLong")
  .nullish()
  .transform((value) => value || null);
const routeId = z
  .string()
  .trim()
  .max(100)
  .nullish()
  .transform((value) => value || null);

const completedFields = {
  outcome: z.enum(consultationOutcomes),
  routeId,
  notes,
};
const routeRule = (value: { outcome: ConsultationOutcome; routeId: string | null }) =>
  value.outcome !== ROUTE_REQUIRED || value.routeId !== null;
const routeIssue = { path: ["routeId"], message: "routeRequired" };

const booking = { studentId, bookingId: id, expectedStartsAt: instant };
/** 19.1: Notify the student (push) on Completed / No-show; unticked by default. */
const notifyStudent = z.boolean().default(false);

/** Moved, and the step 2 Reschedule button: a new Yangon day and hour for an open booking. */
export const rescheduleInputSchema = z.strictObject({ ...booking, date: dateSchema, hour });

/** Record outcome on a booked call: Completed, No-show or Moved. */
export const recordOutcomeInputSchema = z.discriminatedUnion("result", [
  z
    // date + hour: when the call really happened (Yangon); it replaces the booked time.
    .strictObject({ ...booking, result: z.literal("completed"), ...completedFields, date: dateSchema.optional(), hour: hour.optional(), notifyStudent })
    .refine(routeRule, routeIssue)
    .refine((value) => (value.date === undefined) === (value.hour === undefined), { path: ["date"], message: "dateRequired" }),
  z.strictObject({ ...booking, result: z.literal("no_show"), notes, notifyStudent }),
  rescheduleInputSchema.extend({ result: z.literal("moved") }),
]);

/** Change outcome (View notes): a new Completed row on the completed booking. */
export const changeOutcomeInputSchema = z
  .strictObject({ studentId, bookingId: id, ...completedFields })
  .refine(routeRule, routeIssue);

/** Walk-in (no open or completed booking): creates the completed booking (04.1 rules) and the outcome. */
export const walkInInputSchema = z
  .strictObject({
    studentId,
    date: dateSchema,
    hour,
    mode: z.enum(["office", "online"]),
    ...completedFields,
  })
  .refine(routeRule, routeIssue);

export type RecordOutcomeInput = z.input<typeof recordOutcomeInputSchema>;
export type ChangeOutcomeInput = z.input<typeof changeOutcomeInputSchema>;
export type RescheduleInput = z.input<typeof rescheduleInputSchema>;
export type WalkInInput = z.input<typeof walkInInputSchema>;

/**
 * `next`: the next action this save wrote (`null` = cleared). `kept`: the next action was left as it
 * was (Moved, or a plan was already sent: toast "Outcome updated").
 */
export type OutcomeSuccess = {
  ok: true;
  next: { key: NextActionKey; due: string } | null;
  kept: boolean;
};

/**
 * BOOKING_CHANGED: the booking moved, closed or was replaced since the sheet opened (refetch).
 * NOT_STARTED: Completed/No-show before the start time. SLOT_TAKEN / BLOCKED: reschedule target.
 * NO_JOURNEY / OPEN_BOOKING / ALREADY_DONE: walk-in, as 04.1. ROUTE_UNAVAILABLE: the route is not active.
 */
export type OutcomeErrorCode =
  | "FORBIDDEN"
  | "INVALID"
  | "NOT_FOUND"
  | "NOT_STARTED"
  | "BOOKING_CHANGED"
  | "SLOT_TAKEN"
  | "BLOCKED"
  | "ROUTE_UNAVAILABLE"
  | "NO_JOURNEY"
  | "OPEN_BOOKING"
  | "ALREADY_DONE"
  /** 09.0: an interview-practice booking is cancelled and rebooked by the student, not moved. */
  | "PRACTICE_NOT_RESCHEDULABLE"
  /** 16.1: the student's account is closed (a move or walk-in; a past booking's outcome still records). */
  | "STUDENT_DEACTIVATED";

export type OutcomeResult = OutcomeSuccess | { ok: false; code: OutcomeErrorCode };

export type OutcomeTarget =
  | { kind: "booking"; bookingId: string; startsAt: string; open: boolean }
  | { kind: "walkIn" };

/**
 * The booking Record outcome opens on, or null when it is hidden. "header" (doc "Header Record
 * outcome"): the started open booking; none while it hasn't started; else the completed booking
 * without an outcome; else a walk-in when there is neither. "banner": the banner's button, where a
 * completed booking without an outcome wins over a later open one (detail-banner order).
 */
export function recordOutcomeTarget(
  detail: {
    journey: object | null;
    openBooking: { id: string; startsAt: string } | null;
    lastCompleted: { bookingId: string; startsAt: string } | null;
    latestOutcome: object | null;
  },
  now: Date | number,
  source: "header" | "banner",
): OutcomeTarget | null {
  const { journey, openBooking: open, lastCompleted: done, latestOutcome } = detail;
  if (!journey) return null;
  const completed: OutcomeTarget | null =
    done && !latestOutcome ? { kind: "booking", bookingId: done.bookingId, startsAt: done.startsAt, open: false } : null;
  const started: OutcomeTarget | null =
    open ? { kind: "booking", bookingId: open.id, startsAt: open.startsAt, open: true } : null;
  if (source === "banner") return completed ?? started;
  if (open) return started;
  if (done) return completed;
  return { kind: "walkIn" };
}

/** Whole Yangon consultation hours (09-20), the Consultations grid. */
export const consultationHours = consultationTimes.map((time) => Number(time.slice(0, 2)));

/** A Yangon day and whole hour as an ISO instant (Yangon is UTC+06:30 all year). */
export const yangonInstant = (date: string, hour: number) =>
  new Date(`${date}T${String(hour).padStart(2, "0")}:00:00+06:30`).toISOString();

export type SlotError = "offGrid" | "past" | "same";

/**
 * Reschedule slot rules shared by the picker and the server: a valid day at a whole consultation
 * hour, in the future, and not the booking's current time. Taken and blocked are server checks.
 */
export function rescheduleSlotError(
  slot: { date: string; hour: number },
  currentStartsAt: string,
  now: Date | number,
): SlotError | null {
  if (!dateSchema.safeParse(slot.date).success || !consultationHours.includes(slot.hour)) return "offGrid";
  const at = Date.parse(yangonInstant(slot.date, slot.hour));
  if (at <= +now) return "past";
  if (at === Date.parse(currentStartsAt)) return "same";
  return null;
}

/** What the Record outcome sheet's Next card shows (the sheet words each kind). */
export type NextPreview =
  | { kind: "pick" }
  | { kind: "kept" }
  | { kind: "cleared" }
  | { kind: "action"; key: NextActionKey; due: string };

/** The Next card for a result and outcome on Yangon day `today`; null when nothing is shown (Moved). */
export function nextPreview(
  result: ConsultationResult,
  outcome: ConsultationOutcome | null,
  planSent: boolean,
  today: string,
): NextPreview | null {
  if (result === "moved") return null;
  if (result === "completed" && !outcome) return { kind: "pick" };
  if (planSent) return { kind: "kept" };
  const rule = nextActionFor(result, outcome);
  if (rule === "unchanged") return null;
  if (rule === null) return { kind: "cleared" };
  return { kind: "action", key: rule.key, due: nextActionDue(today, rule.days) };
}

/** The Server Action call the sheet's form makes: which action and its input. */
export type OutcomeCall =
  | { action: "walkIn"; input: WalkInInput }
  | { action: "change"; input: ChangeOutcomeInput }
  | { action: "record"; input: RecordOutcomeInput };

export function buildOutcomeCall(form: {
  studentId: number;
  target: OutcomeTarget;
  change: boolean;
  result: ConsultationResult;
  outcome: ConsultationOutcome;
  routeId: string;
  notes: string;
  walk: { date: string; hour: number; mode: "office" | "online" };
  move: { date: string; hour: number };
  /** Completed on an open booking: the date and hour the call happened. */
  callAt?: { date: string; hour: number };
  /** Notify the student tickbox (a booked call's completed or no-show result; never Change outcome or walk-in). */
  notifyStudent?: boolean;
}): OutcomeCall {
  const { studentId, target, outcome } = form;
  const routeId = form.routeId || undefined;
  const notes = form.notes.trim() || undefined;
  const notifyStudent = form.notifyStudent === true;
  if (target.kind === "walkIn")
    return { action: "walkIn", input: { studentId, ...form.walk, outcome, routeId, notes } };
  if (form.change)
    return { action: "change", input: { studentId, bookingId: target.bookingId, outcome, routeId, notes } };
  const booking = { studentId, bookingId: target.bookingId, expectedStartsAt: target.startsAt };
  if (form.result === "no_show")
    return { action: "record", input: { ...booking, result: "no_show", notes, notifyStudent } };
  if (form.result === "moved")
    return { action: "record", input: { ...booking, result: "moved", ...form.move } };
  return { action: "record", input: { ...booking, result: "completed", outcome, routeId, notes, notifyStudent, ...(target.open ? form.callAt : undefined) } };
}

/** The Yangon day (YYYY-MM-DD) and whole hour of an instant (Yangon is UTC+06:30). */
export function yangonParts(iso: string) {
  const at = new Date(Date.parse(iso) + 6.5 * 3_600_000);
  return { date: at.toISOString().slice(0, 10), hour: at.getUTCHours() };
}
