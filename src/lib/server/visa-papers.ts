import "server-only";
import { z } from "zod";
import type { ReuseSource } from "@/features/students/types/review";
import { reviewDocumentOfStep } from "@/features/students/review-documents";
import { yangonToday, type WorkflowStatus } from "@/shared/checklist/status";
import {
  VISA_REUSE_SOURCES,
  anchorOf,
  bankFresh,
  derivePaperStatus,
  freshFrom,
  pickReuseSource,
  type DerivedPaper,
  type FreshAnchor,
  type PaperInput,
  type ReuseFacts,
} from "@/shared/visa/reuse";
import { historyOf, paperStatusOf, stageRequirement, type PaperHistory } from "./evidence-review-papers";
import { Prisma } from "./generated/prisma/client";
import { PAPER_ATTEMPTS, paperAttemptSchema } from "./plan-confirmation-papers";
import type { RunSql } from "./sql";
import { latestRecordSql } from "./step-records";

// visa-papers (09.0 builds, 11 specifies): each paper's derived status with the reuse option
// (shared/visa/reuse.ts), staff side. Same inputs as meetta-v3 server/evidence/visa-papers.ts:
// facts loaded from the active checklist (records through latestRecord), own attempts passed in so
// the decide can derive with its decision applied. Used by the review read, the decide close and
// step-records (away from More documents).

const sql = Prisma.sql;

/** An attempt as the derivation reads it: PaperHistory plus when it was sent (ISO). */
export type VisaAttempt = PaperHistory & { submittedAt: string };

export type VisaFacts = {
  today: string;
  anchor: FreshAnchor | null;
  moreDocuments: PaperInput["moreDocuments"];
  /** Per paper code: task_papers.config.reuseEarlierEvidence / requiresFreshIssueDate. */
  config: Record<string, { reuse: boolean; fresh: boolean }>;
  /** Per reusable paper code: its source on the active checklist (null: none). */
  sources: Record<string, PaperInput["source"]>;
  /** `${attemptId}:${code}` → latest issued_on of that paper's files in that attempt (fresh papers). */
  issuedOn: Record<string, string | null>;
};

/** `config`: task_papers.config (stageRequirement reads its owner rule). */
export type VisaPaper = { id: string; code: string; requirement: string; config?: unknown };

const holding = (attempts: readonly VisaAttempt[], code: string) =>
  [...attempts].sort((a, b) => b.attempt - a.attempt).find((a) => a.papers.includes(code)) ?? null;

/** Each paper's derived status (shared rule), by paper code. */
export function deriveVisa(
  papers: readonly VisaPaper[],
  attempts: readonly VisaAttempt[],
  facts: VisaFacts,
  stepCompleted: boolean,
): Map<string, DerivedPaper> {
  const out = new Map<string, DerivedPaper>();
  for (const p of papers) {
    const config = facts.config[p.code] ?? { reuse: false, fresh: false };
    const status = paperStatusOf(p.code, attempts);
    const held = holding(attempts, p.code);
    out.set(
      p.code,
      derivePaperStatus({
        code: p.code,
        reuse: config.reuse,
        requiresFreshIssueDate: config.fresh,
        stepCompleted,
        moreDocuments: facts.moreDocuments,
        own:
          held && status !== "to_do"
            ? {
                status,
                sentAt: new Date(held.submittedAt).toISOString(),
                issuedOn: config.fresh && status === "approved" ? (facts.issuedOn[`${held.id}:${p.code}`] ?? null) : null,
              }
            : null,
        source: config.reuse ? (facts.sources[p.code] ?? null) : null,
        anchor: facts.anchor,
        today: facts.today,
      }),
    );
  }
  return out;
}

/**
 * The visa-papers step status from derived papers: an open attempt keeps it submitted; every
 * required paper Approved (reused included) → completed; a required Fix needed → changes_requested;
 * else (a required paper To do) → current.
 */
export function visaStepStatus(
  papers: readonly VisaPaper[],
  derived: ReadonlyMap<string, DerivedPaper>,
  attempts: readonly VisaAttempt[],
): WorkflowStatus {
  if (attempts.some((a) => a.status === "submitted")) return "submitted";
  const required = papers.filter((p) => stageRequirement(p.requirement, p.config) === "required");
  const status = (p: VisaPaper) => derived.get(p.code)?.status ?? "to_do";
  if (required.every((p) => status(p) === "approved")) return "completed";
  return required.some((p) => status(p) === "changes_requested") ? "changes_requested" : "current";
}

/** The review read's label for a reuse source step. */
const SOURCE_LABELS: Record<string, ReuseSource> = {
  "passport-copy:upload": "passport",
  "legalized-papers:stage-embassy": "legalized",
  "tb-test": "tb",
  "topik:upload": "topik",
  "bank-balance:upload": "bank",
  "acceptance-tuition": "admission",
  "tuition-receipt": "tuition",
  "study-plan": "studyPlan",
};
export const reuseLabelOf = (stepKey: string) => {
  const source = SOURCE_LABELS[stepKey];
  return source ? { source, documentId: reviewDocumentOfStep(stepKey) } : null;
};

