import { z } from 'zod';
import { yangonToday } from '../checklist/status';
import { topikScoreDetailsSchema } from '../goals/targets';
import { isProtectedKey } from './protected-keys';

// step_records kinds (09.0): the writer split (same lists as the SQL step_records_writer trigger),
// the step keys each kind may sit on, and the strict { outcome, details } schema per kind.
// Specs: meetta-v3 docs/features/09-topik-bank-balance.md (09.0, 09.1, 09.2),
// 10-university-application.md (Data), 11-visa.md (Records), 12-arrival-study-career.md (12.1).
// Byte-identical in meetta-v3/shared/steps and telent-os/src/shared/steps.

export const STUDENT_KINDS = [
  'topik_study', 'topik_certificate_held', 'topik_registration', 'topik_test', 'topik_score', 'topik_retake',
  'step_confirmed', 'tb_hospital', 'arrival_itinerary',
] as const;
export const STAFF_KINDS = [
  'practice_done', 'school_interview', 'application_sent', 'application_result', 'tuition_invoice',
  'admission_certificate', 'visa_appointment', 'visa_result', 'item_appointment', 'item_done',
] as const;
/** Student kinds active staff may also write (09.4 Decisions 20, 12.1, 28.2, 36.4); never in STAFF_KINDS. */
export const SHARED_KINDS = [
  'topik_study', 'topik_registration', 'topik_test', 'topik_score', 'arrival_itinerary',
  'topik_retake', 'topik_certificate_held', 'step_confirmed', 'tb_hospital',
] as const satisfies readonly (typeof STUDENT_KINDS)[number][];
/** Bank Plan and Hold: the steps of the 28.2 staff confirm (confirmBankStep). */
export const STAFF_CONFIRM_STEPS = ['bank-balance:plan', 'bank-balance:hold'] as const;
/** 36.4: the steps of the staff confirm for the student (confirmForStudent). With STAFF_CONFIRM_STEPS, the SQL
 * step_records_writer list of steps staff may write step_confirmed on; every other step stays student-only. */
export const STAFF_STEP_CONFIRM = ['visa-papers', 'before-flight', 'confirm-arrival'] as const;
export type StudentKind = (typeof STUDENT_KINDS)[number];
export type StaffKind = (typeof STAFF_KINDS)[number];
export type SharedKind = (typeof SHARED_KINDS)[number];
export type RecordKind = StudentKind | StaffKind;

export const isStudentKind = (kind: string): kind is StudentKind => (STUDENT_KINDS as readonly string[]).includes(kind);
export const isStaffKind = (kind: string): kind is StaffKind => (STAFF_KINDS as readonly string[]).includes(kind);
export const isSharedKind = (kind: string): kind is SharedKind => (SHARED_KINDS as readonly string[]).includes(kind);

export const KIND_STEPS: Record<RecordKind, readonly string[]> = {
  topik_study: ['topik:study'],
  topik_certificate_held: ['topik:study', 'topik:register', 'topik:test'],
  topik_registration: ['topik:register'],
  topik_test: ['topik:test'],
  topik_score: ['topik:score'],
  topik_retake: ['topik:test', 'topik:score', 'topik:upload'],
  step_confirmed: ['bank-balance:plan', 'bank-balance:hold', 'visa-papers', 'before-flight', 'confirm-arrival'],
  tb_hospital: ['tb-test'],
  arrival_itinerary: ['book-flight'],
  practice_done: ['school-interview'],
  school_interview: ['school-interview'],
  application_sent: ['application-submit'],
  application_result: ['application-result'],
  tuition_invoice: ['acceptance-tuition'],
  admission_certificate: ['acceptance-tuition'],
  visa_appointment: ['visa-number'],
  visa_result: ['visa-result'],
  // 35.4: no fixed keys; itemRecordAllowed decides by the step (staff-added, its workflow kind).
  item_appointment: [],
  item_done: [],
};

/**
 * 35.4, 36.4 (same rule as the SQL step_records_writer trigger): an item record sits only on a staff-added step (key
 * outside PROTECTED_KEYS) of the matching workflow kind. item_appointment: appointment steps. item_done done and
 * undone: appointment, milestone and confirmation steps; done on a confirmation step only when the student completes
 * it by hand (actor student, completion manual).
 */
export function itemRecordAllowed(
  kind: string,
  outcome: string | null,
  step: { key: string; kind: string; actor: string; completion: string },
): boolean {
  if (isProtectedKey(step.key)) return false;
  if (kind === 'item_appointment') return step.kind === 'appointment';
  if (kind !== 'item_done' || (outcome !== 'done' && outcome !== 'undone')) return false;
  if (step.kind === 'appointment' || step.kind === 'external_milestone') return true;
  if (step.kind !== 'confirmation') return false;
  return outcome === 'undone' || (step.actor === 'student' && step.completion === 'manual');
}

