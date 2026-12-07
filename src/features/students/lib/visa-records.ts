import { z } from "zod";
import { yangonToday } from "@/shared/checklist/status";
import { recordSchemas, type RecordInput } from "@/shared/steps/record-kinds";

// Visa dialog field rules (feature doc 11.2: Embassy details dialog, Result dialog). Client-safe.
// Each schema takes the dialog's form values and outputs exactly what recordStepOutcome takes
// (the shared strict record schemas in shared/steps/record-kinds.ts are the last check).
// Error messages are keys for studentWorkspace.visa.* copy: required, tooLong, invalid, pastDate,
// futureDate, beforeEmbassy, pickPaper, tooManyPapers, duplicatePapers.

export const EMBASSY_NUMBER_MAX = 40;
export const LOCATION_MAX = 120;
export const MESSAGE_MAX = 2000;
export const STAFF_NOTE_MAX = 2000;
export const PAPERS_MAX = 11;
/** Myanmar Standard Time, the offset every embassy time is saved with. */
export const YANGON_OFFSET = "+06:30";

export type VisaAppointmentDetails = RecordInput<"visa_appointment">["details"];
export type VisaResultRecord = RecordInput<"visa_result">;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Same as the shared visa_result paperCodes rule. */
const PAPER_CODE = /^[a-z][a-z0-9-]{0,39}$/;

/** One error key per field, or null. */
const text = (value: string, max: number, required: boolean) => {
  const v = value.trim();
  if (!v) return required ? "required" : null;
  return v.length > max ? "tooLong" : null;
};

type Issue = { path: string; message: string };
const report = (ctx: z.RefinementCtx, issues: Issue[]) => {
  for (const i of issues) ctx.addIssue({ code: "custom", path: [i.path], message: i.message });
};
const collect = (checks: Record<string, string | null>): Issue[] =>
  Object.entries(checks).flatMap(([path, message]) => (message ? [{ path, message }] : []));

export const embassyFormSchema = z.object({
  applicationNumber: z.string(),
  /** YYYY-MM-DD (date picker). */
  date: z.string(),
  /** HH:MM, 24 h, Yangon time. */
  time: z.string(),
  locationEn: z.string(),
  locationMm: z.string(),
});
export type EmbassyForm = z.infer<typeof embassyFormSchema>;

/**
 * Embassy details: the form → visa_appointment details. `today`: Asia/Yangon YYYY-MM-DD.
 * `currentDate`: the saved record's date (a correction); keeping it is allowed after it has passed.
 */
export function embassyDetailsSchema(today: string, currentDate: string | null = null) {
  return embassyFormSchema
    .superRefine((f, ctx) =>
      report(
        ctx,
        collect({
          applicationNumber: text(f.applicationNumber, EMBASSY_NUMBER_MAX, true),
          date: !f.date ? "required" : !DATE.test(f.date) ? "invalid" : f.date < today && f.date !== currentDate ? "pastDate" : null,
          time: !f.time ? "required" : TIME.test(f.time) ? null : "invalid",
          locationEn: text(f.locationEn, LOCATION_MAX, true),
          locationMm: text(f.locationMm, LOCATION_MAX, false),
        }),
      ),
    )
    .transform((f): VisaAppointmentDetails => {
      const mm = f.locationMm.trim();
      return {
        applicationNumber: f.applicationNumber.trim(),
        embassyAt: `${f.date}T${f.time}:00${YANGON_OFFSET}`,
        location: mm ? { en: f.locationEn.trim(), mm } : { en: f.locationEn.trim() },
      };
    })
    .pipe(recordSchemas.visa_appointment.shape.details);
}

/** The dialog's starting values: the latest record (a correction), or empty. */
export function embassyFormOf(details: VisaAppointmentDetails | null): EmbassyForm {
  if (!details) return { applicationNumber: "", date: "", time: "", locationEn: "", locationMm: "" };
  // Yangon wall time of the stored instant.
  const local = new Date(new Date(details.embassyAt).getTime() + 390 * 60_000).toISOString();
  return {
    applicationNumber: details.applicationNumber,
    date: local.slice(0, 10),
    time: local.slice(11, 16),
    locationEn: details.location.en,
    locationMm: details.location.mm ?? "",
  };
}

export const visaOutcomes = ["issued", "more_documents", "refused"] as const;
export type VisaOutcome = (typeof visaOutcomes)[number];

export const resultFormSchema = z.object({
  outcome: z.enum(visaOutcomes),
  /** Issued: YYYY-MM-DD. */
  issuedOn: z.string(),
  /** More documents: ticked visa-papers paper codes. */
  paperCodes: z.array(z.string()),
  message: z.string(),
  staffNote: z.string(),
});
export type ResultForm = z.infer<typeof resultFormSchema>;

export type VisaResultOutput = VisaResultRecord & { staffNote: string | null };

/** The earliest Issued date: the earlier of the Embassy date and the hand-in day (Yangon dates), or null. */
export function issueMinDate(embassyAt: string | null, handedInAt: string | null): string | null {
  const days = [embassyAt, handedInAt].flatMap((at) => (at ? [yangonToday(new Date(at))] : []));
  return days.length ? days.reduce((a, b) => (a < b ? a : b)) : null;
}

/**
 * Visa result: the form → { outcome, details, staffNote } for recordStepOutcome. `embassyAt`: the
 * latest visa_appointment's (Issued may not be before its Yangon date); fields of the other
 * outcomes are ignored.
 */
export function visaResultSchema({
  today,
  embassyAt,
  handedInAt = null,
}: {
  today: string;
  embassyAt: string | null;
  handedInAt?: string | null;
}) {
  const embassyDate = issueMinDate(embassyAt, handedInAt);
  return resultFormSchema
    .superRefine((f, ctx) => {
      const checks: Record<string, string | null> = { staffNote: text(f.staffNote, STAFF_NOTE_MAX, false) };
      if (f.outcome === "issued") {
        const d = f.issuedOn;
        checks.issuedOn = !d
          ? "required"
          : !DATE.test(d)
            ? "invalid"
            : d > today
              ? "futureDate"
              : embassyDate && d < embassyDate
                ? "beforeEmbassy"
                : null;
      }
      if (f.outcome === "more_documents") {
        const n = f.paperCodes.length;
        checks.paperCodes =
          n === 0
            ? "pickPaper"
            : n > PAPERS_MAX
              ? "tooManyPapers"
              : new Set(f.paperCodes).size !== n
                ? "duplicatePapers"
                : f.paperCodes.every((c) => PAPER_CODE.test(c))
                  ? null
                  : "invalid";
        checks.message = text(f.message, MESSAGE_MAX, true);
      }
      report(ctx, collect(checks));
    })
    .transform((f, ctx) => {
      const staffNote = f.staffNote.trim() || null;
      const record = recordSchemas.visa_result.safeParse(
        f.outcome === "issued"
          ? { outcome: "issued", details: { issuedOn: f.issuedOn } }
          : f.outcome === "more_documents"
            ? { outcome: "more_documents", details: { paperCodes: f.paperCodes, message: f.message.trim() } }
            : { outcome: "refused", details: {} },
      );
      // The shared schema is the last check: a miss is an issue, never a throw.
      if (!record.success) {
        ctx.addIssue({ code: "custom", message: "invalid" });
        return z.NEVER;
      }
      return { ...record.data, staffNote } satisfies VisaResultOutput;
    });
}
