import "server-only";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { topikScoreDetailsSchema, amountMmkSchema, bankTargetMet, type BankTarget } from "@/shared/goals/targets";
import { topikScoreOutcome, yangonToday } from "@/shared/checklist/status";
import { STAFF_CONFIRM_STEPS, type SharedKind } from "@/shared/steps/record-kinds";
import { settle, type Checklist, type ChecklistStep, type WorkflowStatus } from "./checklist-status";
import { Prisma } from "./generated/prisma/client";
import { txConflict } from "./pg-errors";
import { checklistBankTarget } from "./review-side";
import { dbTransact, type RunSql } from "./sql";
import {
  diff,
  orderOf,
  outcomesOf,
  recordInTx,
  stageAfter,
  stageWrite,
  type JourneyStage,
  type RecordCode,
  type StagedChecklist,
} from "./step-records";
import { cycleOf, sqlTopikStaffTx, type TopikStaffTx } from "./topik-sessions";

// 28.2 staff entries on a student's TOPIK and Bank balance (feature doc 28 "28.2 Step actions").
// Each action locks the student's active journey (the checklist-write lock; a deactivated student
// throws), replays a seen requestId only for this staff's own rows, checks the step is still in the
// state the button was shown for (STALE once it moved), then writes through the 09.0 record core
// (recordInTx: same rules and effects as the student's actions) or the bank report rows.

export type LongTermEntryError =
  | "UNAUTHORIZED"
  | "INVALID"
  | "NOT_FOUND"
  | "READ_ONLY"
  | "STALE"
  | "STEP_NOT_OPEN"
  | "REQUEST_REUSED"
  | "LATER_STEP_STARTED"
  | "BELOW_TARGET"
  | "NOT_REMOVABLE";
export type LongTermEntryResult =
  | { ok: true }
  | { ok: false; error: "NOT_YET_OPEN"; opensOn: string }
  | { ok: false; error: LongTermEntryError };

const studentId = z.number().int().positive().max(2147483647);
const requestId = z.uuid().transform((id) => id.toLowerCase());
const schemas = {
  confirmTopikStudy: z.strictObject({ studentId, requestId }),
  recordTopikHeld: z.strictObject({
    studentId,
    level: topikScoreDetailsSchema.shape.level,
    totalScore: topikScoreDetailsSchema.shape.totalScore.unwrap().nullish().transform((v) => v ?? null),
    requestId,
  }),
  confirmTopikTest: z.strictObject({ studentId, requestId }),
  retakeTopik: z.strictObject({ studentId, stepKey: z.enum(["topik:test", "topik:score", "topik:upload"]), requestId }),
  confirmBankStep: z.strictObject({ studentId, stepKey: z.enum(STAFF_CONFIRM_STEPS), requestId }),
  addBankReport: z.strictObject({
    studentId,
    amountMmk: amountMmkSchema,
    owner: z.enum(["father", "mother", "mine", "joint"]),
    requestId,
  }),
  removeBankReport: z.strictObject({ studentId, reportId: z.uuid().transform((id) => id.toLowerCase()) }),
};
export type ConfirmTopikStudyInput = z.input<typeof schemas.confirmTopikStudy>;
export type RecordTopikHeldInput = z.input<typeof schemas.recordTopikHeld>;
export type ConfirmTopikTestInput = z.input<typeof schemas.confirmTopikTest>;
export type RetakeTopikInput = z.input<typeof schemas.retakeTopik>;
export type ConfirmBankStepInput = z.input<typeof schemas.confirmBankStep>;
export type AddBankReportInput = z.input<typeof schemas.addBankReport>;
export type RemoveBankReportInput = z.input<typeof schemas.removeBankReport>;

export type LongTermEntriesTx = TopikStaffTx & {
  bankTarget(checklistId: string): Promise<BankTarget | null>;
  /** The journey's bank report written with this requestId (any writer). */
  reportByRequest(journeyId: string, requestId: string): Promise<{ amountMmk: number; owner: string; reportedBy: number } | null>;
  insertReport(r: { journeyId: string; amountMmk: number; owner: string; reportedBy: number; requestId: string }): Promise<void>;
  /** The report `reportId` on this journey, FOR UPDATE; null when it is not this journey's. */
  lockReport(journeyId: string, reportId: string): Promise<{ byStaff: boolean; removedBy: number | null; othersLeft: number } | null>;
  removeReport(reportId: string, staffId: number): Promise<void>;
};
export type LongTermEntriesStore = { transact<T>(fn: (tx: LongTermEntriesTx) => Promise<T>): Promise<T> };

