import type { TopikTarget } from '../goals/targets';
import { levelReached } from '../goals/targets';

// Checklist status rules (05.1 initial statuses, 07.2 roll-up and unlocks, 09.0 outcomes, opensAt
// gate, re-lock). Spec: meetta-v3 docs/features/09-topik-bank-balance.md "Status rules".
// Pure. Byte-identical in meetta-v3/shared/checklist and telent-os/src/shared/checklist.

/** journey_stage enum order. */
export const JOURNEY_STAGES = ['consultation', 'documents', 'application', 'visa', 'arrival', 'study'] as const;
export type Stage = (typeof JOURNEY_STAGES)[number];
export type WorkflowStatus = 'locked' | 'current' | 'submitted' | 'changes_requested' | 'completed';

/** A copied prerequisite: a step or task key, optionally with the outcome it must have. */
export type Prerequisite = { key: string; state?: string; outcome?: string };
/** The outcome of a key's latest record (latestRecord; TOPIK score derived), or null. */
export type OutcomeOf = (key: string) => string | null;
const noOutcome: OutcomeOf = () => null;

/**
 * A prerequisite is met when its key is completed (and, when it names an outcome, that key's
 * outcome equals it exactly), or when the key is not in this checklist at all, or (28.1) when the
 * key is a skipped task key that isn't completed (an outcome on it too; a completed key is never skipped).
 */
export function prerequisitesMet(
  prerequisites: readonly Prerequisite[],
  completed: ReadonlySet<string>,
  present: ReadonlySet<string>,
  outcomeOf: OutcomeOf = noOutcome,
  skipped: ReadonlySet<string> = new Set(),
): boolean {
  return prerequisites.every(
    ({ key, outcome }) =>
      !present.has(key) ||
      (completed.has(key) ? outcome === undefined || outcomeOf(key) === outcome : skipped.has(key)),
  );
}

/**
 * The first stage holding a required task that isn't completed and isn't skipped (28.1, by task key);
 * `study` when there is none (06.2).
 */
export function currentStageOf(
  tasks: readonly { key?: string; stage: Stage; required: boolean; status: string }[],
  skipped: ReadonlySet<string> = new Set(),
): Stage {
  const open = JOURNEY_STAGES.find((stage) =>
    tasks.some(
      (t) => t.stage === stage && t.required && t.status !== 'completed' && !(t.key !== undefined && skipped.has(t.key)),
    ),
  );
  return open ?? 'study';
}

/**
 * The stages a student sees (35.1): all of them before a checklist exists (null); otherwise
 * consultation plus every stage with at least one task (skipped tasks count), in journey order.
 */
export function visibleStages(tasks: readonly { stage: Stage }[] | null): Stage[] {
  if (tasks === null) return [...JOURNEY_STAGES];
  return JOURNEY_STAGES.filter((stage) => stage === 'consultation' || tasks.some((t) => t.stage === stage));
}

/** The later of two stages. */
export const laterStage = (a: Stage, b: Stage): Stage =>
  JOURNEY_STAGES.indexOf(a) >= JOURNEY_STAGES.indexOf(b) ? a : b;

type Row = {
  id: string;
  key: string;
  required: boolean;
  completion: string;
  prerequisites: readonly Prerequisite[];
  status: WorkflowStatus;
};
export type ChecklistTask = Row & { stage: Stage };
export type ChecklistStep = Row & { taskId: string; parentId: string | null };
/** `skipped`: the journey's skipped task keys (28.1, newest task_skip_events row is 'skip'); settle and unlockAll read it, every rule here carries it. */
export type Checklist = { tasks: ChecklistTask[]; steps: ChecklistStep[]; skipped?: readonly string[] };

/**
 * A "children" row's status from its required children: completed when all are completed;
 * submitted when all are completed or submitted, at least one submitted; else open (locked stays
 * locked). No required children: unchanged.
 */
function fromChildren(children: readonly Row[], current: WorkflowStatus): WorkflowStatus {
  const required = children.filter((c) => c.required);
  if (required.length === 0) return current;
  if (required.every((c) => c.status === 'completed')) return 'completed';
  if (
    required.every((c) => c.status === 'completed' || c.status === 'submitted') &&
    required.some((c) => c.status === 'submitted')
  )
    return 'submitted';
  return current === 'locked' ? 'locked' : 'current';
}

/**
 * After step `stepId` changed status: its "children" parents (bottom-up) and its task take their
 * status from their children. With `unlock`, then the unlock pass (unlockAll). Returns a new checklist.
 */
export function settle(
  list: Checklist,
  stepId: string,
  { unlock, outcomeOf = noOutcome }: { unlock: boolean; outcomeOf?: OutcomeOf },
): Checklist {
  const tasks = list.tasks.map((t) => ({ ...t }));
  const steps = list.steps.map((s) => ({ ...s }));
  const changed = steps.find((s) => s.id === stepId);
  if (!changed) throw new Error(`checklist.settle: unknown step ${stepId}`);

  for (let parentId = changed.parentId; parentId !== null; ) {
    const parent = steps.find((s) => s.id === parentId);
    if (!parent) break;
    if (parent.completion === 'children')
      parent.status = fromChildren(steps.filter((s) => s.parentId === parent.id), parent.status);
    parentId = parent.parentId;
  }
  const owner = tasks.find((t) => t.id === changed.taskId);
  if (owner?.completion === 'children')
    owner.status = fromChildren(steps.filter((s) => s.taskId === owner.id && s.parentId === null), owner.status);

  return unlock ? unlockAll({ ...list, tasks, steps }, { outcomeOf }) : { ...list, tasks, steps };
}

