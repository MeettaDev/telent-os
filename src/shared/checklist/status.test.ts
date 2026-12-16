import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Checklist,
  type ChecklistStep,
  type ChecklistTask,
  currentStageOf,
  byStageOrder,
  DEFAULT_STAGES,
  hostOf,
  laterStage,
  nextStoredStage,
  notYetOpen,
  parseStages,
  opensOnForRead,
  prerequisitesMet,
  relock,
  settle,
  stageColumns,
  stepOpensOn,
  topikScoreOutcome,
  unlockAll,
  visibleStages,
  yangonToday,
} from './status';

const task = (id: string, key: string, extra: Partial<ChecklistTask> = {}): ChecklistTask => ({
  id, key, required: true, completion: 'children', prerequisites: [], status: 'current', stage: 'documents', ...extra,
});
const step = (id: string, key: string, taskId: string, extra: Partial<ChecklistStep> = {}): ChecklistStep => ({
  id, key, taskId, parentId: null, required: true, completion: 'manual', prerequisites: [], status: 'locked', ...extra,
});

test('prerequisitesMet: an outcome must match exactly; a hyphenated outcome never matches', () => {
  const completed = new Set(['topik:score']);
  const present = new Set(['topik:score']);
  const pre = [{ key: 'topik:score', state: 'completed', outcome: 'target_level_reached' }];
  assert.equal(prerequisitesMet(pre, completed, present, () => 'target_level_reached'), true);
  assert.equal(prerequisitesMet(pre, completed, present, () => 'below_target'), false);
  assert.equal(prerequisitesMet(pre, completed, present, () => 'target-level-reached'), false);
  assert.equal(prerequisitesMet(pre, new Set(), present, () => 'target_level_reached'), false);
  assert.equal(prerequisitesMet(pre, completed, new Set(), () => null), true, 'key absent from this checklist counts as met');
});

function topikList(score: ChecklistStep['status']): Checklist {
  return {
    tasks: [task('t1', 'topik')],
    steps: [
      step('s1', 'topik:score', 't1', { status: score, completion: 'recorded_outcome' }),
      step('s2', 'topik:upload', 't1', { prerequisites: [{ key: 'topik:score', state: 'completed', outcome: 'target_level_reached' }] }),
    ],
  };
}

test('settle opens a step only when its outcome prerequisite holds', () => {
  const reached = settle(topikList('completed'), 's1', { unlock: true, outcomeOf: () => 'target_level_reached' });
  assert.equal(reached.steps.find((s) => s.id === 's2')?.status, 'current');
  const below = settle(topikList('completed'), 's1', { unlock: true, outcomeOf: () => 'below_target' });
  assert.equal(below.steps.find((s) => s.id === 's2')?.status, 'locked');
});

test('settle opens a task whose prerequisite is a step of another task with an outcome', () => {
  const list: Checklist = {
    tasks: [
      task('ta', 'university-application', { stage: 'application' }),
      task('tv', 'visa-application', {
        stage: 'visa', status: 'locked',
        prerequisites: [{ key: 'acceptance-tuition', state: 'completed', outcome: 'admission_certificate_received' }],
      }),
    ],
    steps: [
      step('a1', 'acceptance-tuition', 'ta', { status: 'completed' }),
      step('v1', 'visa-number', 'tv'),
    ],
  };
  const open = settle(list, 'a1', { unlock: true, outcomeOf: (k) => (k === 'acceptance-tuition' ? 'admission_certificate_received' : null) });
  assert.equal(open.tasks.find((t) => t.id === 'tv')?.status, 'current');
  assert.equal(open.steps.find((s) => s.id === 'v1')?.status, 'current');
  const old = settle(list, 'a1', { unlock: true, outcomeOf: () => 'admission-certificate-received' });
  assert.equal(old.tasks.find((t) => t.id === 'tv')?.status, 'locked');
});

