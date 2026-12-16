import "server-only";
import { z } from "zod";
import type {
  LongTermEnteredBy,
  LongTermGoals,
  LongTermSession,
  LongTermStep,
  LongTermUpload,
} from "@/features/students/types/long-term-goals";
import {
  opensOnForRead,
  topikScoreOutcome,
  yangonToday,
  type WorkflowStatus,
} from "@/shared/checklist/status";
import { bankTarget, type BankTarget, type TopikTarget } from "@/shared/goals/targets";
import { Prisma } from "./generated/prisma/client";
import { defaultR2, viewLink, type R2Reader } from "./r2";
import { prop } from "./pg-errors";
import { runDb, type RunSql } from "./sql";
import { heldAllowed, retakeRefusal, type RetakeKey } from "./long-term-entries";
import { readUploadTarget } from "./long-term-uploads";
import { uploadFileRules } from "./staff-upload-steps";
import { checklistTopikTarget } from "./step-records";
import { currentRegistrations } from "./topik-current-registrations";
import { pastExamsOf, type PastExamFact } from "./topik-past-exams";

// Long-term goals card (09.3, feature doc 09 "09.3 Long-term goals card"): TOPIK and bank for one
// student, staff only, from the active checklist plus the journey's records across its checklists.

const headers = { "Cache-Control": "no-store" };

type LogError = (line: string, error: unknown) => void;
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

/** A top-level step; doneAt/doneBy set only when completed (28.2 done-by rule, in the SQL). */
export type StepFact = LongTermStep & { opensAt: string | null };
const shownStep = ({ key, status, doneAt, doneBy }: StepFact): LongTermStep => ({ key, status, doneAt, doneBy });

export type SlipFileFact = { id: string; name: string; mimeType: string; storageKey: string };

/** What the reader loads for one student (everything scoped to that student's active journey). */
export type LongTermFacts = {
  topik: null | {
    target: TopikTarget | null;
    steps: StepFact[];
    currentRegistrationId: string | null;
    currentScoreId: string | null;
    heldInCycle: boolean;
    cycleScoreLevel: number | null;
    registrations: {
      id: string;
      sentAt: string;
      session: LongTermSession | null;
      slip: { attempt: number; files: SlipFileFact[] } | null;
      retakeFollowed: boolean;
      enteredBy: LongTermEnteredBy;
    }[];
    scores: { id: string; level: number; totalScore: number | null; recordedAt: string; enteredBy: LongTermEnteredBy }[];
    certificateStatus: WorkflowStatus | null;
    upload: LongTermUpload | null;
    /** Attempts on the active checklist's topik:upload / topik:register (the Retake and held rules). */
    uploadAttempts: number;
    registerAttempts: number;
    /** 36.2: topik:register's id and config (the slip's file rules); absent or null without the step. */
    registerRules?: { stepId: string; config: unknown } | null;
  };
  bank: null | {
    target: BankTarget | null;
    /** Newest first, not removed (28.2). */
    reports: {
      id: string;
      amountMmk: number;
      owner: "father" | "mother" | "mine" | "joint";
      reportedAt: string;
      enteredBy: LongTermEnteredBy;
    }[];
    steps: StepFact[];
    saveCompletedAt: string | null;
    /** completed_at of bank-balance:hold on the active checklist; null while Hold is not completed. */
    holdCompletedAt: string | null;
    papers: { status: WorkflowStatus; issuedOn: string | null } | null;
    upload: LongTermUpload | null;
  };
  /** 09.5: staff-entered past exams (student-scoped, any journey), newest test date first. */
  pastExams: PastExamFact[];
};

export type LongTermReader = {
  /** null: no such student. A student with no active checklist: both sections null (pastExams still read). */
  facts(studentId: number): Promise<LongTermFacts | null>;
};

export type LongTermDeps = {
  getStaff: () => Promise<{ userId: number } | null>;
  reader: LongTermReader;
  r2?: () => R2Reader;
  logError?: LogError;
  today?: () => string;
};

const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));

export async function getLongTermGoals(studentId: number, deps: LongTermDeps): Promise<LongTermGoals | null> {
  const facts = await deps.reader.facts(studentId);
  if (!facts) return null;
  const today = (deps.today ?? yangonToday)();
  const sign = (file: SlipFileFact) =>
    viewLink(file.id, file.storageKey, file.mimeType, deps.r2 ?? defaultR2, deps.logError ?? defaultLogError);
  return {
    topik: facts.topik && (await buildTopik(facts.topik, today, sign)),
    bank: facts.bank && buildBank(facts.bank),
    pastExams: await Promise.all(
      facts.pastExams.map(async ({ file, ...exam }) => ({
        ...exam,
        file: file && { name: file.name, url: (await sign(file)).url },
      })),
    ),
  };
}

