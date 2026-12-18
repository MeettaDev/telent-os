import "server-only";
import { z } from "zod";
import type { WorkflowStatus } from "@/shared/checklist/status";
import { recordSchemas, type RecordInput } from "@/shared/steps/record-kinds";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { runDb, type RunSql } from "./sql";
import { sendBlock, type SendBlock } from "./staff-upload-steps";
import { fillPlaceholders } from "./student-checklist";
import { latestRecord, readChecklist, sqlStepRecordTx, type RecordRow } from "./step-records";
import {
  deriveVisa,
  loadVisaFacts,
  visaAttemptsOf,
  type VisaAttempt,
  type VisaFacts,
  type VisaPaper,
} from "./visa-papers";
import { paperStatusOf, stageRequirement } from "./evidence-review-papers";

// The Visa card's read (feature doc 11.2, GET /api/students/[id]/visa): any staff member, the
// student's active checklist only, no case while the Visa task is locked or missing. Every rule is
// 09.0's: records through latestRecord (same-application run), paper statuses through deriveVisa
// (shared/visa/reuse.ts), the hand-in and Arrival tests through the guards' own SQL
// (attemptCount, taskActivity), so the card offers exactly what recordStepOutcome accepts.
// Staff fields (staffNote, record ids for expectedLatestId) are included: staff only.
// shortcut: reads run outside a transaction (in parallel), like the checklist read.

const sql = Prisma.sql;

/** 36.2 UAT: the active checklist's plan values that fill the send guidance (student-checklist fillPlaceholders). */
export type PlanFill = Parameters<typeof fillPlaceholders>[0];
const NO_PLAN: PlanFill = { school: null, course: null, level: null };
const planRow = z.object({
  school: z.string().nullable(),
  course: z.string().nullable(),
  level: z.string().nullable(),
  program_min_topik: z.number().nullable(),
  route_min_topik: z.number().nullable(),
});
const VISA_TASK = "visa-application";
const VISA_STEPS = ["visa-number", "tb-test", "visa-papers", "embassy-submit", "visa-result"] as const;
type VisaStepKey = (typeof VISA_STEPS)[number];

export type AttemptSummary = {
  id: string;
  attempt: number;
  status: "submitted" | "changes_requested" | "approved";
  submittedAt: string;
};

/** What the reader loads for the builder: raw rows, no rules applied. */
export type VisaCaseFacts = {
  task: { id: string; status: WorkflowStatus };
  steps: { id: string; key: string; status: WorkflowStatus }[];
  appointment: RecordRow | null;
  hospital: RecordRow | null;
  result: RecordRow | null;
  tbAttempt: AttemptSummary | null;
  /** Latest attempt on embassy-submit; any attempt means LOCKED_AFTER_HAND_IN. */
  embassyAttempt: AttemptSummary | null;
  /** 36.4: the latest step_confirmed on visa-papers (Finish papers' expectedLatestId); absent: none. */
  papersConfirmed?: RecordRow | null;
  /** 36.4: tb-test's config (acceptedHospitals); absent: none read. */
  tbConfig?: unknown;
  /** 36.2: embassy-submit's config and content (the send block); absent or null: none read. */
  embassyRules?: { config: unknown; content: unknown } | null;
  /** 36.2 UAT: the active checklist's plan values that fill the send guidance's placeholders; absent: fallbacks. */
  plan?: PlanFill | null;
  /** visa-papers task_papers (config raw: title, order, owner rule). */
  papers: { code: string; requirement: string; config: unknown }[];
  paperAttempts: VisaAttempt[];
  visaFacts: VisaFacts | null;
  /** Arrival has a record, attempt or completed step (the LOCKED_AFTER_ARRIVAL test). */
  arrivalHasActivity: boolean;
};

export type VisaCaseReader = {
  /** student false: no such student. facts null: no active checklist or no Visa task. */
  load(studentId: number, now: Date): Promise<{ student: boolean; facts: VisaCaseFacts | null }>;
};

type Base = { stepId: string; status: WorkflowStatus };
type Text = { en: string; mm: string };
type Shown<D> = { id: string; details: D; staffNote: string | null; recordedAt: string };
export type VisaResultShown = Shown<RecordInput<"visa_result">["details"]> & {
  outcome: RecordInput<"visa_result">["outcome"];
};