export const anchorDateOf = (anchor: FreshAnchor | null) =>
  anchor === null ? null : "embassyDate" in anchor ? anchor.embassyDate : anchor.requestDate;

const addYears = (day: string, years: number) => `${Number(day.slice(0, 4)) + years}${day.slice(4)}`;

/**
 * The issue-date window an Approve accepts: not in the future, not more than a year back; with an
 * anchor (visa bank) also fresh: from 30 days before the anchor, not after the embassy date.
 */
export function issueDateWindow(today: string, anchor: FreshAnchor | null | undefined) {
  const yearBack = addYears(today, -1);
  if (!anchor) return { min: yearBack, max: today, anchor: null };
  const date = anchorDateOf(anchor) ?? today;
  const from = freshFrom(date);
  const embassy = "embassyDate" in anchor;
  return {
    min: from > yearBack ? from : yearBack,
    max: embassy && anchor.embassyDate < today ? anchor.embassyDate : today,
    anchor: { kind: embassy ? ("embassy" as const) : ("request" as const), date },
  };
}

/** An Approve's issue date (09.0): missing → ISSUE_DATE_REQUIRED; future or more than a year back → ISSUE_DATE_INVALID. */
export function issueDateIssue(today: string, issuedOn: string | null | undefined) {
  if (!issuedOn) return "ISSUE_DATE_REQUIRED" as const;
  const { min, max } = issueDateWindow(today, null);
  return issuedOn > max || issuedOn < min ? ("ISSUE_DATE_INVALID" as const) : null;
}

/** 36.3: the visa bank's date, the same checks in the same order for staff Approve and the staff upload; then not fresh → EVIDENCE_TOO_OLD. */
export function visaBankIssueDate(today: string, anchor: FreshAnchor | null, issuedOn: string | null | undefined) {
  return issueDateIssue(today, issuedOn) ?? (bankFresh(issuedOn ?? null, anchor, today) ? null : ("EVIDENCE_TOO_OLD" as const));
}

// --- loading -------------------------------------------------------------------------------------

const configSchema = z.object({
  reuseEarlierEvidence: z.boolean().default(false),
  requiresFreshIssueDate: z.boolean().default(false),
  requiredWhenAccountOwner: z.array(z.string()).optional(),
});
const latestRow = z.object({ id: z.string(), outcome: z.string().nullable(), details: z.unknown(), recordedAt: z.union([z.string(), z.date()]) });

/** Latest record of a kind on a step key (latestRecord scope), id/outcome/details/recordedAt only. */
async function latest(run: RunSql, journeyId: string, stepKey: string, kind: string) {
  const [row] = await run(latestRecordSql(journeyId, stepKey, kind));
  return row ? latestRow.parse(row) : null;
}

const attemptsSchema = z.array(paperAttemptSchema.extend({ submittedAt: z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString()) }));

/** A paper-scope step's attempts as the derivation reads them. */
export async function visaAttemptsOf(run: RunSql, stepId: string): Promise<VisaAttempt[]> {
  const [row] = await run(sql`SELECT ${PAPER_ATTEMPTS} AS attempts FROM task_steps s WHERE s.id = ${stepId}::uuid`);
  const attempts = row ? attemptsSchema.parse(z.object({ attempts: z.unknown() }).parse(row).attempts) : [];
  return attempts.map((a) => ({ ...historyOf(a), submittedAt: a.submittedAt }));
}

async function issuedOnOf(run: RunSql, submissionId: string, code: string): Promise<string | null> {
  const [row] = await run(sql`
    SELECT max(e.issued_on)::text AS "issuedOn"
    FROM submission_file sf
      JOIN submission_file_paper fp ON fp.submission_file_id = sf.id
      JOIN task_papers tp ON tp.id = fp.paper_id
      JOIN evidence_files e ON e.id = sf.evidence_file_id
    WHERE sf.submission_id = ${submissionId}::uuid AND tp.paper_code = ${code}`);
  return z.object({ issuedOn: z.string().nullable() }).parse(row ?? { issuedOn: null }).issuedOn;
}

/** The visa-papers step's papers with their config. */
export async function visaPapersOf(run: RunSql, stepId: string) {
  const rows = await run(sql`
    SELECT p.id::text, p.paper_code AS code, p.requirement::text AS requirement, p.config
    FROM task_papers p WHERE p.task_step_id = ${stepId}::uuid`);
  return z
    .array(z.object({ id: z.string(), code: z.string(), requirement: z.string(), config: z.unknown() }))
    .parse(rows)
    .map((r) => ({ ...r, config: configSchema.parse(r.config ?? {}) }));
}