/** Under a known MMK goal (no goal, no target or no rate: never "below"). */
const belowTarget = (amountMmk: number, target: BankTarget | null) =>
  target !== null && target.source !== "none" && target.mmk !== null && amountMmk < target.mmk;

function buildBank(b: BankFacts): NonNullable<LongTermGoals["bank"]> {
  // Mobile rule (meetta-v3 server/bank buildBankBalance): lower than the previous report, both made
  // after Save completed; reports from before Save never raise it.
  const afterSave = (reportedAt: string) => b.saveCompletedAt !== null && reportedAt >= b.saveCompletedAt;
  const reports = b.reports.map((r, i) => {
    const previous = b.reports[i + 1];
    return {
      ...r,
      change: previous ? r.amountMmk - previous.amountMmk : null,
      lowerThanLast:
        previous !== undefined && afterSave(previous.reportedAt) && afterSave(r.reportedAt) && r.amountMmk < previous.amountMmk,
      // 28.2: staff remove only staff-added reports, never the last one left, and not once Hold is completed
      // (as removeBankReport).
      removable: r.enteredBy.role === "staff" && b.reports.length > 1 && b.holdCompletedAt === null,
    };
  });
  const [first] = b.reports;
  const latest = first && { id: first.id, amountMmk: first.amountMmk, owner: first.owner, reportedAt: first.reportedAt };
  const latestBelow = latest !== undefined && belowTarget(latest.amountMmk, b.target);
  // Judged when Hold was confirmed: the latest report made at or before that moment (later ones don't count).
  const holdAt = b.holdCompletedAt;
  const atHold = holdAt === null ? undefined : b.reports.find((r) => r.reportedAt <= holdAt);
  return {
    target: b.target,
    latest: latest ? { ...latest, belowTarget: latestBelow } : null,
    reports,
    holdBelowTarget: atHold !== undefined && belowTarget(atHold.amountMmk, b.target),
    papers: b.papers,
    steps: b.steps.map(shownStep),
    upload: b.upload,
  };
}

type TopikFacts = NonNullable<LongTermFacts["topik"]>;

const RETAKE_KEYS: readonly string[] = ["topik:test", "topik:score", "topik:upload"] satisfies RetakeKey[];
const isRetakeKey = (key: string): key is RetakeKey => RETAKE_KEYS.includes(key);

/** canRetake / canHold by the same predicates the staff actions use (long-term-entries.ts). */
function eligibility(t: TopikFacts): { canRetake: boolean; canHold: boolean } {
  const status = (key: string) => t.steps.find((s) => s.key === key)?.status ?? "locked";
  const current = t.steps.find((s) => s.status !== "completed");
  const cycleScore = t.scores.find((s) => s.id === t.currentScoreId);
  return {
    canRetake:
      !!current &&
      isRetakeKey(current.key) &&
      retakeRefusal(current.key, {
        status,
        uploadAttempts: t.uploadAttempts,
        cycleScoreBelowTarget: !!cycleScore && topikScoreOutcome(cycleScore.level, t.target) === "below_target",
      }) === null,
    canHold: heldAllowed({
      studyStatus: status("topik:study"),
      registerAttempts: t.registerAttempts,
      cycleRegistration: t.currentRegistrationId !== null,
    }),
  };
}
type BankFacts = NonNullable<LongTermFacts["bank"]>;
type Sign = (file: SlipFileFact) => Promise<{ url: string | null; expiresAt: string | null }>;