type GetStaff = () => Promise<{ userId: number } | null>;
type Deps = { getStaff: GetStaff; store?: LongTermEntriesStore; log?: (line: string) => void; today?: () => string };

type Ctx = JourneyStage & { tx: LongTermEntriesTx; journeyId: string; checklistId: string; list: StagedChecklist; staffId: number; studentId: number; today: string };
/** `written`: the journey id, when this call wrote (for the log line). */
type Done = LongTermEntryResult & { written?: string };

const fail = (error: LongTermEntryError): Done => ({ ok: false, error });

/** A refusal mid-chain (a later record of the same action); the transaction rolls back. */
class Refused extends Error {
  constructor(readonly result: LongTermEntryResult) {
    super("refused");
  }
}


async function act<S extends z.ZodType<{ studentId: number }>>(
  name: string,
  schema: S,
  raw: unknown,
  { getStaff, store = dbLongTermEntriesStore, log = console.info, today = yangonToday }: Deps,
  body: (ctx: Ctx, input: z.output<S>) => Promise<Done>,
): Promise<LongTermEntryResult> {
  const staff = await getStaff();
  if (!staff) return { ok: false, error: "UNAUTHORIZED" };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "INVALID" };
  const input = parsed.data;
  try {
    const { written, ...result } = await store.transact(async (tx) => {
      const journey = await tx.lockStudentJourney(input.studentId);
      if (!journey) return fail("NOT_FOUND");
      const list = await tx.checklist(journey.activeChecklistId);
      return body(
        { tx, ...journey, checklistId: journey.activeChecklistId, list, staffId: staff.userId, studentId: input.studentId, today: today() },
        input,
      );
    });
    // After the commit, ids only (no names or emails).
    if (written) log(`long_term.${name} actor=${staff.userId} student=${input.studentId} journey=${written}`);
    return result;
  } catch (error) {
    if (error instanceof Refused) return error.result;
    // Backstops for what the checks above refuse under the lock: deactivated, lock wait, deadlock, the request key, the triggers.
    const conflict = txConflict(error);
    if (conflict) return { ok: false, error: conflict };
    throw error;
  }
}
const wrote = (journeyId: string): Done => ({ ok: true, written: journeyId });

/** The task's step on the active checklist, or null. */
const stepOf = (list: Checklist, key: string): ChecklistStep | null => list.steps.find((s) => s.key === key) ?? null;
const taskOf = (list: Checklist, key: string) => list.tasks.find((t) => t.key === key) ?? null;

/** The step must still be in one of `allowed`: completed → STALE (someone did it), else not open. */
function expect(step: ChecklistStep, ...allowed: WorkflowStatus[]): Done | null {
  if (allowed.includes(step.status)) return null;
  return fail(step.status === "completed" ? "STALE" : "STEP_NOT_OPEN");
}

/** The task present and open, with its steps by key; else NOT_FOUND / STEP_NOT_OPEN. */
function stepsOf<K extends string>(list: Checklist, taskKey: string, keys: readonly K[]): Record<K, ChecklistStep> | Done {
  const task = taskOf(list, taskKey);
  const steps = keys.map((k) => stepOf(list, k));
  if (!task || steps.some((s) => !s)) return fail("NOT_FOUND");
  if (task.status === "locked") return fail("STEP_NOT_OPEN");
  return Object.fromEntries(keys.map((k, i) => [k, steps[i]])) as Record<K, ChecklistStep>;
}
const isDone = (v: unknown): v is Done => typeof v === "object" && v !== null && "ok" in v;

type Planned = { stepKey: string; kind: SharedKind; details: Record<string, unknown> };

/** A seen requestId: ok only when every row is this staff's and they are exactly what this action writes. */
async function replay(ctx: Ctx, id: string, planned: Planned[]): Promise<Done | null> {
  const prior = await ctx.tx.requestRecords(ctx.journeyId, id);
  if (prior.length === 0) return null;
  const same =
    prior.length === planned.length &&
    prior.every((p) => p.recordedBy === ctx.staffId) &&
    planned.every((w) =>
      prior.some((p) => p.stepKey === w.stepKey && p.kind === w.kind && isDeepStrictEqual(p.details, w.details)),
    );
  return same ? { ok: true } : fail("REQUEST_REUSED");
}

const coreError = (code: RecordCode): Done => {
  if (code === "STUDENT_DEACTIVATED") return fail("READ_ONLY");
  const passed = ["NOT_FOUND", "STALE", "STEP_NOT_OPEN", "REQUEST_REUSED"] as const;
  return fail(passed.find((c) => c === code) ?? "INVALID");
};