export type VisaCase = {
  taskId: string;
  taskStatus: WorkflowStatus;
  /** Latest visa_appointment embassyAt (ISO, +06:30), for the issue-date rule. */
  embassyAt: string | null;
  arrivalHasActivity: boolean;
  steps: {
    visaNumber: (Base & { appointment: Shown<RecordInput<"visa_appointment">["details"]> | null }) | null;
    tbTest:
      | (Base & {
          /** The chosen hospital (latest tb_hospital). */
          hospitalId: string | null;
          documentId: "tb-test";
          latestAttempt: AttemptSummary | null;
          /** 36.4: the latest tb_hospital id (Choose hospital's expectedLatestId); null: none. */
          latestRecordId: string | null;
          /** 36.4: the step config's acceptedHospitals (hospital ids, as the app). */
          acceptedHospitals: string[];
          /** 36.4: a send waits for review (the pill is hidden). */
          openAttempt: boolean;
        })
      | null;
    visaPapers:
      | (Base & {
          documentId: "visa-papers";
          counts: { approved: number; total: number; reused: number };
          openAttempt: boolean;
          flagged: boolean;
          latestAttempt: AttemptSummary | null;
          /** Latest issued_on (YYYY-MM-DD) of the approved `bank` paper: own attempt, else the reused source. */
          bankIssuedOn: string | null;
          /** 36.4: the latest step_confirmed id (Finish papers' expectedLatestId); null: none. */
          latestRecordId: string | null;
          /** 36.4: every required paper derives Approved (the student's finish-papers rule); else the pill is disabled. */
          requiredApproved: boolean;
        })
      | null;
    embassySubmit:
      | (Base & {
          documentId: "embassy-receipt";
          hasAttempt: boolean;
          handedInAt: string | null;
          latestAttempt: AttemptSummary | null;
          /** 36.2: the Send for student pill (null: hidden). */
          send: SendBlock | null;
        })
      | null;
    visaResult:
      | (Base & {
          result: VisaResultShown | null;
          /**
           * The result is More documents, the student sent papers after it, and staff decided
           * them (a waiting attempt makes the save fail PAPERS_WAITING): saving asks again.
           */
          resent: boolean;
        })
      | null;
  };
  /** Every visa-papers paper in config order (More documents checklist). */
  paperOptions: { code: string; title: Text }[];
};

/** A stored row that does not fit its schema; the code names the kind (no student data). */
class VisaCaseError extends Error {
  constructor(readonly code: string) {
    super(`Visa case row does not fit the contract: ${code}`);
  }
}

const shown = <D>(row: RecordRow, details: D): Shown<D> => ({
  id: row.id,
  details,
  staffNote: row.staffNote,
  recordedAt: row.recordedAt,
});

function appointmentOf(row: RecordRow | null) {
  if (!row) return null;
  const parsed = recordSchemas.visa_appointment.safeParse({ outcome: row.outcome, details: row.details });
  if (!parsed.success) throw new VisaCaseError("visa_appointment");
  return shown(row, parsed.data.details);
}

function resultOf(row: RecordRow | null): VisaResultShown | null {
  if (!row) return null;
  const parsed = recordSchemas.visa_result.safeParse({ outcome: row.outcome, details: row.details });
  if (!parsed.success) throw new VisaCaseError("visa_result");
  return { ...shown(row, parsed.data.details), outcome: parsed.data.outcome };
}

const paperConfig = z
  .object({
    order: z.number().nullish(),
    title: z.object({ en: z.string().nullish(), mm: z.string().nullish() }).nullish(),
  })
  .loose();

function paperOptionsOf(papers: VisaCaseFacts["papers"]) {
  return papers
    .map((p) => {
      const config = paperConfig.safeParse(p.config ?? {});
      const c = config.success ? config.data : {};
      const en = c.title?.en || p.code;
      return { code: p.code, title: { en, mm: c.title?.mm || en }, order: c.order ?? null };
    })
    .sort((a, b) =>
      a.order === b.order ? a.code.localeCompare(b.code) : a.order === null ? 1 : b.order === null ? -1 : a.order - b.order,
    )
    .map(({ code, title }) => ({ code, title }));
}

