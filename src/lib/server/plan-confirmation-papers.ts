import "server-only";
import { z } from "zod";
import type { TemplateTree } from "@/features/task-templates/tree-schema";
import { isLegalizedStage } from "@/shared/evidence/stage-status";
import {
  closedStatus,
  historyOf,
  paperStatusOf,
  stageComplete,
  legalizedStage,
  stageRequirement,
  type PaperHistory,
} from "./evidence-review-papers";
import { Prisma } from "./generated/prisma/client";
import type { RunSql } from "./sql";

// 08.2 paper-scope carry-over for the 05.1 confirm (plan-confirmation.ts): the previous step's
// paper attempts, the carried step's status, and the submission_papers / submission_file_paper
// copies. Feature doc meetta-v3/docs/features/08-photo-legalized-papers.md, "Carry-over".

type Step = TemplateTree["tasks"][number]["steps"][number];

/** One attempt of a paper-scope step, each file with the paper it belongs to. */
export const paperAttemptSchema = z.object({
  id: z.string(),
  attempt: z.number().int(),
  status: z.enum(["submitted", "changes_requested", "approved"]),
  acknowledgments: z.array(z.unknown()),
  submittedAt: z.string().min(1),
  submittedBy: z.number().int(),
  files: z.array(
    z.object({
      evidenceFileId: z.string(),
      sortOrder: z.number().int(),
      paperCode: z.string().nullable(),
      side: z.enum(["front", "back"]).nullable(),
    }),
  ),
  /** Paper decisions on this attempt and the originals it was carried from, oldest first. */
  reviews: z.array(
    z.object({
      paperCode: z.string(),
      status: z.enum(["approved", "changes_requested"]),
    }),
  ),
});
export type PaperAttempt = z.infer<typeof paperAttemptSchema>;

/** submission_papers and submission_file_paper rows of one carried attempt. */
export type CarriedPaper = {
  paperId: string;
  files: { evidenceFileId: string; side: "front" | "back" | null }[];
};

export type CarriedStatus = "submitted" | "changes_requested" | "completed";

/**
 * An attempt as the new step holds it: only the papers whose code the step still has, and an open
 * attempt whose every remaining paper is already decided (through carried_from_id) closed by
 * rule 2 (08.3), since no decision is left to close it later.
 */
function asCarried(a: PaperAttempt, codes: ReadonlySet<string>): PaperHistory {
  const h = historyOf(a);
  const kept = { ...h, papers: h.papers.filter((c) => codes.has(c)) };
  return { ...kept, status: closedStatus(kept) };
}

/**
 * A carried paper step's status from the new step's papers, by the 08.3 rules on the attempts as
 * carried (asCarried; attempts left with no paper are not carried): an open attempt keeps it
 * submitted; else every required paper Approved is completed (stageComplete), any required paper
 * Fix needed is changes_requested, and anything else starts by the 05.1 rule (undefined).
 * 08.4 Legalized: the shared stageStatus instead (several open attempts, one per paper).
 */
export function paperStatus(
  s: Step,
  attempts: PaperAttempt[],
): CarriedStatus | undefined {
  const codes = new Set(s.papers.map((p) => p.code));
  const carried = attempts
    .map((a) => asCarried(a, codes))
    .filter((a) => a.papers.length > 0);
  if (isLegalizedStage(s.key)) {
    const stage = legalizedStage(s.papers, carried);
    return stage === "current" || stage === "locked" ? undefined : stage;
  }
  if (carried.some((a) => a.status === "submitted")) return "submitted";
  if (stageComplete(s.papers, carried)) return "completed";
  const required = s.papers.filter(
    (p) => stageRequirement(p.requirement, p.config) === "required",
  );
  if (required.some((p) => paperStatusOf(p.code, carried) === "changes_requested"))
    return "changes_requested";
  return undefined;
}

/**
 * A paper attempt mapped onto the new step's papers (`paperIds` by paper_code): files of a
 * dropped code are left out, and an open attempt left fully decided is closed (asCarried). Null
 * when no paper is left: an empty attempt could never be closed, so it stays only in the previous
 * checklist.
 */
export function carryPaperAttempt(
  a: PaperAttempt,
  paperIds: ReadonlyMap<string, string>,
) {
  const kept = a.files.flatMap((f) => {
    const paperId =
      f.paperCode === null ? undefined : paperIds.get(f.paperCode);
    return paperId ? [{ ...f, paperId }] : [];
  });
  if (kept.length === 0) return null;
  const papers = new Map<string, CarriedPaper>();
  for (const { paperId, evidenceFileId, side } of kept) {
    const paper = papers.get(paperId) ?? { paperId, files: [] };
    paper.files.push({ evidenceFileId, side });
    papers.set(paperId, paper);
  }
  return {
    attempt: a.attempt,
    status: asCarried(a, new Set(paperIds.keys())).status,
    acknowledgments: a.acknowledgments,
    submittedAt: a.submittedAt,
    submittedBy: a.submittedBy,
    carriedFromId: a.id,
    files: kept.map(({ evidenceFileId, sortOrder }) => ({
      evidenceFileId,
      sortOrder,
    })),
    papers: [...papers.values()],
  };
}

const sql = Prisma.sql;

