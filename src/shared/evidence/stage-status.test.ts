import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEGALIZED_STAGE_PREFIX, isLegalizedStage, paperStatus, stageStatus, type PaperAttempt, type StagePaper } from './stage-status';

const attempt = (n: number, status: PaperAttempt['status'], papers: string[], reviews: [string, 'approved' | 'changes_requested'][] = []): PaperAttempt => ({
  attempt: n,
  status,
  papers,
  paperReviews: reviews.map(([paperCode, s]) => ({ paperCode, status: s })),
});

test('the Legalized stage prefix is the step-key prefix of the four stages', () => {
  assert.equal(LEGALIZED_STAGE_PREFIX, 'legalized-papers:stage-');
  assert.equal(isLegalizedStage(`${LEGALIZED_STAGE_PREFIX}originals`), true);
});

test('isLegalizedStage matches only the four Legalized stage step keys', () => {
  for (const key of ['legalized-papers:stage-originals', 'legalized-papers:stage-notary', 'legalized-papers:stage-mofa', 'legalized-papers:stage-embassy'])
    assert.equal(isLegalizedStage(key), true, key);
  for (const key of ['visa-papers', 'bank-balance:upload', 'passport:upload', 'legalized-papers', 'legalized-papers:other', 'x-legalized-papers:stage-a'])
    assert.equal(isLegalizedStage(key), false, key);
});

test('paperStatus: never sent is To do', () => {
  assert.equal(paperStatus('your-nrc', []), 'to_do');
  assert.equal(paperStatus('your-nrc', [attempt(1, 'approved', ['fathers-nrc'], [['fathers-nrc', 'approved']])]), 'to_do');
});

test('paperStatus: in any submitted attempt is Checking, not only the newest', () => {
  const attempts = [attempt(1, 'submitted', ['your-nrc']), attempt(2, 'submitted', ['fathers-nrc'])];
  assert.equal(paperStatus('your-nrc', attempts), 'checking');
  assert.equal(paperStatus('fathers-nrc', attempts), 'checking');
});

test('paperStatus: Checking wins over an older decision (Fix needed resent)', () => {
  const attempts = [attempt(1, 'changes_requested', ['your-nrc'], [['your-nrc', 'changes_requested']]), attempt(2, 'submitted', ['your-nrc'])];
  assert.equal(paperStatus('your-nrc', attempts), 'checking');
});

test('paperStatus: latest review over closed attempts by attempt, then sequence', () => {
  const attempts = [
    attempt(2, 'approved', ['your-nrc'], [['your-nrc', 'approved']]),
    attempt(1, 'changes_requested', ['your-nrc'], [['your-nrc', 'changes_requested']]),
  ];
  assert.equal(paperStatus('your-nrc', attempts), 'approved');
  // A staff reopen: a later review on the same attempt.
  const reopened = [attempt(1, 'approved', ['your-nrc'], [['your-nrc', 'approved'], ['your-nrc', 'changes_requested']])];
  assert.equal(paperStatus('your-nrc', reopened), 'changes_requested');
});

test('paperStatus: decisions on a still-submitted attempt do not count', () => {
  const attempts = [attempt(1, 'submitted', ['your-nrc', 'fathers-nrc'], [['fathers-nrc', 'approved']])];
  assert.equal(paperStatus('fathers-nrc', attempts), 'checking');
  assert.equal(paperStatus('household-list', attempts), 'to_do');
});

const paper = (requirement: StagePaper['requirement'], status: StagePaper['status']): StagePaper => ({ requirement, status });

test('stageStatus 0: previous stage not completed is locked, whatever the papers', () => {
  assert.equal(stageStatus({ previousCompleted: false, papers: [paper('required', 'approved')] }), 'locked');
  assert.equal(stageStatus({ previousCompleted: false, papers: [paper('required', 'checking')] }), 'locked');
});

test('stageStatus 1: every required Approved and nothing Checking is completed', () => {
  assert.equal(stageStatus({ previousCompleted: true, papers: [paper('required', 'approved'), paper('required', 'approved'), paper('optional', 'to_do')] }), 'completed');
});

test('stageStatus 1: a flagged optional paper does not block completion', () => {
  assert.equal(stageStatus({ previousCompleted: true, papers: [paper('required', 'approved'), paper('optional', 'changes_requested')] }), 'completed');
});

test('stageStatus 1: an optional paper Checking blocks completion', () => {
  assert.equal(stageStatus({ previousCompleted: true, papers: [paper('required', 'approved'), paper('optional', 'checking')] }), 'submitted');
});

test('stageStatus 1: no required paper never completes', () => {
  assert.equal(stageStatus({ previousCompleted: true, papers: [] }), 'current');
  assert.equal(stageStatus({ previousCompleted: true, papers: [paper('optional', 'approved')] }), 'current');
});

test('stageStatus 2: any required Fix needed is changes_requested (over To do and Checking)', () => {
  assert.equal(
    stageStatus({ previousCompleted: true, papers: [paper('required', 'changes_requested'), paper('required', 'to_do'), paper('required', 'checking')] }),
    'changes_requested',
  );
});

test('stageStatus 3: any required To do is current (over Checking)', () => {
  assert.equal(stageStatus({ previousCompleted: true, papers: [paper('required', 'to_do'), paper('required', 'checking'), paper('required', 'approved')] }), 'current');
});

test('stageStatus 4: every required sent, some Checking, is submitted', () => {
  assert.equal(stageStatus({ previousCompleted: true, papers: [paper('required', 'checking'), paper('required', 'approved'), paper('optional', 'to_do')] }), 'submitted');
});