const newestFirst = (attempts: readonly VisaAttempt[]) => [...attempts].sort((a, b) => b.attempt - a.attempt);

function papersOf(f: VisaCaseFacts, status: WorkflowStatus) {
  const papers: VisaPaper[] = f.papers.map((p) => ({ id: p.code, ...p }));
  const derived = f.visaFacts ? deriveVisa(papers, f.paperAttempts, f.visaFacts, status === "completed") : new Map();
  const required = papers.filter((p) => stageRequirement(p.requirement, p.config) === "required");
  const of = (code: string) => derived.get(code);
  // 36.4: the finish rule derives as an open step (stepCompleted false), as the student's finish-papers.
  const open = f.visaFacts ? deriveVisa(papers, f.paperAttempts, f.visaFacts, false) : new Map();
  const latest = newestFirst(f.paperAttempts)[0];
  return {
    counts: {
      approved: required.filter((p) => of(p.code)?.status === "approved").length,
      total: required.length,
      reused: required.filter((p) => of(p.code)?.reusedFrom).length,
    },
    openAttempt: f.paperAttempts.some((a) => a.status === "submitted"),
    flagged: papers.some((p) => of(p.code)?.status === "changes_requested"),
    latestAttempt: latest
      ? { id: latest.id, attempt: latest.attempt, status: latest.status, submittedAt: latest.submittedAt }
      : null,
    bankIssuedOn: bankIssuedOnOf(f),
    latestRecordId: f.papersConfirmed?.id ?? null,
    requiredApproved: f.visaFacts !== null && required.every((p) => open.get(p.code)?.status === "approved"),
  };
}

/** From loadVisaFacts: the own attempt holding `bank` when its 08 status is approved, else the approved reuse source. */
function bankIssuedOnOf(f: VisaCaseFacts): string | null {
  if (!f.visaFacts) return null;
  const held = newestFirst(f.paperAttempts).find((a) => a.papers.includes("bank"));
  if (held) return paperStatusOf("bank", f.paperAttempts) === "approved" ? (f.visaFacts.issuedOn[`${held.id}:bank`] ?? null) : null;
  const source = f.visaFacts.config.bank?.reuse ? f.visaFacts.sources.bank : null;
  return source?.approved ? source.issuedOn : null;
}

/** The card from the loaded rows; null when the Visa task is locked. */
export function buildVisaCase(f: VisaCaseFacts): VisaCase | null {
  if (f.task.status === "locked") return null;
  const step = (key: VisaStepKey): Base | null => {
    const s = f.steps.find((x) => x.key === key);
    return s ? { stepId: s.id, status: s.status } : null;
  };
  const appointment = appointmentOf(f.appointment);
  const hospitalId = z.object({ hospitalId: z.string() }).safeParse(f.hospital?.details).data?.hospitalId ?? null;
  const num = step("visa-number");
  const tb = step("tb-test");
  const papers = step("visa-papers");
  const embassy = step("embassy-submit");
  const result = step("visa-result");
  const shownResult = resultOf(f.result);
  const papersView = papers && { ...papers, documentId: "visa-papers" as const, ...papersOf(f, papers.status) };
  const sentAt = papersView?.latestAttempt?.submittedAt;
  const resent =
    shownResult?.outcome === "more_documents" &&
    papersView?.status !== "submitted" &&
    !!sentAt &&
    new Date(sentAt).getTime() > new Date(shownResult.recordedAt).getTime();
  return {
    taskId: f.task.id,
    taskStatus: f.task.status,
    embassyAt: appointment?.details.embassyAt ?? null,
    arrivalHasActivity: f.arrivalHasActivity,
    steps: {
      visaNumber: num && { ...num, appointment },
      tbTest: tb && {
        ...tb,
        hospitalId,
        documentId: "tb-test",
        latestAttempt: f.tbAttempt,
        latestRecordId: f.hospital?.id ?? null,
        acceptedHospitals: acceptedHospitalsOf(f.tbConfig),
        openAttempt: f.tbAttempt?.status === "submitted",
      },
      visaPapers: papersView,
      embassySubmit: embassy && {
        ...embassy,
        documentId: "embassy-receipt",
        hasAttempt: f.embassyAttempt !== null,
        handedInAt: f.embassyAttempt?.submittedAt ?? null,
        latestAttempt: f.embassyAttempt,
        send: f.embassyRules
          ? sendBlock({ stepId: embassy.stepId, status: embassy.status, ...f.embassyRules }, fillPlaceholders(f.plan ?? NO_PLAN))
          : null,
      },
      visaResult: result && { ...result, result: shownResult, resent },
    },
    paperOptions: paperOptionsOf(f.papers),
  };
}