/**
 * 28.3: review `r` closed its attempt because staff uploaded over it (long-term-uploads.ts writes it with
 * the staff attempt in one transaction, both times left to now()): changes_requested, not notified, the
 * exact feedback, and the step's next attempt is by the reviewer, staff, sent at reviewed_at. Same rule as
 * meetta-v3 server/evidence/attempts.ts replacementReview. Paper status reads and the carry skip it.
 */
/** 28.3: the feedback a replacement review carries (long-term-uploads.ts writes it). */
export const REPLACED_FEEDBACK = "Replaced by Meetta's upload.";
export const REPLACEMENT_REVIEW = sql`(r.status = 'changes_requested' AND r.notify_student = false
  AND r.feedback = ${Prisma.raw(`'${REPLACED_FEEDBACK.replaceAll("'", "''")}'`)}
  AND EXISTS (SELECT 1 FROM submission ro JOIN submission rn ON rn.task_step_id = ro.task_step_id
    JOIN users ru ON ru.id = rn.submitted_by AND ru.role IN ('admin', 'super_admin')
    WHERE ro.id = r.submission_id AND rn.submitted_by = r.reviewer_id AND rn.submitted_at = r.reviewed_at
      AND rn.attempt = (SELECT min(rx.attempt) FROM submission rx
        WHERE rx.task_step_id = ro.task_step_id AND rx.attempt > ro.attempt)))`;

/**
 * The paper decisions of attempt `a` (alias required) and of every original it was carried
 * from, as a json array of { paperCode, status }, oldest first (chain depth, then sequence).
 * The same chain as the mobile read: meetta-v3 `server/evidence/attempts.ts` (attemptsSql,
 * "paperReviews"), whose latest-per-code rule is `server/evidence/papers.ts`. 08.3 reuses this.
 */
export const LATEST_PAPER_REVIEWS = sql`COALESCE((
  WITH RECURSIVE chain (id, depth) AS (
    SELECT a.id, 0
    UNION ALL
    SELECT o.carried_from_id, c.depth + 1 FROM chain c JOIN submission o ON o.id = c.id
    WHERE o.carried_from_id IS NOT NULL AND c.depth < 50
  )
  SELECT json_agg(json_build_object('paperCode', tp.paper_code, 'status', r.status)
    ORDER BY c.depth DESC, r.sequence)
  FROM chain c
    JOIN submission_reviews r ON r.submission_id = c.id AND r.paper_id IS NOT NULL
    JOIN task_papers tp ON tp.id = r.paper_id
  WHERE NOT ${REPLACEMENT_REVIEW}), '[]'::json)`;

/** Every attempt of step `s` (alias required) in order, as paperAttemptSchema; [] unless paper scope. */
export const PAPER_ATTEMPTS = sql`CASE WHEN s.config->>'reviewScope' = 'paper' THEN COALESCE((
  SELECT json_agg(json_build_object('id', a.id, 'attempt', a.attempt, 'status', a.status,
      'acknowledgments', a.acknowledgments, 'submittedAt', a.submitted_at,
      'submittedBy', a.submitted_by,
      'files', COALESCE((SELECT json_agg(json_build_object('evidenceFileId', f.evidence_file_id,
          'sortOrder', f.sort_order, 'paperCode', tp.paper_code, 'side', fp.side)
          ORDER BY f.sort_order)
        FROM submission_file f
          LEFT JOIN submission_file_paper fp ON fp.submission_file_id = f.id
          LEFT JOIN task_papers tp ON tp.id = fp.paper_id
        WHERE f.submission_id = a.id), '[]'::json),
      'reviews', ${LATEST_PAPER_REVIEWS}) ORDER BY a.attempt)
  FROM submission a WHERE a.task_step_id = s.id), '[]'::json) ELSE '[]'::json END`;

/**
 * Inserts each carried attempt's papers and each file's paper and side, after its submission and
 * submission_file rows. The deferred submission_papers_complete trigger checks every paper has a
 * file at commit.
 */
export async function writeCarriedPapers(
  run: RunSql,
  submissions: {
    id: string;
    taskId: string;
    taskStepId: string;
    papers: CarriedPaper[];
  }[],
) {
  if (!submissions.some((s) => s.papers.length > 0)) return;
  const rows = sql`${JSON.stringify(submissions)}::jsonb`;
  await run(sql`
    INSERT INTO submission_papers (submission_id, task_step_id, task_id, paper_id)
    SELECT x.id, x."taskStepId", x."taskId", p."paperId"
    FROM jsonb_to_recordset(${rows}) AS x(id uuid, "taskId" uuid, "taskStepId" uuid, papers jsonb),
      jsonb_to_recordset(x.papers) AS p("paperId" uuid)`);
  await run(sql`
    INSERT INTO submission_file_paper (submission_file_id, submission_id, task_id, paper_id, side)
    SELECT sf.id, x.id, x."taskId", p."paperId", f.side
    FROM jsonb_to_recordset(${rows}) AS x(id uuid, "taskId" uuid, papers jsonb),
      jsonb_to_recordset(x.papers) AS p("paperId" uuid, files jsonb),
      jsonb_to_recordset(p.files) AS f("evidenceFileId" uuid, side text),
      submission_file sf
    WHERE sf.submission_id = x.id AND sf.evidence_file_id = f."evidenceFileId"`);
}