async function buildTopik(t: TopikFacts, today: string, sign: Sign): Promise<NonNullable<LongTermGoals["topik"]>> {
  const session = t.registrations.find((r) => r.id === t.currentRegistrationId)?.session ?? null;
  const dates = session && { testDate: session.testDate, scoreReleaseOn: session.scoreReleaseOn };
  const step = t.steps.find((s) => s.status !== "completed") ?? t.steps.at(-1);
  return {
    target: t.target,
    step: step ? { key: step.key, status: step.status, opensOn: opensOnForRead(step.opensAt, dates, today) } : null,
    session,
    held: t.heldInCycle ? { level: t.cycleScoreLevel } : null,
    registrations: await Promise.all(
      t.registrations.map(async (r) => ({
        ...r,
        slip: r.slip && {
          attempt: r.slip.attempt,
          files: await Promise.all(
            r.slip.files.map(async (f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, ...(await sign(f)) })),
          ),
        },
      })),
    ),
    // Q19: derived against the current target, never the stored outcome.
    scores: t.scores.map((s) => ({ ...s, outcome: topikScoreOutcome(s.level, t.target) })),
    certificate: t.certificateStatus && { status: t.certificateStatus },
    steps: t.steps.map(shownStep),
    currentRegistrationId: t.currentRegistrationId,
    currentScoreId: t.currentScoreId,
    upload: t.upload,
    registerSlip: registerSlipOf(t),
    ...eligibility(t),
  };
}

/**
 * 36.2: the Register / Change session dialog's optional slip: Register current (or locked only because
 * Study is current: the first Register), or the 28.2 fix window
 * (Register completed, Test not completed, no certificate held in the cycle), with a type the step allows.
 * Display only; recordTopikStudent re-checks under the lock.
 */
function registerSlipOf(t: TopikFacts) {
  const status = (key: string) => t.steps.find((s) => s.key === key)?.status ?? "locked";
  const register = status("topik:register");
  // The first Register: locked only because Study is current (the staff Register marks Study done).
  const first = register === "locked" && status("topik:study") === "current";
  const fix = register === "completed" && status("topik:test") !== "completed" && !t.heldInCycle;
  if (!t.registerRules || !(register === "current" || first || fix)) return null;
  const rules = uploadFileRules(t.registerRules.config);
  if (rules.formats.length === 0) return null;
  return { stepId: t.registerRules.stepId, formats: rules.formats, maxBytes: rules.maxFileBytes, minFiles: rules.minimumFiles, maxFiles: rules.maxFiles };
}

// --- SQL reader ------------------------------------------------------------------------------------

const sql = Prisma.sql;
const iso = z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString());
const num = z.union([z.number(), z.string(), z.bigint()]).transform(Number);
const status = z.enum(["locked", "current", "submitted", "changes_requested", "completed"]);
const date = (column: string) => sql`to_char(${Prisma.raw(column)}, 'YYYY-MM-DD')`;
/** The writer: role and, for staff only, the name. */
const writer = sql`w.role AS "writerRole", w.name::text AS "writerName"`;
const enteredBy = (r: { writerRole: string; writerName: string | null }): LongTermEnteredBy =>
  r.writerRole === "student" ? { role: "student", name: null } : { role: "staff", name: r.writerName };
/** step_records `r` newer than the journey's latest topik_retake (the current cycle, 09.1 rule). */
const inCycle = sql`r.recorded_at > COALESCE((SELECT max(x.recorded_at) FROM step_records x
  WHERE x.journey_id = r.journey_id AND x.kind = 'topik_retake'), '-infinity'::timestamptz)`;

const journeySchema = z.object({ journeyId: z.string().nullable(), checklistId: z.string().nullable() });
const stepSchema = z.object({
  id: z.string(),
  taskKey: z.enum(["topik", "bank-balance"]),
  key: z.string(),
  status,
  opensAt: z.string().nullable(),
  completedAt: iso.nullable(),
  doneByRole: z.string().nullable(),
  doneByName: z.string().nullable(),
});
const writerSchema = { writerRole: z.string(), writerName: z.string().nullable() };
const registrationSchema = z.object({
  id: z.string(),
  sentAt: iso,
  ...writerSchema,
  sessionId: z.string().nullable(),
  label: z.string().nullable(),
  testDate: z.string().nullable(),
  scoreReleaseOn: z.string().nullable(),
  retired: z.boolean().nullable(),
  attempt: z.number().int().nullable(),
  files: z.array(z.object({ id: z.string(), name: z.string(), mimeType: z.string(), storageKey: z.string() })),
  retakeFollowed: z.boolean(),
  current: z.boolean(),
});
const scoreSchema = z.object({
  id: z.string(),
  details: z.object({ level: z.number().int(), totalScore: z.number().int().optional() }),
  recordedAt: iso,
  ...writerSchema,
  inCycle: z.boolean(),
});
const owner = z.enum(["father", "mother", "mine", "joint"]);

