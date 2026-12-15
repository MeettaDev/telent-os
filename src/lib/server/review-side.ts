import "server-only";
import { z } from "zod";
import type { ReviewDocumentId } from "@/features/students/review-documents";
import { topikScoreOutcome } from "@/shared/checklist/status";
import { bankTarget, type BankTarget } from "@/shared/goals/targets";
import { Prisma } from "./generated/prisma/client";
import type { RunSql } from "./sql";
import { checklistTopikTarget, latestRecord } from "./step-records";

// The review page's side box (09.0): "Student's score" (TOPIK), "Reported balance" with the
// parent-support decision (bank), "Chosen hospital" (TB). Raw shape of reviewSideSchema; read from the
// student's active checklist (targets are the checklist's own program, retired or not).

const sql = Prisma.sql;
const iso = z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString());
const num = z.union([z.number(), z.string(), z.bigint()]).transform(Number);
const owners = z.enum(["father", "mother", "mine", "joint"]);

const journeyRow = z.object({ journeyId: z.string(), checklistId: z.string() });

/** The side box of `documentId` for the student's active journey, or null (no box, no journey). */
export async function readReviewSide(
  run: RunSql,
  studentId: number,
  documentId: ReviewDocumentId,
): Promise<unknown> {
  if (documentId !== "topik" && documentId !== "bank-balance" && documentId !== "tb-test") return null;
  const [row] = await run(sql`
    SELECT j.id AS "journeyId", j.active_checklist_id::text AS "checklistId"
    FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
    WHERE j.student_id = ${studentId}::int AND j.status = 'active' AND j.active_checklist_id IS NOT NULL`);
  if (!row) return null;
  const { journeyId, checklistId } = journeyRow.parse(row);
  if (documentId === "topik") return topikSide(run, journeyId, checklistId);
  if (documentId === "bank-balance") return bankSide(run, journeyId, checklistId);
  return tbSide(run, journeyId);
}

async function topikSide(run: RunSql, journeyId: string, checklistId: string) {
  const target = await checklistTopikTarget(run, checklistId);
  const latest = await latestRecord(run, journeyId, "topik:score", "topik_score");
  const details = z.object({ level: z.number().int(), totalScore: z.number().int().optional() }).safeParse(latest?.details);
  const [held] = await run(sql`
    SELECT EXISTS (SELECT 1 FROM step_records r WHERE r.journey_id = ${journeyId}
      AND r.kind = 'topik_certificate_held') AS held`);
  return {
    kind: "topik",
    target,
    score:
      latest && details.success
        ? {
            level: details.data.level,
            totalScore: details.data.totalScore ?? null,
            // Q19: derived against the active checklist's target now, not the stored outcome.
            outcome: topikScoreOutcome(details.data.level, target),
            recordedAt: latest.recordedAt,
          }
        : null,
    certificateHeld: z.object({ held: z.boolean() }).parse(held).held,
  };
}

/** The checklist's bank target (its program, route, region and today's MMK rate); shared with 28.2 entries. */
export async function checklistBankTarget(run: RunSql, checklistId: string): Promise<BankTarget | null> {
  const [t] = await run(sql`
    SELECT up.bank_proof_krw AS "programKrw", r.bank_proof_capital_krw AS "capitalKrw",
      r.bank_proof_regional_krw AS "regionalKrw", un.region,
      (SELECT cr.per_krw::float8 FROM currency_rates cr WHERE cr.currency = 'MMK') AS rate
    FROM student_checklists c
      LEFT JOIN university_programs up ON up.id = c.university_program_id
      LEFT JOIN universities un ON un.id = up.university_id
      LEFT JOIN routes r ON r.id = c.route_id
    WHERE c.id = ${checklistId}::uuid`);
  const inputs = z
    .object({
      programKrw: num.nullable(),
      capitalKrw: num.nullable(),
      regionalKrw: num.nullable(),
      region: z.string().nullable(),
      rate: z.number().nullable(),
    })
    .parse(t);
  return bankTarget({
    programKrw: inputs.programKrw,
    routeCapitalKrw: inputs.capitalKrw,
    routeRegionalKrw: inputs.regionalKrw,
    region: inputs.region,
    mmkPerKrw: inputs.rate,
  });
}

async function bankSide(run: RunSql, journeyId: string, checklistId: string) {
  const target = await checklistBankTarget(run, checklistId);
  const reports = z
    .array(z.object({ amountMmk: num, owner: owners, reportedAt: iso }))
    .parse(
      await run(sql`
        SELECT b.amount_mmk AS "amountMmk", b.owner, b.reported_at AS "reportedAt"
        FROM bank_balance_reports b WHERE b.journey_id = ${journeyId} AND b.removed_at IS NULL
        ORDER BY b.reported_at DESC, b.id DESC LIMIT 2`),
    );
  // Parent support as the latest send saved it (Security B4: the mobile send writes the requirement
  // and requirement_reason "bank_report:<id>:<owner>"); null while still pending_decision.
  const [paper] = await run(sql`
    SELECT p.requirement::text AS requirement, p.requirement_reason AS reason
    FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
      AND s.step_key = 'bank-balance:upload'
      JOIN task_papers p ON p.task_step_id = s.id AND p.paper_code = 'parent-support'
    WHERE ct.checklist_id = ${checklistId}::uuid`);
  const parentSupport = parentSupportOf(paper);
  const [latest, before] = reports;
  return {
    kind: "bank",
    target,
    latest: latest
      ? { ...latest, lowerThanLast: before !== undefined && latest.amountMmk < before.amountMmk }
      : null,
    parentSupport,
  };
}

async function tbSide(run: RunSql, journeyId: string) {
  const latest = await latestRecord(run, journeyId, "tb-test", "tb_hospital");
  const id = z.object({ hospitalId: z.string() }).safeParse(latest?.details).data?.hospitalId;
  // The template stores hospital ids only; the page names them from the dictionary.
  return { kind: "tb", hospital: id ? { id, name: null } : null };
}

/** The saved parent-support decision, or null before any send (pending_decision) or with no paper. */
export function parentSupportOf(row: unknown) {
  const r = z.object({ requirement: z.string(), reason: z.string().nullable() }).safeParse(row);
  if (!r.success || r.data.requirement === "pending_decision") return null;
  const owner = owners.safeParse(/^bank_report:[^:]+:([a-z]+)$/.exec(r.data.reason ?? "")?.[1]);
  return { needed: r.data.requirement === "required", owner: owner.success ? owner.data : null };
}