test('settle rolls a task up from its required steps', () => {
  const list: Checklist = { tasks: [task('t1', 'x')], steps: [step('a', 'x:a', 't1', { status: 'completed' }), step('b', 'x:b', 't1', { status: 'completed', required: false })] };
  assert.equal(settle(list, 'a', { unlock: false }).tasks[0].status, 'completed');
});

test('relock locks named steps and recomputes their task', () => {
  const list: Checklist = {
    tasks: [task('t1', 'topik', { status: 'completed' })],
    steps: [step('a', 'topik:test', 't1', { status: 'completed' }), step('b', 'topik:score', 't1', { status: 'completed' })],
  };
  const out = relock(list, { steps: ['b'] });
  assert.equal(out.steps.find((s) => s.id === 'b')?.status, 'locked');
  assert.equal(out.tasks[0].status, 'current');
});

test('topikScoreOutcome is derived from the current target (higher target -> below)', () => {
  assert.equal(topikScoreOutcome(3, { level: 2, source: 'plan' }), 'target_level_reached');
  assert.equal(topikScoreOutcome(3, { level: 4, source: 'plan' }), 'below_target');
  assert.equal(topikScoreOutcome(1, null), 'target_level_reached');
});

const session = { testDate: '2027-04-12', scoreReleaseOn: '2027-05-20' };

test('opensAt maps to the chosen session dates', () => {
  assert.equal(stepOpensOn('testDate', session), '2027-04-12');
  assert.equal(stepOpensOn('scoreReleaseAt', session), '2027-05-20');
  assert.equal(stepOpensOn(undefined, session), null);
  assert.equal(stepOpensOn('testDate', null), null);
});

test('opensAt is an action gate: before the date, or with no session, the action is not yet open', () => {
  assert.equal(notYetOpen('testDate', session, '2027-04-11'), true);
  assert.equal(notYetOpen('testDate', session, '2027-04-12'), false);
  assert.equal(notYetOpen('testDate', null, '2027-04-12'), true);
  assert.equal(notYetOpen(undefined, null, '2027-04-12'), false);
});

test('reads return opensOn only while today is before it', () => {
  assert.equal(opensOnForRead('scoreReleaseAt', session, '2027-05-19'), '2027-05-20');
  assert.equal(opensOnForRead('scoreReleaseAt', session, '2027-05-20'), null);
});

test('settle keeps an opensAt step current (status comes from prerequisites alone)', () => {
  const list: Checklist = {
    tasks: [task('t1', 'topik')],
    steps: [step('r', 'topik:register', 't1', { status: 'completed' }), step('t', 'topik:test', 't1', { prerequisites: [{ key: 'topik:register' }] })],
  };
  assert.equal(settle(list, 'r', { unlock: true }).steps.find((s) => s.id === 't')?.status, 'current');
});

test('yangonToday is the Asia/Yangon calendar date', () => {
  assert.equal(yangonToday(new Date('2027-01-01T18:00:00Z')), '2027-01-02');
  assert.equal(yangonToday(new Date('2027-01-01T17:00:00Z')), '2027-01-01');
});

test('currentStageOf: first stage with an open required task, else the last visible stage', () => {
  assert.equal(currentStageOf([{ stage: 'visa', required: true, status: 'current' }, { stage: 'documents', required: true, status: 'locked' }]), 'documents');
  assert.equal(currentStageOf([{ stage: 'study', required: true, status: 'completed' }]), 'study');
  assert.equal(currentStageOf([{ stage: 'visa', required: true, status: 'completed' }]), 'visa', 'study hidden: last visible');
  assert.equal(currentStageOf([]), 'consultation');
});