/** One record through the 09.0 core (settles before the next); a refusal rolls the action back. */
async function write(ctx: Ctx, step: ChecklistStep, kind: SharedKind, details: Record<string, unknown>, id: string, outcome: string | null = null) {
  const latest = await ctx.tx.latestRecord(ctx.journeyId, step.key, kind);
  const r = await recordInTx(
    ctx.tx,
    { stepId: step.id, kind, outcome, details, requestId: id, expectedLatestId: latest?.id ?? null, studentId: ctx.studentId },
    ctx.staffId,
    { sharedKind: true },
  );
  if (!r.ok) throw new Refused(coreError(r.code));
}

const TOPIK = ["topik:study", "topik:register", "topik:test", "topik:score", "topik:upload"] as const;
const BANK = ["bank-balance:plan", "bank-balance:save", "bank-balance:hold"] as const;
const scoreDetails = (level: number, totalScore: number | null) => (totalScore === null ? { level } : { level, totalScore });

// --- TOPIK ---------------------------------------------------------------------------------------

type TopikKey = (typeof TOPIK)[number];
export type RetakeKey = "topik:test" | "topik:score" | "topik:upload";

/**
 * Staff Retake exactly where the student's is (28.2 Rules), shared with the long-term goals read
 * (canRetake): Test current; Score current with a below-target score of this cycle; Upload current with
 * no attempt, or changes_requested. Upload submitted / completed → LATER_STEP_STARTED; else STALE.
 */
export function retakeRefusal(
  stepKey: RetakeKey,
  f: { status: (key: TopikKey) => WorkflowStatus; uploadAttempts: number; cycleScoreBelowTarget: boolean },
): "LATER_STEP_STARTED" | "STALE" | null {
  const upload = f.status("topik:upload");
  if (upload === "submitted" || upload === "completed") return "LATER_STEP_STARTED";
  const status = f.status(stepKey);
  const allowed =
    stepKey === "topik:test"
      ? status === "current"
      : stepKey === "topik:score"
        ? status === "current" && f.cycleScoreBelowTarget
        : status === "changes_requested" || (status === "current" && f.uploadAttempts === 0);
  return allowed ? null : "STALE";
}

/** Already has a certificate (as the student's already-held): Study current, no Register attempt, no registration this cycle. */
export const heldAllowed = (f: { studyStatus: WorkflowStatus; registerAttempts: number; cycleRegistration: boolean }) =>
  f.studyStatus === "current" && f.registerAttempts === 0 && !f.cycleRegistration;

export const confirmTopikStudy = (raw: unknown, deps: Deps) =>
  act("confirm_topik_study", schemas.confirmTopikStudy, raw, deps, async (ctx, v) => {
    const steps = stepsOf(ctx.list, "topik", TOPIK);
    if (isDone(steps)) return steps;
    const planned: Planned[] = [{ stepKey: "topik:study", kind: "topik_study", details: { state: "done" } }];
    const seen = await replay(ctx, v.requestId, planned);
    if (seen) return seen;
    const refused = expect(steps["topik:study"], "current");
    if (refused) return refused;
    await write(ctx, steps["topik:study"], "topik_study", { state: "done" }, v.requestId);
    return wrote(ctx.journeyId);
  });

/** Already has a certificate: as the student's already-held (Study current, no registration). */
export const recordTopikHeld = (raw: unknown, deps: Deps) =>
  act("record_topik_held", schemas.recordTopikHeld, raw, deps, async (ctx, v) => {
    const steps = stepsOf(ctx.list, "topik", TOPIK);
    if (isDone(steps)) return steps;
    const score = scoreDetails(v.level, v.totalScore);
    const held = ["topik:study", "topik:register", "topik:test"] as const;
    const planned: Planned[] = [
      ...held.map((stepKey) => ({ stepKey, kind: "topik_certificate_held" as const, details: {} })),
      { stepKey: "topik:score", kind: "topik_score", details: score },
    ];
    const seen = await replay(ctx, v.requestId, planned);
    if (seen) return seen;
    const refused = expect(steps["topik:study"], "current");
    if (refused) return refused;
    const eligible = heldAllowed({
      studyStatus: steps["topik:study"].status,
      registerAttempts: await ctx.tx.attemptCount(ctx.checklistId, "topik:register"),
      cycleRegistration: (await cycleOf(ctx.tx, ctx.journeyId)).registration !== null,
    });
    if (!eligible) return fail("STEP_NOT_OPEN");
    const outcome = topikScoreOutcome(v.level, await ctx.tx.topikTarget(ctx.checklistId));
    if (outcome === "below_target") return fail("BELOW_TARGET");
    // Study first: its effect completes Study, Register and Test; then the score completes Score.
    for (const key of held) await write(ctx, steps[key], "topik_certificate_held", {}, v.requestId);
    await write(ctx, steps["topik:score"], "topik_score", score, v.requestId, outcome);
    return wrote(ctx.journeyId);
  });