/** Every read is scoped to the student's active journey (and its active checklist for steps). */
export function sqlLongTermReader(run: RunSql): LongTermReader {
  return {
    async facts(studentId) {
      const [row] = await run(sql`
        SELECT j.id AS "journeyId", j.active_checklist_id::text AS "checklistId"
        FROM users u LEFT JOIN student_journeys j ON j.student_id = u.id AND j.status = 'active'
        WHERE u.id = ${studentId}::int AND u.role = 'student'`);
      if (!row) return null;
      const { journeyId, checklistId } = journeySchema.parse(row);
      const pastExams = await pastExamsOf(run, studentId);
      if (!journeyId || !checklistId) return { topik: null, bank: null, pastExams };
      const steps = z.array(stepSchema).parse(
        await run(sql`
          SELECT s.id::text, t.task_key AS "taskKey", s.step_key AS key, s.status::text AS status,
            s.config->>'opensAt' AS "opensAt", s.completed_at AS "completedAt",
            d.role AS "doneByRole", d.name AS "doneByName"
          FROM student_checklist_tasks ct
            JOIN tasks t ON t.id = ct.task_id AND t.journey_id = ct.journey_id AND t.task_key IN ('topik', 'bank-balance')
            JOIN task_steps s ON s.task_id = t.id AND s.parent_step_id IS NULL
            ${doneBy}
          WHERE ct.checklist_id = ${checklistId}::uuid AND ct.journey_id = ${journeyId}
          ORDER BY s.sort_order, s.step_key`),
      );
      const topikSteps = steps.filter((s) => s.taskKey === "topik");
      const bankSteps = steps.filter((s) => s.taskKey === "bank-balance");
      return {
        topik: topikSteps.length ? await topikFacts(run, journeyId, checklistId, topikSteps) : null,
        bank: bankSteps.length ? await bankFacts(run, journeyId, checklistId, bankSteps) : null,
        pastExams,
      };
    },
  };
}

type StepRow = z.infer<typeof stepSchema>;

/**
 * 28.2 done-by (same rule as mobile): on a completed step (`s` of task `t`), the writer of the first
 * write at or after its completed_at (mirrors meetta-v3 server/steps/records.ts). A write is a
 * step_records row on that step key in the journey; for Study also a
 * topik_registration on the task's Register; for Save also a bank report (removed ones too). A retake
 * clears completed_at, so only the current cycle counts.
 */
export const doneBy = sql`LEFT JOIN LATERAL (
    SELECT w.role::text AS role, w.name::text AS name FROM (
      SELECT r.recorded_at AS at, r.id, r.recorded_by AS writer FROM step_records r
        JOIN task_steps rs ON rs.id = r.task_step_id
      WHERE r.journey_id = t.journey_id AND r.recorded_at >= s.completed_at
        AND (rs.step_key = s.step_key
          OR (s.step_key = 'topik:study' AND rs.step_key = 'topik:register' AND r.kind = 'topik_registration'))
      UNION ALL
      SELECT b.reported_at, b.id, b.reported_by FROM bank_balance_reports b
      WHERE s.step_key = 'bank-balance:save' AND b.journey_id = t.journey_id AND b.reported_at >= s.completed_at
    ) x JOIN users w ON w.id = x.writer
    ORDER BY x.at, x.id LIMIT 1
  ) d ON s.status = 'completed'`;

const stepFact = (s: StepRow): StepFact => {
  const done = s.status === "completed";
  return {
    key: s.key,
    status: s.status,
    opensAt: s.opensAt,
    doneAt: done ? s.completedAt : null,
    doneBy: done && s.doneByRole ? enteredBy({ writerRole: s.doneByRole, writerName: s.doneByName }) : null,
  };
};

/** 36.2: the active checklist's topik:register id and config, or null. */
async function registerRulesOf(run: RunSql, checklistId: string) {
  const [row] = await run(sql`
    SELECT s.id::text AS "stepId", s.config
    FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id AND t.task_key = 'topik'
      JOIN task_steps s ON s.task_id = t.id AND s.step_key = 'topik:register'
    WHERE ct.checklist_id = ${checklistId}::uuid`);
  return row ? z.object({ stepId: z.string(), config: z.unknown() }).parse(row) : null;
}

