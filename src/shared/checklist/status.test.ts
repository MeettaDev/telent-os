import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Checklist,
  type ChecklistStep,
  type ChecklistTask,
  currentStageOf,
  notYetOpen,
  opensOnForRead,
  prerequisitesMet,
  relock,
  settle,
  stepOpensOn,
  topikScoreOutcome,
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

test('currentStageOf: first stage with an open required task, else study', () => {
  assert.equal(currentStageOf([{ stage: 'visa', required: true, status: 'current' }, { stage: 'documents', required: true, status: 'locked' }]), 'documents');
  assert.equal(currentStageOf([]), 'study');
});
