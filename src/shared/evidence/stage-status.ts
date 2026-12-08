// Legalized per-paper sending (08.4): each paper's status and the stage status derived from them.
// Spec: meetta-v3 docs/features/08-photo-legalized-papers.md "08.4 Legalized per-paper sending".
// Pure, no imports. Byte-identical in meetta-v3/shared/evidence and telent-os/src/shared/evidence.

export type PaperStatus = 'to_do' | 'checking' | 'approved' | 'changes_requested';
export type StageStatus = 'locked' | 'current' | 'submitted' | 'changes_requested' | 'completed';

/** One attempt of a stage step: its paper codes and its per-paper decisions in sequence order
 * (a carried attempt includes its originals' reviews first, through carried_from_id). */
export type PaperAttempt = {
  attempt: number;
  status: 'submitted' | 'changes_requested' | 'approved';
  papers: readonly string[];
  paperReviews: readonly { paperCode: string; status: 'approved' | 'changes_requested' }[];
};

export type StagePaper = { requirement: 'required' | 'optional'; status: PaperStatus };

/** Step-key prefix of the four Legalized stages (originals, notary, mofa, embassy). */
export const LEGALIZED_STAGE_PREFIX = 'legalized-papers:stage-';

/** Every 08.4 rule applies to these step keys only; visa, bank and other paper steps keep 08.2/08.3. */
export const isLegalizedStage = (stepKey: string) => stepKey.startsWith(LEGALIZED_STAGE_PREFIX);

/**
 * In any `submitted` attempt → Checking; else its latest review on a closed attempt (attempt order,
 * then sequence) → Approved / Fix needed; else To do. Decisions on a still-open attempt don't count.
 */
export function paperStatus(code: string, attempts: readonly PaperAttempt[]): PaperStatus {
  if (attempts.some((a) => a.status === 'submitted' && a.papers.includes(code))) return 'checking';
  let latest: PaperStatus = 'to_do';
  for (const a of [...attempts].sort((x, y) => x.attempt - y.attempt)) {
    if (a.status === 'submitted') continue;
    for (const review of a.paperReviews) if (review.paperCode === code) latest = review.status;
  }
  return latest;
}

/**
 * 0 previous stage not completed → locked; 1 ≥1 required, every required Approved, nothing Checking →
 * completed; 2 any required Fix needed → changes_requested; 3 any required To do → current;
 * 4 else (every required sent, some Checking) → submitted. Optional papers count only for Checking.
 */
export function stageStatus(input: { previousCompleted: boolean; papers: readonly StagePaper[] }): StageStatus {
  if (!input.previousCompleted) return 'locked';
  const required = input.papers.filter((p) => p.requirement === 'required');
  const checking = input.papers.some((p) => p.status === 'checking');
  if (required.length && required.every((p) => p.status === 'approved') && !checking) return 'completed';
  if (required.some((p) => p.status === 'changes_requested')) return 'changes_requested';
  if (!required.length || required.some((p) => p.status === 'to_do')) return 'current';
  return 'submitted';
}