async function topikFacts(run: RunSql, journeyId: string, checklistId: string, steps: StepRow[]): Promise<TopikFacts> {
  // Registrations across the journey's checklists by step key. The slip is the submission named by the
  // record on that same register step, and its files are this journey's only.
  const registrations = z.array(registrationSchema).parse(
    await run(sql`
      WITH ${currentRegistrations}
      SELECT r.id::text, r.recorded_at AS "sentAt", ${writer},
        ts.id::text AS "sessionId", ts.label, ${date("ts.test_date")} AS "testDate",
        ${date("ts.score_release_on")} AS "scoreReleaseOn", ts.retired_at IS NOT NULL AS retired,
        sub.attempt,
        COALESCE((SELECT json_agg(json_build_object('id', e.id, 'name', e.name, 'mimeType', e.mime_type,
            'storageKey', e.storage_key) ORDER BY f.sort_order)
          FROM submission_file f JOIN evidence_files e ON e.id = f.evidence_file_id AND e.journey_id = f.journey_id
          WHERE f.submission_id = sub.id AND f.journey_id = r.journey_id), '[]'::json) AS files,
        EXISTS (SELECT 1 FROM step_records x WHERE x.journey_id = r.journey_id AND x.kind = 'topik_retake'
          AND x.recorded_at > r.recorded_at) AS "retakeFollowed",
        EXISTS (SELECT 1 FROM current_registration c WHERE c.journey_id = r.journey_id AND c.id = r.id) AS current
      FROM step_records r
        JOIN task_steps s ON s.id = r.task_step_id AND s.task_id = r.task_id AND s.step_key = 'topik:register'
        JOIN users w ON w.id = r.recorded_by
        LEFT JOIN topik_sessions ts ON ts.id::text = r.details->>'sessionId'
        LEFT JOIN submission sub ON sub.id::text = r.details->>'submissionId'
          AND sub.task_step_id = r.task_step_id AND sub.task_id = r.task_id
      WHERE r.journey_id = ${journeyId} AND r.kind = 'topik_registration'
      ORDER BY r.recorded_at DESC, r.id DESC`),
  );
  const scores = z.array(scoreSchema).parse(
    await run(sql`
      SELECT r.id::text, r.details, r.recorded_at AS "recordedAt", ${writer}, ${inCycle} AS "inCycle"
      FROM step_records r
        JOIN task_steps s ON s.id = r.task_step_id AND s.task_id = r.task_id AND s.step_key = 'topik:score'
        JOIN users w ON w.id = r.recorded_by
      WHERE r.journey_id = ${journeyId} AND r.kind = 'topik_score'
      ORDER BY r.recorded_at DESC, r.id DESC`),
  );
  const [held] = await run(sql`
    SELECT EXISTS (SELECT 1 FROM step_records r WHERE r.journey_id = ${journeyId}
      AND r.kind = 'topik_certificate_held' AND ${inCycle}) AS held`);
  return {
    target: await checklistTopikTarget(run, checklistId),
    steps: steps.map(stepFact),
    currentRegistrationId: registrations.find((r) => r.current)?.id ?? null,
    currentScoreId: scores.find((s) => s.inCycle)?.id ?? null,
    heldInCycle: z.object({ held: z.boolean() }).parse(held).held,
    cycleScoreLevel: scores.find((s) => s.inCycle)?.details.level ?? null,
    registrations: registrations.map((r) => ({
      id: r.id,
      sentAt: r.sentAt,
      session:
        r.sessionId && r.testDate && r.scoreReleaseOn
          ? { id: r.sessionId, label: r.label, testDate: r.testDate, scoreReleaseOn: r.scoreReleaseOn, retired: r.retired === true }
          : null,
      slip: r.attempt === null ? null : { attempt: r.attempt, files: r.files },
      retakeFollowed: r.retakeFollowed,
      enteredBy: enteredBy(r),
    })),
    scores: scores.map((s) => ({
      id: s.id,
      level: s.details.level,
      totalScore: s.details.totalScore ?? null,
      recordedAt: s.recordedAt,
      enteredBy: enteredBy(s),
    })),
    certificateStatus: steps.find((s) => s.key === "topik:upload")?.status ?? null,
    upload: await uploadOf(run, checklistId, "topik:upload"),
    registerRules: await registerRulesOf(run, checklistId),
    ...(await attemptCounts(run, checklistId)),
  };
}

