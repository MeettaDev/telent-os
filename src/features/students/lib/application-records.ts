import { z } from "zod";

// University application record sheets (feature doc 10.2, Record sheets + Validation): the one
// field-rule source for the sheets (form schemas) and the Server Actions (action schemas). Client-safe.
// Form schemas take the sheet's string values and output exactly the action's fields (without the
// common ids). Error messages are keys for studentWorkspace.application.* copy: required, invalid,
// dateInFuture, payByBeforeDecided, amountInvalid, tooLong. `today`: yangonToday() (YYYY-MM-DD).

export const APPLICATION_NUMBER_MAX = 60;
export const STAFF_NOTE_MAX = 2000;
/** KRW whole won, USD cents: both cap at 1,000,000,000 minor units (₩1B, $10M). */
export const AMOUNT_MINOR_MAX = 1_000_000_000;
export const currencies = ["KRW", "USD"] as const;
export type Currency = (typeof currencies)[number];
export const resultOutcomes = ["accepted", "rejected"] as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day (no 2027-02-30). */
const validDate = (d: string) => DATE.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/** One error key for a date that must be set (any day, past or future: a scheduled interview). */
const anyDateIssue = (d: string) => (!d ? "required" : !validDate(d) ? "invalid" : null);

/** One error key for a date that must be set and not after `today`. */
const dateIssue = (d: string, today: string) =>
  !d ? "required" : !validDate(d) ? "invalid" : d > today ? "dateInFuture" : null;

/** "4,500,000" / "12.5" → minor units, or null when not a valid amount for the currency. */
export function toAmountMinor(amount: string, currency: Currency): number | null {
  const v = amount.replace(/[,\s]/g, "");
  const match = (currency === "KRW" ? /^(\d{1,10})$/ : /^(\d{1,8})(?:\.(\d{1,2}))?$/).exec(v);
  if (!match) return null;
  const minor = currency === "KRW" ? Number(match[1]) : Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return minor > 0 && minor <= AMOUNT_MINOR_MAX ? minor : null;
}

/** The amount field's starting value from a stored invoice. */
export const amountInput = (amountMinor: number, currency: Currency) =>
  currency === "KRW" ? String(amountMinor) : (amountMinor / 100).toFixed(2);

// --- action schemas (server) ----------------------------------------------------------------------

const uuid = z.uuid();
const pastDate = (today: string) =>
  z.string().refine((d) => dateIssue(d, today) === null, { message: "invalid" });
const anyDate = z.string().refine((d) => anyDateIssue(d) === null, { message: "invalid" });
const amountMinor = z.number().int().positive().max(AMOUNT_MINOR_MAX);
const staffNote = z.string().max(STAFF_NOTE_MAX).optional();

export const commonInputSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  stepId: uuid,
  requestId: uuid,
  expectedLatestId: uuid.nullable(),
  staffNote,
});

const invoiceFields = { amountMinor, currency: z.enum(currencies), payBy: z.string().refine(validDate) };

/** Each action's whole input; `fileId` stays optional on the certificate (FILE_REQUIRED, not INVALID). */
export function actionSchemas(today: string) {
  return {
    sent: commonInputSchema.extend({
      sentOn: pastDate(today),
      applicationNumber: z.string().trim().min(1).max(APPLICATION_NUMBER_MAX).optional(),
    }),
    interview: commonInputSchema.extend({ interviewOn: anyDate }),
    result: commonInputSchema
      .extend({
        outcome: z.enum(resultOutcomes),
        decidedOn: pastDate(today),
        invoice: z.strictObject({ ...invoiceFields, fileId: uuid.optional() }).optional(),
        acknowledgePendingPlan: z.boolean().optional(),
        /** The latest tuition_invoice id the sheet prefilled from (stale guard for the invoice row). */
        expectedInvoiceId: uuid.nullable().optional(),
      })
      .refine((r) => (r.outcome === "accepted") === (r.invoice !== undefined))
      .refine((r) => !r.invoice || r.invoice.payBy >= r.decidedOn),
    invoice: commonInputSchema.extend({ ...invoiceFields, fileId: uuid.nullable().optional() }),
    certificate: commonInputSchema.extend({ receivedOn: pastDate(today), fileId: uuid.optional() }),
  };
}

// --- form schemas (sheets) ------------------------------------------------------------------------

type Issue = Record<string, string | null>;
const report = (ctx: z.RefinementCtx, checks: Issue) => {
  for (const [path, message] of Object.entries(checks))
    if (message) ctx.addIssue({ code: "custom", path: [path], message });
};
const noteIssue = (note: string) => (note.trim().length > STAFF_NOTE_MAX ? "tooLong" : null);
/** Blank note → no key at all. */
const withNote = <T extends object>(out: T, note: string): T & { staffNote?: string } =>
  note.trim() ? { ...out, staffNote: note.trim() } : out;

