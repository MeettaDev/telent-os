import "server-only";
import { z } from "zod";
import { yangonToday } from "@/shared/checklist/status";
import { actionSchemas } from "@/features/students/lib/application-records";
import type { StaffKind } from "@/shared/steps/record-kinds";
import { Prisma } from "./generated/prisma/client";
import { dbTransact, type RunSql } from "./sql";
import { isStudentDeactivated } from "./student-active";
import {
  recordInTx,
  sameApplicationRun,
  sqlStepRecordTx,
  type RecordCode,
  type StepRecordTx,
} from "./step-records";

// University application record actions (feature doc 10.2, Actions + Change rules): the sheet input,
// this area's guards (RECORD_LOCKED, PLAN_PENDING) under the journey lock, then 09.0's recordInTx
// for the row, its effect, settle and current_stage. Accepted writes result + invoice in one
// transaction. Field rules: src/features/students/lib/application-records.ts.

const sql = Prisma.sql;
const TASK = "university-application";

export type ApplicationRecordCode = Exclude<RecordCode, "REQUEST_REUSED" | "LOCKED_AFTER_HAND_IN" | "LOCKED_AFTER_ARRIVAL" | "PAPERS_WAITING">
  | "RECORD_LOCKED"
  | "PLAN_PENDING";
export type ApplicationRecordResult = { ok: true; recordId: string } | { ok: false; code: ApplicationRecordCode };

export type ApplicationTx = StepRecordTx & {
  /** A record on the visa-application steps of this application, or an attempt not carried over. */
  visaStarted(journeyId: string, checklistId: string): Promise<boolean>;
  /** The version of a sent plan newer than the active checklist's, or null. */
  pendingPlanVersion(journeyId: string, checklistId: string): Promise<number | null>;
};
export type ApplicationStore = { transact<T>(fn: (tx: ApplicationTx) => Promise<T>): Promise<T> };

export function sqlApplicationTx(run: RunSql): ApplicationTx {
  return {
    ...sqlStepRecordTx(run),
    async visaStarted(journeyId, checklistId) {
      const [row] = await run(sql`
        WITH ${sameApplicationRun(journeyId)}
        SELECT EXISTS (
            SELECT 1 FROM step_records r JOIN tasks t ON t.id = r.task_id AND t.journey_id = r.journey_id
              JOIN student_checklist_tasks ct ON ct.task_id = t.id AND ct.checklist_id IN (SELECT id FROM run)
            WHERE r.journey_id = ${journeyId} AND t.task_key = 'visa-application')
          OR EXISTS (
            SELECT 1 FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id AND t.task_key = 'visa-application'
              JOIN submission a ON a.task_id = t.id
            WHERE ct.checklist_id = ${checklistId}::uuid AND a.carried_from_id IS NULL) AS started`);
      return z.object({ started: z.boolean() }).parse(row).started;
    },
    async pendingPlanVersion(journeyId, checklistId) {
      const [row] = await run(sql`
        SELECT sp.version FROM student_plans sp JOIN student_checklists c ON c.id = ${checklistId}::uuid
        WHERE sp.journey_id = ${journeyId} AND sp.status = 'sent' AND sp.version > c.plan_version`);
      return row ? z.object({ version: z.number().int() }).parse(row).version : null;
    },
  };
}

export const dbApplicationStore: ApplicationStore = {
  transact: (fn) => dbTransact((run) => fn(sqlApplicationTx(run))),
};

type GetStaff = () => Promise<{ userId: number } | null>;
type Deps = { getStaff: GetStaff; store?: ApplicationStore; now?: () => Date; log?: (line: string) => void };

/** Thrown inside the transaction to roll back the first row when the second fails. */
class Abort extends Error {
  constructor(readonly code: ApplicationRecordCode) {
    super(code);
  }
}

const shownCode = (code: RecordCode): ApplicationRecordCode =>
  code === "REQUEST_REUSED" || code === "LOCKED_AFTER_HAND_IN" || code === "LOCKED_AFTER_ARRIVAL" ||
  code === "PAPERS_WAITING" ? "INVALID" : code;

type Ctx = { tx: ApplicationTx; journeyId: string; checklistId: string; taskId: string; today: string };
type Write = {
  kind: StaffKind;
  outcome: string | null;
  details: Record<string, unknown>;
  fileIds: string[];
};
type Spec<I> = {
  stepKey: string;
  schema: (today: string) => z.ZodType<I>;
  write: (input: I) => Write;
  /** This area's guard, after replay; a code refuses. */
  guard: (ctx: Ctx, input: I) => Promise<ApplicationRecordCode | null>;
  /** A second row in the same transaction (the invoice with an accepted result). */
  then?: (ctx: Ctx, input: I, staffId: number) => Promise<void>;
};
type Common = { studentId: number; stepId: string; requestId: string; expectedLatestId: string | null; staffNote?: string };