/** Mark test taken: from the current-cycle session's test date (09.4 rule). */
export const confirmTopikTest = (raw: unknown, deps: Deps) =>
  act("confirm_topik_test", schemas.confirmTopikTest, raw, deps, async (ctx, v) => {
    const steps = stepsOf(ctx.list, "topik", TOPIK);
    if (isDone(steps)) return steps;
    const seen = await replay(ctx, v.requestId, [{ stepKey: "topik:test", kind: "topik_test", details: {} }]);
    if (seen) return seen;
    const refused = expect(steps["topik:test"], "current");
    if (refused) return refused;
    const sessionId = z.object({ sessionId: z.string() }).safeParse((await cycleOf(ctx.tx, ctx.journeyId)).registration?.details);
    const session = sessionId.success ? await ctx.tx.sessionForShare(sessionId.data.sessionId) : null;
    if (!session) return fail("STEP_NOT_OPEN");
    if (ctx.today < session.testDate) return { ok: false, error: "NOT_YET_OPEN", opensOn: session.testDate };
    await write(ctx, steps["topik:test"], "topik_test", {}, v.requestId);
    return wrote(ctx.journeyId);
  });

/** Retake exactly where the student's is (feature doc 28.2 Rules), on the step that showed it. */
export const retakeTopik = (raw: unknown, deps: Deps) =>
  act("retake_topik", schemas.retakeTopik, raw, deps, async (ctx, v) => {
    const steps = stepsOf(ctx.list, "topik", TOPIK);
    if (isDone(steps)) return steps;
    const seen = await replay(ctx, v.requestId, [{ stepKey: v.stepKey, kind: "topik_retake", details: {} }]);
    if (seen) return seen;
    // Only a score of this cycle (after the last retake) counts.
    const level = topikScoreDetailsSchema.safeParse((await cycleOf(ctx.tx, ctx.journeyId)).score?.details);
    const refused = retakeRefusal(v.stepKey, {
      status: (key) => steps[key].status,
      uploadAttempts: await ctx.tx.attemptCount(ctx.checklistId, "topik:upload"),
      cycleScoreBelowTarget:
        level.success && topikScoreOutcome(level.data.level, await ctx.tx.topikTarget(ctx.checklistId)) === "below_target",
    });
    if (refused) return fail(refused);
    await write(ctx, steps[v.stepKey], "topik_retake", {}, v.requestId);
    return wrote(ctx.journeyId);
  });

// --- Bank balance --------------------------------------------------------------------------------

export const confirmBankStep = (raw: unknown, deps: Deps) =>
  act("confirm_bank_step", schemas.confirmBankStep, raw, deps, async (ctx, v) => {
    const steps = stepsOf(ctx.list, "bank-balance", BANK);
    if (isDone(steps)) return steps;
    const seen = await replay(ctx, v.requestId, [{ stepKey: v.stepKey, kind: "step_confirmed", details: {} }]);
    if (seen) return seen;
    const refused = expect(steps[v.stepKey], "current");
    if (refused) return refused;
    await write(ctx, steps[v.stepKey], "step_confirmed", {}, v.requestId);
    return wrote(ctx.journeyId);
  });