async function bankFacts(run: RunSql, journeyId: string, checklistId: string, steps: StepRow[]): Promise<BankFacts> {
  const [t] = await run(sql`
    SELECT up.bank_proof_krw AS "programKrw", ro.bank_proof_capital_krw AS "capitalKrw",
      ro.bank_proof_regional_krw AS "regionalKrw", un.region,
      (SELECT cr.per_krw::float8 FROM currency_rates cr WHERE cr.currency = 'MMK') AS rate
    FROM student_checklists c
      LEFT JOIN university_programs up ON up.id = c.university_program_id
      LEFT JOIN universities un ON un.id = up.university_id
      LEFT JOIN routes ro ON ro.id = c.route_id
    WHERE c.id = ${checklistId}::uuid AND c.journey_id = ${journeyId}`);
  const inputs = z
    .object({
      programKrw: num.nullable(),
      capitalKrw: num.nullable(),
      regionalKrw: num.nullable(),
      region: z.string().nullable(),
      rate: z.number().nullable(),
    })
    .parse(t);
  // 28.2: removed reports are left out of every read (trend, latest, hold judgement, removable).
  const reports = z.array(z.object({ id: z.string(), amountMmk: num, owner, reportedAt: iso, ...writerSchema })).parse(
    await run(sql`
      SELECT b.id::text, b.amount_mmk AS "amountMmk", b.owner, b.reported_at AS "reportedAt", ${writer}
      FROM bank_balance_reports b JOIN users w ON w.id = b.reported_by
      WHERE b.journey_id = ${journeyId} AND b.removed_at IS NULL
      ORDER BY b.reported_at DESC, b.id DESC`),
  );
  const step = (key: string) => steps.find((s) => s.key === key);
  const save = step("bank-balance:save");
  const upload = step("bank-balance:upload");
  const hold = step("bank-balance:hold");
  let papers: BankFacts["papers"] = null;
  if (upload) {
    // issued_on is written on the bank certificate's files only (09.0 review).
    const [issued] = await run(sql`
      SELECT ${date("max(e.issued_on)")} AS "issuedOn" FROM evidence_files e
      WHERE e.task_step_id = ${upload.id}::uuid AND e.journey_id = ${journeyId}`);
    papers = { status: upload.status, issuedOn: z.object({ issuedOn: z.string().nullable() }).parse(issued).issuedOn };
  }
  return {
    target: bankTarget({
      programKrw: inputs.programKrw,
      routeCapitalKrw: inputs.capitalKrw,
      routeRegionalKrw: inputs.regionalKrw,
      region: inputs.region,
      mmkPerKrw: inputs.rate,
    }),
    reports: reports.map(({ writerRole, writerName, ...r }) => ({ ...r, enteredBy: enteredBy({ writerRole, writerName }) })),
    steps: steps.map(stepFact),
    saveCompletedAt: save?.status === "completed" ? save.completedAt : null,
    holdCompletedAt: hold?.status === "completed" ? hold.completedAt : null,
    papers,
    upload: await uploadOf(run, checklistId, "bank-balance:upload"),
  };
}

async function attemptCounts(run: RunSql, checklistId: string) {
  const [row] = await run(sql`
    SELECT count(a.id) FILTER (WHERE s.step_key = 'topik:upload')::int AS "uploadAttempts",
      count(a.id) FILTER (WHERE s.step_key = 'topik:register')::int AS "registerAttempts"
    FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
      JOIN submission a ON a.task_step_id = s.id
    WHERE ct.checklist_id = ${checklistId}::uuid`);
  return z.object({ uploadAttempts: z.number().int(), registerAttempts: z.number().int() }).parse(row);
}

/** 28.3: the upload dialog's facts (long-term-uploads readUploadTarget, re-checked by the action under the lock). */
async function uploadOf(run: RunSql, checklistId: string, stepKey: string): Promise<LongTermUpload | null> {
  const t = await readUploadTarget(run, checklistId, stepKey);
  return (
    t && {
      stepId: t.stepId,
      status: status.parse(t.status),
      formats: t.formats,
      maxFileBytes: t.maxFileBytes,
      waiting: t.waiting,
      papers: t.papers.map(({ id, code, title, required }) => ({ id, code, title, required })),
    }
  );
}

export const dbLongTermReader = sqlLongTermReader(runDb);

/** GET /api/students/[id]/long-term-goals: 401 without staff, 404 bad id or not a student, no-store. */
export async function longTermGoalsResponse(id: string, deps: LongTermDeps): Promise<Response> {
  if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return Response.json({ error: "not_found" }, { status: 404, headers });
  try {
    const body = await getLongTermGoals(studentId.data, deps);
    if (!body) return Response.json({ error: "not_found" }, { status: 404, headers });
    return Response.json(body, { headers });
  } catch (error) {
    (deps.logError ?? defaultLogError)(`long_term_goals.read_failed student=${studentId.data}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