// 28.1 Skip for now: a skipped task key counts as met and holds no stage open; completed is never skipped.
test('prerequisitesMet: a skipped key counts as met, an outcome on it too; a completed key is not skipped', () => {
  const present = new Set(['topik', 'topik:score']);
  const skipped = new Set(['topik']);
  assert.equal(prerequisitesMet([{ key: 'topik' }], new Set(), present, undefined, skipped), true);
  assert.equal(prerequisitesMet([{ key: 'topik', outcome: 'x' }], new Set(), present, () => null, skipped), true);
  assert.equal(prerequisitesMet([{ key: 'topik' }], new Set(), present), false, 'unskipped stays unmet');
  assert.equal(prerequisitesMet([{ key: 'topik:score' }], new Set(), present, undefined, skipped), false, 'steps inside a skipped task are unaffected');
  assert.equal(prerequisitesMet([{ key: 'topik', outcome: 'x' }], new Set(['topik']), present, () => 'y', skipped), false, 'completed-and-skipped is not skipped');
});

test('currentStageOf: a skipped task holds no stage open; a completed skipped task is just completed', () => {
  const tasks = [
    { key: 'topik', stage: 'documents' as const, required: true, status: 'current' },
    { key: 'bank-balance', stage: 'documents' as const, required: true, status: 'current' },
    { key: 'university-application', stage: 'application' as const, required: true, status: 'locked' },
  ];
  assert.equal(currentStageOf(tasks), 'documents');
  assert.equal(currentStageOf(tasks, new Set(['topik'])), 'documents');
  assert.equal(currentStageOf(tasks, new Set(['topik', 'bank-balance'])), 'application');
  const done = tasks.map((t) => (t.key === 'university-application' ? t : { ...t, status: 'completed' }));
  assert.equal(currentStageOf(done, new Set(['topik', 'bank-balance'])), 'application');
});

/** Aye Aye (spec worked example): Passport, Photo, Legalized papers, Application form done; TOPIK at Score, Bank at Plan. */
function ayeAye(skipped: string[] = []): Checklist {
  const done = { status: 'completed' as const };
  return {
    skipped,
    tasks: [
      task('tp', 'passport-copy', done),
      task('tph', 'photo-x2', done),
      task('tl', 'legalized-papers', done),
      task('tt', 'topik'),
      task('tb', 'bank-balance'),
      task('tu', 'university-application', {
        stage: 'application', status: 'locked',
        prerequisites: ['passport-copy', 'photo-x2', 'legalized-papers', 'topik'].map((key) => ({ key, state: 'completed' })),
      }),
    ],
    steps: [
      step('sp', 'passport-copy:upload', 'tp', done),
      step('ss', 'topik:score', 'tt', { status: 'current', completion: 'recorded_outcome' }),
      step('su', 'topik:upload', 'tt', { prerequisites: [{ key: 'topik:score', outcome: 'target_level_reached' }] }),
      step('sb', 'bank-balance:plan', 'tb', { status: 'current' }),
      step('sa', 'application-form', 'tu', { completion: 'manual' }),
    ],
  };
}
const statusOf = (list: Checklist, id: string) => [...list.tasks, ...list.steps].find((r) => r.id === id)?.status;
const stageOf = (list: Checklist) => currentStageOf(list.tasks, new Set(list.skipped));

test('worked example: skip TOPIK opens University application, stage stays Documents', () => {
  const before = ayeAye();
  assert.equal(statusOf(unlockAll(before, {}), 'tu'), 'locked');
  const after = unlockAll(ayeAye(['topik']), {});
  assert.equal(statusOf(after, 'tu'), 'current');
  assert.equal(statusOf(after, 'sa'), 'current');
  assert.equal(statusOf(after, 'su'), 'locked', 'steps inside the skipped task are unaffected');
  assert.deepEqual(after.skipped, ['topik']);
  assert.equal(stageOf(after), 'documents');
});

test('worked example: skip Bank too moves the stage to Application', () => {
  const after = unlockAll(ayeAye(['topik', 'bank-balance']), {});
  assert.equal(stageOf(after), 'application');
});