export const sentFormValues = z.object({ sentOn: z.string(), applicationNumber: z.string(), staffNote: z.string() });
export type SentForm = z.infer<typeof sentFormValues>;
export function sentFormSchema(today: string) {
  return sentFormValues
    .superRefine((f, ctx) =>
      report(ctx, {
        sentOn: dateIssue(f.sentOn, today),
        applicationNumber: f.applicationNumber.trim().length > APPLICATION_NUMBER_MAX ? "tooLong" : null,
        staffNote: noteIssue(f.staffNote),
      }),
    )
    .transform((f) => {
      const number = f.applicationNumber.trim();
      return withNote({ sentOn: f.sentOn, ...(number ? { applicationNumber: number } : {}) }, f.staffNote);
    });
}

export const interviewFormValues = z.object({ interviewOn: z.string(), staffNote: z.string() });
export type InterviewForm = z.infer<typeof interviewFormValues>;
export function interviewFormSchema() {
  return interviewFormValues
    .superRefine((f, ctx) =>
      report(ctx, { interviewOn: anyDateIssue(f.interviewOn), staffNote: noteIssue(f.staffNote) }),
    )
    .transform((f) => withNote({ interviewOn: f.interviewOn }, f.staffNote));
}

const invoiceValues = {
  amount: z.string(),
  currency: z.enum(currencies),
  payBy: z.string(),
  /** A completed staff upload on the acceptance-tuition step, or null. */
  fileId: z.string().nullable(),
  staffNote: z.string(),
};
const invoiceIssues = (f: { amount: string; currency: Currency; payBy: string }, decidedOn: string | null): Issue => ({
  amount: !f.amount.trim() ? "required" : toAmountMinor(f.amount, f.currency) === null ? "amountInvalid" : null,
  payBy: !f.payBy
    ? "required"
    : !validDate(f.payBy)
      ? "invalid"
      : decidedOn && validDate(decidedOn) && f.payBy < decidedOn
        ? "payByBeforeDecided"
        : null,
});
const invoiceOf = (f: { amount: string; currency: Currency; payBy: string }) => ({
  amountMinor: toAmountMinor(f.amount, f.currency) ?? 0,
  currency: f.currency,
  payBy: f.payBy,
});

export const resultFormValues = z.object({ outcome: z.enum(resultOutcomes), decidedOn: z.string(), ...invoiceValues });
export type ResultForm = z.infer<typeof resultFormValues>;
/** Record result: Not accepted ignores the invoice fields. */
export function resultFormSchema(today: string) {
  return resultFormValues
    .superRefine((f, ctx) =>
      report(ctx, {
        decidedOn: dateIssue(f.decidedOn, today),
        staffNote: noteIssue(f.staffNote),
        ...(f.outcome === "accepted" ? invoiceIssues(f, f.decidedOn) : {}),
      }),
    )
    .transform((f) =>
      withNote(
        f.outcome === "accepted"
          ? {
              outcome: f.outcome,
              decidedOn: f.decidedOn,
              invoice: { ...invoiceOf(f), ...(f.fileId ? { fileId: f.fileId } : {}) },
            }
          : { outcome: f.outcome, decidedOn: f.decidedOn },
        f.staffNote,
      ),
    );
}

export const invoiceFormValues = z.object(invoiceValues);
export type InvoiceForm = z.infer<typeof invoiceFormValues>;
/** Change invoice; `decidedOn`: the latest accepted result's date. fileId null removes the file. */
export function invoiceFormSchema(decidedOn: string | null) {
  return invoiceFormValues
    .superRefine((f, ctx) => report(ctx, { ...invoiceIssues(f, decidedOn), staffNote: noteIssue(f.staffNote) }))
    .transform((f) => withNote({ ...invoiceOf(f), fileId: f.fileId }, f.staffNote));
}

export const certificateFormValues = z.object({ receivedOn: z.string(), fileId: z.string().nullable(), staffNote: z.string() });
export type CertificateForm = z.infer<typeof certificateFormValues>;
export function certificateFormSchema(today: string) {
  return certificateFormValues
    .superRefine((f, ctx) =>
      report(ctx, {
        receivedOn: dateIssue(f.receivedOn, today),
        fileId: f.fileId ? null : "required",
        staffNote: noteIssue(f.staffNote),
      }),
    )
    .transform((f) => withNote({ receivedOn: f.receivedOn, fileId: f.fileId ?? "" }, f.staffNote));
}