/**
 * The unlock pass with no changed step (28.1 skip): every locked task whose prerequisites are met
 * (skipped keys count as met), and every locked step whose parent is open and whose prerequisites
 * are met, becomes current, until nothing more opens. opensAt never holds a step back here (display
 * and action gate only). Returns a new checklist.
 */
export function unlockAll(list: Checklist, { outcomeOf = noOutcome }: { outcomeOf?: OutcomeOf }): Checklist {
  const tasks = list.tasks.map((t) => ({ ...t }));
  const steps = list.steps.map((s) => ({ ...s }));
  const present = new Set([...tasks, ...steps].map((r) => r.key));
  const completed = new Set([...tasks, ...steps].filter((r) => r.status === 'completed').map((r) => r.key));
  const skipped = new Set(list.skipped);
  const statusById = (id: string) => (tasks.find((t) => t.id === id) ?? steps.find((s) => s.id === id))?.status;
  let opened = true;
  while (opened) {
    opened = false;
    for (const r of [...tasks, ...steps]) {
      if (r.status !== 'locked') continue;
      const parent = 'taskId' in r ? statusById(r.parentId ?? r.taskId) : 'current';
      if (parent === 'locked' || !prerequisitesMet(r.prerequisites, completed, present, outcomeOf, skipped)) continue;
      r.status = 'current';
      opened = true;
    }
  }
  return { ...list, tasks, steps };
}

/**
 * Re-lock: a correction that moves an outcome back, or a TOPIK retake. Each step in `steps` goes
 * back to locked; each task in `tasks` goes locked with all its steps. Then every affected
 * "children" parent and task (not itself re-locked) takes its status from its steps. Ids, not keys.
 */
export function relock(
  list: Checklist,
  { steps: stepIds = [], tasks: taskIds = [] }: { steps?: readonly string[]; tasks?: readonly string[] },
): Checklist {
  const tasks = list.tasks.map((t) => (taskIds.includes(t.id) ? { ...t, status: 'locked' as const } : { ...t }));
  const steps = list.steps.map((s) =>
    stepIds.includes(s.id) || taskIds.includes(s.taskId) ? { ...s, status: 'locked' as const } : { ...s },
  );
  const touched = new Set(steps.filter((s) => stepIds.includes(s.id)).map((s) => s.taskId));
  for (const id of stepIds) {
    const changed = steps.find((s) => s.id === id);
    for (let parentId = changed?.parentId ?? null; parentId !== null; ) {
      const parent = steps.find((s) => s.id === parentId);
      if (!parent) break;
      if (parent.completion === 'children' && parent.status !== 'locked')
        parent.status = fromChildren(steps.filter((s) => s.parentId === parent.id), 'current');
      parentId = parent.parentId;
    }
  }
  for (const t of tasks) {
    if (!touched.has(t.id) || taskIds.includes(t.id)) continue;
    if (t.completion !== 'children' || t.status === 'locked') continue;
    t.status = fromChildren(steps.filter((s) => s.taskId === t.id && s.parentId === null), 'current');
  }
  return { ...list, tasks, steps };
}

/** Steps a TOPIK retake locks again (Register goes current). */
export const TOPIK_RETAKE_LOCKS = ['topik:test', 'topik:score', 'topik:upload'] as const;

export type TopikScoreOutcome = 'target_level_reached' | 'below_target';

/** Derived TOPIK outcome (Q19): every read, unlock and carry uses this, not the stored outcome. */
export const topikScoreOutcome = (level: number, target: TopikTarget | null): TopikScoreOutcome =>
  levelReached(level, target) ? 'target_level_reached' : 'below_target';

/** Dates of the session in the latest topik_registration record (YYYY-MM-DD). */
export type TopikSessionDates = { testDate: string; scoreReleaseOn: string };

/** The date a gated step opens: opensAt 'testDate' | 'scoreReleaseAt' on the chosen session; else null. */
export function stepOpensOn(opensAt: unknown, session: TopikSessionDates | null): string | null {
  if (session === null) return null;
  if (opensAt === 'testDate') return session.testDate;
  if (opensAt === 'scoreReleaseAt') return session.scoreReleaseOn;
  return null;
}

const gated = (opensAt: unknown) => opensAt === 'testDate' || opensAt === 'scoreReleaseAt';

/** Action gate (409 NOT_YET_OPEN): a gated step before its date, or with no chosen session. */
export function notYetOpen(opensAt: unknown, session: TopikSessionDates | null, today: string): boolean {
  if (!gated(opensAt)) return false;
  const date = stepOpensOn(opensAt, session);
  return date === null || today < date;
}

/** What reads return as opensOn: the date while today is before it, else null. */
export function opensOnForRead(opensAt: unknown, session: TopikSessionDates | null, today: string): string | null {
  const date = stepOpensOn(opensAt, session);
  return date !== null && today < date ? date : null;
}

/** Today's Asia/Yangon calendar date (UTC+06:30, no daylight saving). */
export function yangonToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 390 * 60_000).toISOString().slice(0, 10);
}