/** 36.4: tb-test's acceptedHospitals (ids), the student's own parse (meetta-v3 server/steps/actions.ts). */
const acceptedHospitalsOf = (config: unknown) =>
  z.object({ acceptedHospitals: z.array(z.string()).default([]) }).safeParse(config ?? {}).data?.acceptedHospitals ?? [];

/** 36.2: a step's config and content (the send block), or null. */
async function stepRulesOf(run: RunSql, stepId: string | undefined) {
  if (!stepId) return null;
  const [row] = await run(sql`SELECT s.config, s.content FROM task_steps s WHERE s.id = ${stepId}::uuid`);
  return row ? z.object({ config: z.unknown(), content: z.unknown() }).parse(row) : null;
}

// --- the SQL reader ------------------------------------------------------------------------------

const attemptRow = z.object({
  id: z.string(),
  attempt: z.number().int(),
  status: z.enum(["submitted", "changes_requested", "approved"]),
  submittedAt: z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString()),
});

async function latestAttemptOf(run: RunSql, stepId: string | undefined): Promise<AttemptSummary | null> {
  if (!stepId) return null;
  const [row] = await run(sql`
    SELECT a.id::text, a.attempt, a.status::text AS status, a.submitted_at AS "submittedAt"
    FROM submission a WHERE a.task_step_id = ${stepId}::uuid ORDER BY a.attempt DESC LIMIT 1`);
  return row ? attemptRow.parse(row) : null;
}

export function sqlVisaCaseReader(run: RunSql): VisaCaseReader {
  return {
    async load(studentId, now) {
      // The student's newest active journey; every later read is keyed by its ids.
      const [row] = await run(sql`
        SELECT j.id AS "journeyId", j.active_checklist_id::text AS "checklistId",
          -- 36.2 UAT: the plan values the send guidance's placeholders take (as the checklist header).
          c.plan_snapshot->>'university' AS school, c.plan_snapshot->>'program' AS course, c.plan_snapshot->>'topik' AS level,
          up.min_topik::float8 AS program_min_topik, ro.min_topik::float8 AS route_min_topik
        FROM users u
          LEFT JOIN LATERAL (SELECT id, active_checklist_id FROM student_journeys
            WHERE student_id = u.id AND status = 'active' ORDER BY created_at DESC LIMIT 1) j ON true
          LEFT JOIN student_checklists c ON c.id = j.active_checklist_id AND c.journey_id = j.id
          LEFT JOIN university_programs up ON up.id = c.university_program_id
          LEFT JOIN routes ro ON ro.id = c.route_id
        WHERE u.id = ${studentId}::int AND u.role = 'student'`);
      if (!row) return { student: false, facts: null };
      const at = z.object({ journeyId: z.string().nullable(), checklistId: z.string().nullable() }).parse(row);
      const plan = planRow.parse(row);
      if (!at.journeyId || !at.checklistId) return { student: true, facts: null };
      const { journeyId, checklistId } = at;

      const list = await readChecklist(run, checklistId);
      const task = list.tasks.find((t) => t.key === VISA_TASK);
      if (!task) return { student: true, facts: null };
      const base = { task: { id: task.id, status: task.status } };
      if (task.status === "locked") return { student: true, facts: { ...emptyFacts(), ...base } };

      const steps = list.steps
        .filter((s) => s.taskId === task.id && (VISA_STEPS as readonly string[]).includes(s.key))
        .map(({ id, key, status }) => ({ id, key, status }));
      const idOf = (key: VisaStepKey) => steps.find((s) => s.key === key)?.id;
      const tx = sqlStepRecordTx(run);
      const papersStep = idOf("visa-papers");
      // Arrival: the tasks whose prerequisites name visa-result (the guard's own selection).
      const arrival = list.tasks.filter((t) => t.prerequisites.some((p) => p.key === "visa-result"));
      const [appointment, hospital, result, tbAttempt, embassyAttempt, papers, paperAttempts, arrivalHasActivity, papersConfirmed] =
        await Promise.all([
          latestRecord(run, journeyId, "visa-number", "visa_appointment"),
          latestRecord(run, journeyId, "tb-test", "tb_hospital"),
          latestRecord(run, journeyId, "visa-result", "visa_result"),
          latestAttemptOf(run, idOf("tb-test")),
          latestAttemptOf(run, idOf("embassy-submit")),
          papersStep
            ? run(sql`
                SELECT p.paper_code AS code, p.requirement::text AS requirement, p.config
                FROM task_papers p WHERE p.task_step_id = ${papersStep}::uuid`).then((rows) =>
                z.array(z.object({ code: z.string(), requirement: z.string(), config: z.unknown() })).parse(rows),
              )
            : [],
          papersStep ? visaAttemptsOf(run, papersStep) : [],
          tx.taskActivity(arrival.map((t) => t.id)),
          latestRecord(run, journeyId, "visa-papers", "step_confirmed"),
        ]);
      return {
        student: true,
        facts: {
          ...base,
          steps,
          appointment,
          hospital,
          result,
          tbAttempt,
          embassyAttempt,
          embassyRules: await stepRulesOf(run, idOf("embassy-submit")),
          plan,
          papersConfirmed,
          tbConfig: (await stepRulesOf(run, idOf("tb-test")))?.config ?? null,
          papers,
          paperAttempts,
          // Needs the attempts: reuse sources and issue dates of the papers they hold.
          visaFacts: papersStep
            ? await loadVisaFacts(run, { journeyId, checklistId, stepId: papersStep }, paperAttempts, now)
            : null,
          arrivalHasActivity,
        },
      };
    },
  };
}