/** Tasks whose records are read per university program (latestRecord scope); the rest are journey-wide. */
export const PROGRAM_SCOPED_TASKS = ['university-application', 'visa-application'] as const;

/** The kind whose latest record gives a step's outcome (prerequisites with `outcome`). */
export const OUTCOME_KINDS: Readonly<Record<string, RecordKind>> = {
  'topik:score': 'topik_score',
  'application-result': 'application_result',
  'acceptance-tuition': 'admission_certificate',
  'visa-result': 'visa_result',
};

const date = z.iso.date();
const empty = z.strictObject({});
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const record = <O extends z.ZodType<string | null>, D extends z.ZodType>(outcome: O, details: D) =>
  z.strictObject({ outcome, details });
const noOutcome = z.null();
const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);

/** 12.1 flight details: all optional, local times (Yangon leave, Korea land), no offset math. */
export const arrivalItineraryDetailsSchema = z
  .strictObject({ departOn: date.optional(), departTime: time.optional(), landOn: date.optional(), landTime: time.optional(), orientationOn: date.optional() })
  .refine((d) => (d.departTime === undefined || d.departOn !== undefined) && (d.landTime === undefined || d.landOn !== undefined), 'a time needs its date')
  .refine((d) => d.departOn === undefined || d.landOn === undefined || d.landOn >= d.departOn, 'landing before leaving');

const visaResult = z.discriminatedUnion('outcome', [
  record(z.literal('issued'), z.strictObject({ issuedOn: date })),
  record(
    z.literal('more_documents'),
    z.strictObject({
      paperCodes: z
        .array(z.string().regex(/^[a-z][a-z0-9-]{0,39}$/))
        .min(1)
        .max(11)
        .refine((codes) => new Set(codes).size === codes.length, 'paper codes must be distinct'),
      message: trimmed(2000),
    }),
  ),
  record(z.literal('refused'), empty),
]);

export const recordSchemas = {
  topik_study: record(noOutcome, z.strictObject({ state: z.enum(['started', 'done']) })),
  topik_certificate_held: record(noOutcome, empty),
  // No submissionId on a staff registration (09.4: no slip).
  topik_registration: record(noOutcome, z.strictObject({ sessionId: z.uuid(), submissionId: z.uuid().optional() })),
  topik_test: record(noOutcome, empty),
  topik_score: record(z.enum(['target_level_reached', 'below_target']), topikScoreDetailsSchema),
  topik_retake: record(noOutcome, empty),
  step_confirmed: record(noOutcome, empty),
  tb_hospital: record(noOutcome, z.strictObject({ hospitalId: trimmed(80) })),
  arrival_itinerary: record(noOutcome, arrivalItineraryDetailsSchema),
  practice_done: record(noOutcome, z.strictObject({ bookingId: z.uuid() })),
  school_interview: record(noOutcome, z.strictObject({ interviewOn: date })),
  application_sent: record(noOutcome, z.strictObject({ sentOn: date, applicationNumber: trimmed(60).optional() })),
  application_result: record(z.enum(['accepted', 'rejected']), z.strictObject({ decidedOn: date })),
  tuition_invoice: record(
    noOutcome,
    z.strictObject({
      amountMinor: z.number().int().positive().lt(10_000_000_000_000),
      currency: z.enum(['KRW', 'USD']),
      payBy: date,
    }),
  ),
  admission_certificate: record(z.literal('admission_certificate_received'), z.strictObject({ receivedOn: date })),
  visa_appointment: record(
    noOutcome,
    z.strictObject({
      applicationNumber: trimmed(40),
      embassyAt: z.iso.datetime({ offset: true }),
      location: z.strictObject({ en: trimmed(120), mm: z.string().trim().max(120).optional() }),
    }),
  ),
  visa_result: visaResult,
  item_appointment: record(noOutcome, z.strictObject({ date, time, place: trimmed(200) })),
  item_done: z.discriminatedUnion('outcome', [
    record(z.literal('done'), z.strictObject({ doneOn: date.refine((d) => d <= yangonToday(), 'done after today') })),
    record(z.literal('undone'), empty),
  ]),
} satisfies Record<RecordKind, z.ZodType>;

export type RecordInput<K extends RecordKind> = z.infer<(typeof recordSchemas)[K]>;

export type ParsedRecord = { outcome: string | null; details: Record<string, unknown> };

/** Validate a record's outcome and details together; an unknown kind fails. */
export function parseRecord(
  kind: string,
  input: { outcome: string | null; details: unknown },
): { success: true; data: ParsedRecord } | { success: false } {
  if (!isStudentKind(kind) && !isStaffKind(kind)) return { success: false };
  const parsed = recordSchemas[kind].safeParse(input);
  return parsed.success ? { success: true, data: parsed.data } : { success: false };
}