test('worked example: a later step change unlocks University application through settle', () => {
  // Passport still open when TOPIK is skipped; its approval later opens University application.
  const list = ayeAye(['topik']);
  const open: Checklist = {
    ...list,
    tasks: list.tasks.map((t) => (t.id === 'tp' ? { ...t, status: 'current' } : t)),
    steps: list.steps.map((s) => (s.id === 'sp' ? { ...s, status: 'submitted' } : s)),
  };
  assert.equal(statusOf(unlockAll(open, {}), 'tu'), 'locked');
  const approved = settle({ ...open, steps: open.steps.map((s) => (s.id === 'sp' ? { ...s, status: 'completed' } : s)) }, 'sp', { unlock: true });
  assert.equal(statusOf(approved, 'tp'), 'completed');
  assert.equal(statusOf(approved, 'tu'), 'current');
  assert.deepEqual(approved.skipped, ['topik']);
});

test('worked example: undo keeps everything open; TOPIK goes on as today', () => {
  const skipped = unlockAll(ayeAye(['topik', 'bank-balance']), {});
  const undone: Checklist = { ...skipped, skipped: [] };
  const after = settle(
    { ...undone, steps: undone.steps.map((s) => (s.id === 'ss' ? { ...s, status: 'completed' } : s)) },
    'ss',
    { unlock: true, outcomeOf: () => 'target_level_reached' },
  );
  assert.equal(statusOf(after, 'tu'), 'current', 'nothing locks again');
  assert.equal(statusOf(after, 'su'), 'current');
  assert.equal(statusOf(relock(after, { steps: ['su'] }), 'tu'), 'current');
  assert.deepEqual(relock(skipped, { steps: ['su'] }).skipped, ['topik', 'bank-balance'], 'relock keeps the skipped keys');
});

test('worked example: completed and skipped is not skipped (an outcome prerequisite on it must hold)', () => {
  const list = ayeAye(['topik']);
  const gated: Checklist = {
    ...list,
    tasks: list.tasks.map((t) =>
      t.id === 'tt' ? { ...t, status: 'completed' } : t.id === 'tu' ? { ...t, prerequisites: [{ key: 'topik', outcome: 'ok' }] } : t,
    ),
  };
  assert.equal(statusOf(unlockAll(gated, { outcomeOf: () => 'no' }), 'tu'), 'locked');
  assert.equal(statusOf(unlockAll(gated, { outcomeOf: () => 'ok' }), 'tu'), 'current');
});

// 35.1: stages the student sees.
test('visibleStages: no checklist yet (null) shows all six stages', () => {
  assert.deepEqual(visibleStages(null), ['consultation', 'documents', 'application', 'visa', 'arrival', 'study']);
});

test('visibleStages: a checklist with no tasks shows only consultation', () => {
  assert.deepEqual(visibleStages([]), ['consultation']);
});

test('visibleStages: an empty stage is hidden; consultation stays without tasks; journey order', () => {
  const tasks = [{ stage: 'study' }, { stage: 'documents' }, { stage: 'visa' }, { stage: 'documents' }] as const;
  assert.deepEqual(visibleStages(tasks), ['consultation', 'documents', 'visa', 'study']);
});

test('visibleStages: a skipped task still counts (it stays in tasks)', () => {
  const tasks = [task('t1', 'arrival-task', { stage: 'arrival' })];
  assert.deepEqual(visibleStages(tasks), ['consultation', 'arrival']);
});

// 35.5: the checklist's stage order (built-ins moved, a staff stage) drives every stage rule.
/** Study and Arrival swapped; a staff stage after Documents and one after Study. */
const ORDER = ['consultation', 'documents', 'stage-lang', 'application', 'visa', 'study', 'stage-job', 'arrival'];
const req = (stage: string, status = 'current', key?: string) => ({ key, stage, required: true, status });

test('currentStageOf (order): a required item in a staff stage holds the student; done moves them on', () => {
  const tasks = [req('documents', 'completed'), req('stage-lang'), req('application', 'locked')];
  assert.equal(currentStageOf(tasks, new Set(), ORDER), 'stage-lang');
  assert.equal(currentStageOf([tasks[0], req('stage-lang', 'completed'), tasks[2]], new Set(), ORDER), 'application');
  assert.equal(currentStageOf([req('stage-lang', 'current')], new Set(), ORDER), 'stage-lang');
  assert.equal(currentStageOf([{ stage: 'stage-lang', required: false, status: 'current' }], new Set(), ORDER), 'stage-lang', 'only optional: last visible');
});