const emptyFacts = (): Omit<VisaCaseFacts, "task"> => ({
  steps: [],
  appointment: null,
  hospital: null,
  result: null,
  tbAttempt: null,
  embassyAttempt: null,
  papers: [],
  paperAttempts: [],
  visaFacts: null,
  arrivalHasActivity: false,
});

// --- entry points ---------------------------------------------------------------------------------

type GetStaff = () => Promise<{ userId: number } | null>;
type LogError = (line: string, error: unknown) => void;
type Deps = { getStaff: GetStaff; reader?: VisaCaseReader; now?: () => Date; logError?: LogError };

export type VisaCaseResult =
  | { ok: true; case: VisaCase | null }
  | { ok: false; code: "UNAUTHORIZED" | "NOT_FOUND" };

/** getVisaCase(studentId): staff session first; NOT_FOUND for a non-student id. */
export async function getVisaCase(
  studentId: number,
  { getStaff, reader = sqlVisaCaseReader(runDb), now = () => new Date() }: Deps,
): Promise<VisaCaseResult> {
  if (!(await getStaff())) return { ok: false, code: "UNAUTHORIZED" };
  const loaded = await reader.load(studentId, now());
  if (!loaded.student) return { ok: false, code: "NOT_FOUND" };
  return { ok: true, case: loaded.facts ? buildVisaCase(loaded.facts) : null };
}

const headers = { "Cache-Control": "no-store" };
// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

/** GET /api/students/[id]/visa → { case: VisaCase | null }; 401 without staff, 404 bad id or non-student. */
export async function visaCaseResponse(id: string, deps: Deps): Promise<Response> {
  if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return Response.json({ error: "not_found" }, { status: 404, headers });
  try {
    const r = await getVisaCase(studentId.data, deps);
    if (!r.ok)
      return r.code === "UNAUTHORIZED"
        ? Response.json({ error: "unauthorized" }, { status: 401, headers })
        : Response.json({ error: "not_found" }, { status: 404, headers });
    return Response.json({ case: r.case }, { headers });
  } catch (error) {
    const row = error instanceof VisaCaseError ? ` row=${error.code}` : "";
    (deps.logError ?? defaultLogError)(`visa.read_failed student=${studentId.data}${row}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