/** Same Save rule as mobile runBankReport: Plan completed, task open; Save completes at the target. */
export const addBankReport = (raw: unknown, deps: Deps) =>
  act("add_bank_report", schemas.addBankReport, raw, deps, async (ctx, v) => {
    const steps = stepsOf(ctx.list, "bank-balance", BANK);
    if (isDone(steps)) return steps;
    const prior = await ctx.tx.reportByRequest(ctx.journeyId, v.requestId);
    if (prior)
      return prior.reportedBy === ctx.staffId && prior.amountMmk === v.amountMmk && prior.owner === v.owner
        ? { ok: true }
        : fail("REQUEST_REUSED");
    if (taskOf(ctx.list, "bank-balance")?.status === "completed") return fail("STALE");
    if (steps["bank-balance:plan"].status !== "completed") return fail("STEP_NOT_OPEN");

    await ctx.tx.insertReport({ journeyId: ctx.journeyId, amountMmk: v.amountMmk, owner: v.owner, reportedBy: ctx.staffId, requestId: v.requestId });
    const save = steps["bank-balance:save"];
    if (save.status === "current" && bankTargetMet(v.amountMmk, await ctx.tx.bankTarget(ctx.checklistId))) {
      // The journey is locked (act); its stage was read after the lock.
      const outcomeOf = await outcomesOf(ctx.tx, ctx.journeyId, ctx.checklistId);
      const completed = { ...ctx.list, steps: ctx.list.steps.map((s) => (s.id === save.id ? { ...s, status: "completed" as const } : s)) };
      const after = settle(completed, save.id, { unlock: true, outcomeOf });
      const order = orderOf(ctx.list);
      await ctx.tx.apply({
        journeyId: ctx.journeyId,
        ...diff(ctx.list, after),
        currentStage: stageWrite(ctx, stageAfter(ctx, after, order, ctx.checklistId), order),
      });
    }
    return wrote(ctx.journeyId);
  });

/**
 * Staff-added, not the last report left, before Hold is confirmed (lead call: a removal never changes
 * Hold or parent support after the fact); matched on this journey only. Never reopens Save. A retry by
 * the staff who removed it is ok; removed by someone else → STALE.
 */
export const removeBankReport = (raw: unknown, deps: Deps) =>
  act("remove_bank_report", schemas.removeBankReport, raw, deps, async (ctx, v) => {
    const report = await ctx.tx.lockReport(ctx.journeyId, v.reportId);
    if (!report) return fail("NOT_FOUND");
    if (report.removedBy !== null) return report.removedBy === ctx.staffId ? { ok: true } : fail("STALE");
    if (stepOf(ctx.list, "bank-balance:hold")?.status === "completed") return fail("NOT_REMOVABLE");
    if (!report.byStaff || report.othersLeft === 0) return fail("NOT_REMOVABLE");
    await ctx.tx.removeReport(v.reportId, ctx.staffId);
    return wrote(ctx.journeyId);
  });

// --- SQL ----------------------------------------------------------------------------------------

const sql = Prisma.sql;

export function sqlLongTermEntriesTx(run: RunSql): LongTermEntriesTx {
  return {
    ...sqlTopikStaffTx(run),
    bankTarget: (checklistId) => checklistBankTarget(run, checklistId),
    async reportByRequest(journeyId, id) {
      const [row] = await run(sql`
        SELECT b.amount_mmk::text AS "amountMmk", b.owner, b.reported_by AS "reportedBy" FROM bank_balance_reports b
        WHERE b.journey_id = ${journeyId} AND b.request_id = ${id}::uuid`);
      return row
        ? z.object({ amountMmk: z.string().transform(Number), owner: z.string(), reportedBy: z.number().int() }).parse(row)
        : null;
    },
    async insertReport(r) {
      await run(sql`
        INSERT INTO bank_balance_reports (journey_id, amount_mmk, owner, reported_by, request_id)
        VALUES (${r.journeyId}, ${r.amountMmk}::bigint, ${r.owner}, ${r.reportedBy}::int, ${r.requestId}::uuid)
        RETURNING id`);
    },
    async lockReport(journeyId, reportId) {
      const [row] = await run(sql`
        SELECT w.role IN ('admin', 'super_admin') AS "byStaff", b.removed_by AS "removedBy"
        FROM bank_balance_reports b JOIN users w ON w.id = b.reported_by
        WHERE b.id = ${reportId}::uuid AND b.journey_id = ${journeyId}
        FOR UPDATE OF b`);
      if (!row) return null;
      const r = z.object({ byStaff: z.boolean(), removedBy: z.number().int().nullable() }).parse(row);
      // Its own statement after the lock (journey lock held: no report is added meanwhile).
      const [left] = await run(sql`
        SELECT count(*)::int AS n FROM bank_balance_reports b
        WHERE b.journey_id = ${journeyId} AND b.removed_at IS NULL AND b.id <> ${reportId}::uuid`);
      return { ...r, othersLeft: z.object({ n: z.number().int() }).parse(left).n };
    },
    async removeReport(reportId, staffId) {
      // removed_at is set by the trigger (write time).
      await run(sql`
        UPDATE bank_balance_reports SET removed_at = now(), removed_by = ${staffId}::int
        WHERE id = ${reportId}::uuid AND removed_at IS NULL RETURNING id`);
    },
  };
}

export const dbLongTermEntriesStore: LongTermEntriesStore = {
  transact: (fn) => dbTransact((run) => fn(sqlLongTermEntriesTx(run))),
};