test('currentStageOf (order): swapped built-ins follow the order; a staff stage after Study waits on Study', () => {
  const tasks = [req('arrival'), req('study'), req('stage-job')];
  assert.equal(currentStageOf(tasks, new Set(), ORDER), 'study');
  assert.equal(currentStageOf(tasks), 'arrival', 'default order: arrival before study');
  assert.equal(currentStageOf([req('arrival'), req('study', 'completed'), req('stage-job')], new Set(), ORDER), 'stage-job');
  assert.equal(currentStageOf([req('arrival', 'completed'), req('study', 'completed'), req('stage-job', 'completed')], new Set(), ORDER), 'arrival', 'nothing open: last visible');
});

test('visibleStages (order): follows the order; an empty staff stage is hidden; null shows the whole order', () => {
  assert.deepEqual(visibleStages([req('arrival'), req('stage-lang'), req('study')], ORDER), ['consultation', 'stage-lang', 'study', 'arrival']);
  assert.deepEqual(visibleStages(null, ORDER), ORDER);
});

test('hostOf: the nearest built-in at or before the key in the order', () => {
  assert.equal(hostOf('stage-lang', ORDER), 'documents');
  assert.equal(hostOf('stage-job', ORDER), 'study');
  assert.equal(hostOf('arrival', ORDER), 'arrival');
  assert.equal(hostOf('visa'), 'visa');
  assert.throws(() => hostOf('stage-gone', ORDER));
});

test('stageColumns: a built-in writes a NULL key, a staff stage its key and its host', () => {
  assert.deepEqual(stageColumns('visa', ORDER), { stage: 'visa', stageKey: null });
  assert.deepEqual(stageColumns('stage-job', ORDER), { stage: 'study', stageKey: 'stage-job' });
});

test('laterStage (order): never back, by position in the order', () => {
  assert.equal(laterStage({ stage: 'study', stageKey: null }, 'arrival', ORDER), 'arrival');
  assert.equal(laterStage({ stage: 'arrival', stageKey: null }, 'study', ORDER), 'arrival');
  assert.equal(laterStage({ stage: 'documents', stageKey: 'stage-lang' }, 'documents', ORDER), 'stage-lang');
  assert.equal(laterStage({ stage: 'documents', stageKey: 'stage-lang' }, 'application', ORDER), 'application');
  assert.equal(laterStage({ stage: 'visa', stageKey: null }, 'documents'), 'visa', 'default order');
});

test('laterStage: a current stage the order no longer has counts at its host', () => {
  const without = ORDER.filter((k) => k !== 'stage-lang');
  assert.equal(laterStage({ stage: 'documents', stageKey: 'stage-lang' }, 'consultation', without), 'documents');
  assert.equal(laterStage({ stage: 'documents', stageKey: 'stage-lang' }, 'documents', without), 'documents');
  assert.equal(laterStage({ stage: 'documents', stageKey: 'stage-lang' }, 'visa', without), 'visa');
});