async function act<I extends Common>(spec: Spec<I>, raw: unknown, deps: Deps): Promise<ApplicationRecordResult> {
  const staff = await deps.getStaff();
  if (!staff) return { ok: false, code: "UNAUTHORIZED" };
  const today = yangonToday((deps.now ?? (() => new Date()))());
  const parsed = spec.schema(today).safeParse(raw);
  if (!parsed.success) return { ok: false, code: "INVALID" };
  const input = parsed.data;
  const store = deps.store ?? dbApplicationStore;
  try {
    const out = await store.transact(async (tx): Promise<ApplicationRecordResult & { replayed?: boolean }> => {
      const journey = await tx.lockJourneyOfStep(input.stepId, input.studentId);
      if (!journey) return { ok: false, code: "NOT_FOUND" };
      const step = await tx.step(journey.journeyId, input.stepId);
      if (!step) return { ok: false, code: "NOT_FOUND" };
      const replay = await tx.recordByRequest(step.id, input.requestId);
      if (!replay) {
        if (!step.active || !journey.activeChecklistId || step.taskKey !== TASK) return { ok: false, code: "STALE" };
        if (step.key !== spec.stepKey) return { ok: false, code: "INVALID" };
      }
      const ctx: Ctx = { tx, journeyId: journey.journeyId, checklistId: journey.activeChecklistId ?? "", taskId: step.taskId, today };
      if (!replay) {
        const refused = await spec.guard(ctx, input);
        if (refused) return { ok: false, code: refused };
      }
      const w = spec.write(input);
      const r = await recordInTx(
        tx,
        {
          stepId: step.id, studentId: input.studentId, requestId: input.requestId,
          expectedLatestId: input.expectedLatestId, staffNote: input.staffNote, ...w,
        },
        staff.userId,
        { today },
      );
      if (!r.ok) return { ok: false, code: shownCode(r.code) };
      // A replayed row had its second row written in the same transaction.
      if (!r.replayed) await spec.then?.(ctx, input, staff.userId);
      return { ok: true, recordId: r.record.id, replayed: r.replayed };
    });
    if (!out.ok) return out;
    if (!out.replayed)
      (deps.log ?? console.info)(
        `application.record kind=${spec.write(input).kind} student=${input.studentId} step=${input.stepId} by=${staff.userId}`,
      );
    return { ok: true, recordId: out.recordId };
  } catch (error) {
    if (error instanceof Abort) return { ok: false, code: error.code };
    // 16.1: thrown by the journey lock for a deactivated student.
    if (isStudentDeactivated(error)) return { ok: false, code: "STUDENT_DEACTIVATED" };
    throw error;
  }
}

const hasRecord = async ({ tx, journeyId }: Ctx, stepKey: string, ...kinds: StaffKind[]) => {
  for (const kind of kinds) if (await tx.latestRecord(journeyId, stepKey, kind)) return true;
  return false;
};
const lockedIf = (yes: boolean): ApplicationRecordCode | null => (yes ? "RECORD_LOCKED" : null);
const none = { outcome: null, fileIds: [] };

// --- the five actions ------------------------------------------------------------------------------

type Schemas = ReturnType<typeof actionSchemas>;
type SentInput = z.output<Schemas["sent"]>;
type InterviewInput = z.output<Schemas["interview"]>;
type ResultInput = z.output<Schemas["result"]>;
type InvoiceInput = z.output<Schemas["invoice"]>;
type CertificateInput = z.output<Schemas["certificate"]>;

const sentSpec: Spec<SentInput> = {
  stepKey: "application-submit",
  schema: (today) => actionSchemas(today).sent,
  write: (i) => ({
    ...none,
    kind: "application_sent",
    details: { sentOn: i.sentOn, ...(i.applicationNumber ? { applicationNumber: i.applicationNumber } : {}) },
  }),
  guard: async (ctx) => lockedIf(await hasRecord(ctx, "school-interview", "practice_done", "school_interview")),
};

const interviewSpec: Spec<InterviewInput> = {
  stepKey: "school-interview",
  schema: (today) => actionSchemas(today).interview,
  write: (i) => ({ ...none, kind: "school_interview", details: { interviewOn: i.interviewOn } }),
  async guard(ctx, i) {
    if (await hasRecord(ctx, "application-result", "application_result")) return "RECORD_LOCKED";
    // A step that already completed can't go back to a scheduled (future) date.
    const list = await ctx.tx.checklist(ctx.checklistId);
    const step = list.steps.find((s) => s.taskId === ctx.taskId && s.key === "school-interview");
    return step?.status === "completed" && i.interviewOn > ctx.today ? "INVALID" : null;
  },
};