/** Everything but own attempts, from the active checklist, at `now`. */
export async function loadVisaFacts(
  run: RunSql,
  { journeyId, checklistId, stepId }: { journeyId: string; checklistId: string; stepId: string },
  attempts: readonly VisaAttempt[],
  now: Date = new Date(),
): Promise<VisaFacts> {
  const papers = await visaPapersOf(run, stepId);
  const config = Object.fromEntries(papers.map((p) => [p.code, { reuse: p.config.reuseEarlierEvidence, fresh: p.config.requiresFreshIssueDate }]));

  const result = await latest(run, journeyId, "visa-result", "visa_result");
  const more =
    result?.outcome === "more_documents"
      ? z.object({ paperCodes: z.array(z.string()), message: z.string() }).safeParse(result.details).data
      : undefined;
  const embassyAt = z
    .object({ embassyAt: z.string() })
    .safeParse((await latest(run, journeyId, "visa-number", "visa_appointment"))?.details).data?.embassyAt;
  const anchor = anchorOf({
    moreDocumentsAt: more && result ? result.recordedAt : null,
    embassyAt: embassyAt ?? null,
  });

  const issuedOn: Record<string, string | null> = {};
  for (const a of attempts)
    for (const code of a.papers)
      if (config[code]?.fresh) issuedOn[`${a.id}:${code}`] = await issuedOnOf(run, a.id, code);

  const sourceSteps = z
    .array(z.object({ key: z.string(), id: z.string(), status: z.string() }))
    .parse(
      await run(sql`
        SELECT s.step_key AS key, s.id::text, s.status::text AS status
        FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
        WHERE ct.checklist_id = ${checklistId}::uuid
          AND s.step_key IN (${Prisma.join([...new Set(Object.values(VISA_REUSE_SOURCES))])})`),
    );
  const stepOf = (key: string) => sourceSteps.find((s) => s.key === key);
  const admission = await latest(run, journeyId, "acceptance-tuition", "admission_certificate");

  const sources: VisaFacts["sources"] = {};
  for (const p of papers) {
    const key = VISA_REUSE_SOURCES[p.code];
    if (!p.config.reuseEarlierEvidence || !key) continue;
    sources[p.code] = await sourceOf(run, p.code, stepOf(key), admission?.id ?? null);
  }
  return {
    today: yangonToday(now),
    anchor,
    moreDocuments:
      more && result ? { recordedAt: new Date(result.recordedAt).toISOString(), paperCodes: more.paperCodes, message: more.message } : null,
    config,
    sources,
    issuedOn,
  };
}

/** The facts the shared pickReuseSource reads, for one reusable paper's source step (SQL only). */
async function sourceOf(
  run: RunSql,
  code: string,
  step: { id: string; status: string } | undefined,
  admissionRecordId: string | null,
): Promise<PaperInput["source"]> {
  const facts: ReuseFacts = {
    step: step ? { status: step.status } : null,
    bank: null,
    admissionRecordId,
    approvedAttemptId: null,
    latestAttemptId: null,
  };
  if (step && code === "bank") {
    const attempts = await visaAttemptsOf(run, step.id);
    const attempt = holding(attempts.filter((a) => a.status !== "submitted"), "bank-certificate");
    facts.bank = {
      approved: paperStatusOf("bank-certificate", attempts) === "approved",
      attemptId: attempt?.id ?? null,
      issuedOn: attempt ? await issuedOnOf(run, attempt.id, "bank-certificate") : null,
    };
  } else if (step) {
    const ids = z.object({ approved: z.string().nullable(), latest: z.string().nullable() }).parse(
      (await run(sql`
        SELECT (SELECT id::text FROM submission WHERE task_step_id = ${step.id}::uuid AND status = 'approved'
            ORDER BY attempt DESC LIMIT 1) AS approved,
          (SELECT id::text FROM submission WHERE task_step_id = ${step.id}::uuid
            ORDER BY attempt DESC LIMIT 1) AS latest`))[0],
    );
    facts.approvedAttemptId = ids.approved;
    facts.latestAttemptId = ids.latest;
  }
  return pickReuseSource(code, facts);
}

/** The visa-papers status of a checklist recomputed with reuse (step-records, away from More documents). */
export async function visaPapersStatus(run: RunSql, journeyId: string, checklistId: string): Promise<WorkflowStatus | null> {
  const [row] = await run(sql`
    SELECT s.id::text FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
    WHERE ct.checklist_id = ${checklistId}::uuid AND s.step_key = 'visa-papers'`);
  if (!row) return null;
  const stepId = z.object({ id: z.string() }).parse(row).id;
  const attempts = await visaAttemptsOf(run, stepId);
  const papers = await visaPapersOf(run, stepId);
  const facts = await loadVisaFacts(run, { journeyId, checklistId, stepId }, attempts);
  return visaStepStatus(papers, deriveVisa(papers, attempts, facts, false), attempts);
}