test('parseStages: null is the default six; extra keys are trimmed; a bad snapshot falls back', () => {
  assert.deepEqual(parseStages(null), DEFAULT_STAGES);
  assert.deepEqual(DEFAULT_STAGES.map((s) => s.key), ['consultation', 'documents', 'application', 'visa', 'arrival', 'study']);
  const raw = [
    ...DEFAULT_STAGES.slice(0, 2),
    { key: 'stage-uat-35', title: { en: 'UAT 35 stage', mm: '', x: 1 }, icon: 'book-open', extra: true },
    ...DEFAULT_STAGES.slice(2),
  ];
  assert.deepEqual(parseStages(raw)[2], { key: 'stage-uat-35', title: { en: 'UAT 35 stage', mm: '' }, icon: 'book-open' });
  const quiet = { warn: () => {} };
  const bad = (value: unknown, why: string) => assert.deepEqual(parseStages(value, quiet), DEFAULT_STAGES, why);
  bad('not json', 'not an array');
  bad([{ key: 'consultation' }], 'entries missing fields');
  bad(raw.map((s) => (s.key === 'stage-uat-35' ? { ...s, icon: 'rocket' } : s)), 'unknown icon');
  bad(raw.filter((s) => s.key !== 'visa'), 'a built-in missing');
  bad([raw[1], raw[0], ...raw.slice(2)], 'consultation not first');
  bad([...raw, raw[2]], 'duplicate key');
  bad(raw.map((s) => (s.key === 'stage-uat-35' ? { ...s, key: 'Bad Key' } : s)), 'key pattern');
  bad(raw.map((s) => (s.key === 'visa' ? { ...s, title: { en: 'Visa', mm: '' } } : s)), 'a built-in has no title');
  bad(raw.map((s) => (s.key === 'stage-uat-35' ? { ...s, title: null } : s)), 'a staff stage needs a title and icon');
  const long = 'x'.repeat(201);
  bad(raw.map((s) => (s.key === 'stage-uat-35' ? { ...s, title: { en: long, mm: '' } } : s)), 'en over 200');
  bad(raw.map((s) => (s.key === 'stage-uat-35' ? { ...s, title: { en: 'ok', mm: long } } : s)), 'mm over 200');
  assert.equal(parseStages(raw.map((s) => (s.key === 'stage-uat-35' ? { ...s, title: { en: 'x'.repeat(200), mm: '' } } : s)))[2].key, 'stage-uat-35');
});

test('nextStoredStage: both columns for the next stage, null when unchanged', () => {
  const docs = { stage: 'documents' as const, stageKey: null };
  assert.deepEqual(nextStoredStage(docs, [req('documents', 'completed'), req('stage-lang')], new Set(), ORDER), { stage: 'documents', stageKey: 'stage-lang' });
  assert.deepEqual(nextStoredStage({ stage: 'documents', stageKey: 'stage-lang' }, [req('stage-lang', 'completed'), req('application')], new Set(), ORDER), { stage: 'application', stageKey: null });
  assert.equal(nextStoredStage(docs, [req('documents')], new Set(), ORDER), null, 'no change');
  assert.equal(nextStoredStage({ stage: 'visa', stageKey: null }, [req('documents')], new Set(), ORDER), null, 'never back');
  assert.equal(nextStoredStage(docs, [req('documents', 'completed', 'topik')], new Set(['topik']), ORDER), null, 'skipped: nothing open, last visible is documents');
});

test('nextStoredStage: fails closed (null) when a task sits in a stage outside the order', () => {
  const docs = { stage: 'documents' as const, stageKey: null };
  assert.equal(nextStoredStage(docs, [req('documents', 'completed'), req('stage-x'), req('application')], new Set()), null);
});

test('nextStoredStage: a floor replaces the current stage as the never-back mark', () => {
  const study = { stage: 'study' as const, stageKey: null };
  assert.deepEqual(nextStoredStage(study, [req('visa')], new Set(), ORDER, 'visa'), { stage: 'visa', stageKey: null });
  assert.deepEqual(nextStoredStage(study, [req('documents')], new Set(), ORDER, 'visa'), { stage: 'visa', stageKey: null });
  assert.equal(nextStoredStage(study, [req('study')], new Set(), ORDER, 'visa'), null, 'derived study = current: no change');
});

test('byStageOrder: sorts by the order, stable within a stage, unknown stages last', () => {
  const rows = [{ stage: 'stage-x', n: 1 }, { stage: 'arrival', n: 2 }, { stage: 'study', n: 3 }, { stage: 'documents', n: 4 }, { stage: 'study', n: 5 }];
  assert.deepEqual(rows.toSorted(byStageOrder(ORDER)).map((r) => r.n), [4, 3, 5, 2, 1]);
  assert.deepEqual(rows.toSorted(byStageOrder()).map((r) => r.n), [4, 2, 3, 5, 1]);
});
