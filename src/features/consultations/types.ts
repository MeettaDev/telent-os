import { z } from "zod";

// The Consultations page's response shapes (feature doc 03.4): the server layer returns these,
// client hooks parse them. Instants are ISO strings (UTC); `date` is a Yangon calendar day.

/** Hourly slot starts 09:00-20:00 Yangon (12 a day); same grid as meetta-v3 shared/consultation/slots.ts. */
export const consultationTimes = Array.from(
  { length: 12 },
  (_, index) => `${String(9 + index).padStart(2, "0")}:00`,
);

export const bookingStatusSchema = z.enum([
  "scheduled",
  "delayed",
  "completed",
  "cancelled",
  "no_show",
]);
export const bookingModeSchema = z.enum(["online", "office"]);
/** 09.0 (10 Q9): a consultation, or a school-interview practice session. */
export const bookingPurposeSchema = z.enum(["consultation", "interview_practice"]);
export const blockKindSchema = z.enum(["slot", "day", "range"]);
/** none: no grid hour blocked; part: some; full: all 12. */
export const dayBlockedSchema = z.enum(["none", "part", "full"]);

// Query params; anything else is a 400. Years 2000-2100 only (Postgres rejects year 0).
const inYearRange = (value: string) => {
  const year = Number(value.slice(0, 4));
  return year >= 2000 && year <= 2100;
};
const cancelledParam = z
  .enum(["0", "1"])
  .default("0")
  .transform((value) => value === "1");
export const monthQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .refine(inYearRange),
  cancelled: cancelledParam,
});
export const dayQuerySchema = z.object({
  date: z.iso.date().refine(inYearRange),
  cancelled: cancelledParam,
});
export type MonthQuery = z.infer<typeof monthQuerySchema>;
export type DayQuery = z.infer<typeof dayQuerySchema>;

export const consultationMonthSchema = z.object({
  month: z.string(),
  /** Only days with bookings (in the count) or active blocks, by date. */
  days: z.array(
    z.object({
      date: z.iso.date(),
      count: z.number().int(),
      blocked: dayBlockedSchema,
    }),
  ),
});

export const consultationBookingSchema = z.object({
  id: z.string(),
  studentId: z.number().int(),
  studentName: z.string(),
  mode: bookingModeSchema,
  purpose: bookingPurposeSchema,
  status: bookingStatusSchema,
  meetingLink: z.string().nullable(),
  completedAt: z.iso.datetime().nullable(),
  completedByName: z.string().nullable(),
});

export const consultationBlockSchema = z.object({
  id: z.string(),
  kind: blockKindSchema,
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  note: z.string().nullable(),
});

export const consultationDaySchema = z.object({
  date: z.iso.date(),
  /** Always the 12 grid hours, in order. */
  slots: z.array(
    z.object({
      time: z.string(),
      startsAt: z.iso.datetime(),
      bookings: z.array(consultationBookingSchema),
      block: consultationBlockSchema.nullable(),
    }),
  ),
});

export type ConsultationMonth = z.infer<typeof consultationMonthSchema>;
export type ConsultationDay = z.infer<typeof consultationDaySchema>;
export type ConsultationBooking = z.infer<typeof consultationBookingSchema>;
export type ConsultationBlock = z.infer<typeof consultationBlockSchema>;

// ---- 03.5 staff actions and the My Work tile (feature doc 03.5) ----

export const bookingActionInputSchema = z.strictObject({
  bookingId: z.uuid(),
  /** 19.1: Notify the student on Complete / No-show (push); unticked by default, ignored by Delayed. */
  notifyStudent: z.boolean().default(false),
});
/** Trimmed; empty clears the link (null). Otherwise an https URL of at most 500 characters. */
export const meetingLinkInputSchema = z.strictObject({
  bookingId: z.uuid(),
  link: z
    .string()
    .trim()
    .transform((link) => link || null)
    // startsWith: z.url also accepts "HTTPS://" and "https:a.com", which the https-only display would hide.
    .pipe(
      z
        .url({ protocol: /^https$/ })
        .startsWith("https://")
        .max(500)
        .nullable(),
    )
    .nullable(),
});
export type BookingActionInput = z.input<typeof bookingActionInputSchema>;
export type MeetingLinkInput = z.input<typeof meetingLinkInputSchema>;

export const bookingActionErrorSchema = z.enum([
  "NOT_FOUND",
  "BOOKING_CLOSED",
  "NOT_STARTED",
  "NOT_ONLINE",
  "INVALID",
  "FORBIDDEN",
  // 16.1: Delayed and the meeting link on a deactivated student's booking.
  "STUDENT_DEACTIVATED",
]);
export type BookingActionError = z.infer<typeof bookingActionErrorSchema>;
/** Every staff action returns the booking as the day sheet shows it, or an error code. */
export type BookingActionResult =
  | { ok: true; booking: ConsultationBooking }
  | { ok: false; code: BookingActionError };

/** GET /api/consultations/today: open (scheduled or delayed) bookings in today's Yangon grid hours. */
export const consultationTodaySchema = z.object({ count: z.number().int() });
export type ConsultationToday = z.infer<typeof consultationTodaySchema>;

// ---- 03.6 block times (feature doc 03.6) ----

const blockDate = z.iso.date().refine(inYearRange);
/** Optional staff-only note: trimmed, at most 500 characters; empty or missing is null. */
const blockNote = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((note) => note || null);
const daysBetween = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / 86_400_000;

/**
 * slot: one grid hour on a Yangon day; day: the whole Yangon day [D 00:00, D+1 00:00);
 * range: whole Yangon days from..to inclusive, at most 366 days.
 */
export const createBlockInputSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("slot"),
      date: blockDate,
      hour: z.number().int().min(9).max(20),
      note: blockNote,
    }),
    z.strictObject({
      kind: z.literal("day"),
      date: blockDate,
      note: blockNote,
    }),
    z.strictObject({
      kind: z.literal("range"),
      from: blockDate,
      to: blockDate,
      note: blockNote,
    }),
  ])
  .refine(
    (input) =>
      input.kind !== "range" ||
      (daysBetween(input.from, input.to) >= 0 &&
        daysBetween(input.from, input.to) < 366),
  );
export const removeBlockInputSchema = z.strictObject({ blockId: z.uuid() });
export type CreateBlockInput = z.input<typeof createBlockInputSchema>;
export type RemoveBlockInput = z.input<typeof removeBlockInputSchema>;

export type BlockActionError = "INVALID" | "NOT_FOUND" | "FORBIDDEN";
/** Callers refetch (invalidate consultationKeys.all) after either action. */
export type CreateBlockResult =
  { ok: true } | { ok: false; code: BlockActionError };
export type RemoveBlockResult = CreateBlockResult;