/** The receipt has an attempt (or a carried status) or a certificate is recorded. */
async function tuitionStarted(ctx: Ctx) {
  const list = await ctx.tx.checklist(ctx.checklistId);
  const receipt = list.steps.find((s) => s.taskId === ctx.taskId && s.key === "tuition-receipt");
  return (
    receipt?.status === "submitted" ||
    receipt?.status === "completed" ||
    (await ctx.tx.attemptCount(ctx.checklistId, "tuition-receipt")) > 0 ||
    (await hasRecord(ctx, "acceptance-tuition", "admission_certificate"))
  );
}

const resultSpec: Spec<ResultInput> = {
  stepKey: "application-result",
  schema: (today) => actionSchemas(today).result,
  write: (i) => ({ kind: "application_result", outcome: i.outcome, details: { decidedOn: i.decidedOn }, fileIds: [] }),
  async guard(ctx, i) {
    if (await tuitionStarted(ctx)) return "RECORD_LOCKED";
    if (i.expectedInvoiceId !== undefined) {
      const invoice = await ctx.tx.latestRecord(ctx.journeyId, "acceptance-tuition", "tuition_invoice");
      if ((invoice?.id ?? null) !== i.expectedInvoiceId) return "STALE";
    }
    if (i.outcome !== "accepted" || i.acknowledgePendingPlan) return null;
    const latest = await ctx.tx.latestRecord(ctx.journeyId, "application-result", "application_result");
    if (latest?.outcome !== "rejected") return null;
    return (await ctx.tx.pendingPlanVersion(ctx.journeyId, ctx.checklistId)) === null ? null : "PLAN_PENDING";
  },
  async then(ctx, i, staffId) {
    if (!i.invoice) return;
    const list = await ctx.tx.checklist(ctx.checklistId);
    const tuition = list.steps.find((s) => s.taskId === ctx.taskId && s.key === "acceptance-tuition");
    if (!tuition) throw new Abort("STALE");
    const { fileId, ...details } = i.invoice;
    const latest = await ctx.tx.latestRecord(ctx.journeyId, "acceptance-tuition", "tuition_invoice");
    // Same requestId: unique per step, so a retry replays this row too.
    const r = await recordInTx(
      ctx.tx,
      {
        stepId: tuition.id, studentId: i.studentId, requestId: i.requestId, expectedLatestId: latest?.id ?? null,
        kind: "tuition_invoice", outcome: null, details, fileIds: fileId ? [fileId] : [],
      },
      staffId,
    );
    if (!r.ok) throw new Abort(shownCode(r.code));
  },
};

const invoiceSpec: Spec<InvoiceInput> = {
  stepKey: "acceptance-tuition",
  schema: (today) => actionSchemas(today).invoice,
  write: (i) => ({
    kind: "tuition_invoice",
    outcome: null,
    details: { amountMinor: i.amountMinor, currency: i.currency, payBy: i.payBy },
    fileIds: i.fileId ? [i.fileId] : [],
  }),
  async guard(ctx, i) {
    const list = await ctx.tx.checklist(ctx.checklistId);
    const tuition = list.steps.find((s) => s.taskId === ctx.taskId && s.key === "acceptance-tuition");
    if (tuition?.status === "completed") return "RECORD_LOCKED";
    const result = await ctx.tx.latestRecord(ctx.journeyId, "application-result", "application_result");
    const decidedOn = z.object({ decidedOn: z.string() }).safeParse(result?.details).data?.decidedOn;
    return decidedOn && i.payBy < decidedOn ? "INVALID" : null;
  },
};

const certificateSpec: Spec<CertificateInput> = {
  stepKey: "acceptance-tuition",
  schema: (today) => actionSchemas(today).certificate,
  write: (i) => ({
    kind: "admission_certificate",
    outcome: "admission_certificate_received",
    details: { receivedOn: i.receivedOn },
    fileIds: i.fileId ? [i.fileId] : [],
  }),
  guard: async (ctx) => lockedIf(await ctx.tx.visaStarted(ctx.journeyId, ctx.checklistId)),
};

export const recordApplicationSent = (input: unknown, deps: Deps) => act(sentSpec, input, deps);
export const recordSchoolInterview = (input: unknown, deps: Deps) => act(interviewSpec, input, deps);
export const recordApplicationResult = (input: unknown, deps: Deps) => act(resultSpec, input, deps);
export const changeTuitionInvoice = (input: unknown, deps: Deps) => act(invoiceSpec, input, deps);
export const recordAdmissionCertificate = (input: unknown, deps: Deps) => act(certificateSpec, input, deps);
