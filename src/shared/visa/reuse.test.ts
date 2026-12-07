import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VISA_REUSE_SOURCES, anchorOf, bankFresh, derivePaperStatus, freshFrom, pickReuseSource, type PaperInput } from './reuse';

const base: PaperInput = {
  code: 'passport', reuse: true, requiresFreshIssueDate: false, stepCompleted: false,
  moreDocuments: null, own: null, source: null, anchor: { embassyDate: '2027-02-08' }, today: '2027-02-01',
};
const approvedSource = { approved: true, ref: { attemptId: 'a1' }, issuedOn: null };

test('source map names the step of each reusable visa paper', () => {
  assert.equal(VISA_REUSE_SOURCES.passport, 'passport-copy:upload');
  assert.equal(VISA_REUSE_SOURCES.bank, 'bank-balance:upload');
  assert.equal(VISA_REUSE_SOURCES.admission, 'acceptance-tuition');
  assert.equal(VISA_REUSE_SOURCES.plan, 'study-plan');
});

test('fresh window: 30 days before the embassy date, examples from the spec', () => {
  assert.equal(freshFrom('2027-02-08'), '2027-01-09');
  assert.equal(freshFrom('2027-03-01'), '2027-01-30');
  const embassy = { embassyDate: '2027-02-08' };
  assert.equal(bankFresh('2027-01-09', embassy, '2027-02-01'), true);
  assert.equal(bankFresh('2027-01-08', embassy, '2027-02-01'), false);
  assert.equal(bankFresh('2027-02-09', embassy, '2027-02-01'), false);
  assert.equal(bankFresh(null, embassy, '2027-02-01'), false);
  assert.equal(bankFresh('2027-02-01', null, '2027-02-01'), false);
});

test('after More documents the window anchors to the request date, not after today', () => {
  const anchor = { requestDate: '2027-03-01' };
  assert.equal(bankFresh('2027-01-30', anchor, '2027-03-05'), true);
  assert.equal(bankFresh('2027-01-29', anchor, '2027-03-05'), false);
  assert.equal(bankFresh('2027-03-06', anchor, '2027-03-05'), false);
});

test('1: a completed step shows every paper approved; reused keep their source', () => {
  assert.deepEqual(derivePaperStatus({ ...base, stepCompleted: true, source: approvedSource }), {
    status: 'approved', reusedFrom: { source: 'passport-copy:upload', attemptId: 'a1' },
  });
  assert.deepEqual(derivePaperStatus({ ...base, stepCompleted: true, own: { status: 'approved', sentAt: '2027-01-01T00:00:00Z', issuedOn: null } }), { status: 'approved' });
});

test('2: flagged by the Embassy -> Fix needed with the message, until a newer attempt holds it', () => {
  const more = { recordedAt: '2027-03-01T05:00:00Z', paperCodes: ['passport'], message: 'Clearer copy' };
  const anchor = { requestDate: '2027-03-01' };
  assert.deepEqual(derivePaperStatus({ ...base, moreDocuments: more, anchor, source: approvedSource }), {
    status: 'changes_requested', feedback: { message: 'Clearer copy', reasons: ['other'] },
  });
  const resent = { status: 'checking' as const, sentAt: '2027-03-02T00:00:00Z', issuedOn: null };
  assert.deepEqual(derivePaperStatus({ ...base, moreDocuments: more, anchor, own: resent }), { status: 'checking' });
  assert.deepEqual(derivePaperStatus({ ...base, code: 'tb', moreDocuments: more, anchor, source: approvedSource }).status, 'approved');
});

test('3: own attempts follow the 08 rule; a stale own bank approval goes back to To do with renewal', () => {
  assert.deepEqual(derivePaperStatus({ ...base, own: { status: 'changes_requested', sentAt: 'x', issuedOn: null } }), { status: 'changes_requested' });
  const bank = { ...base, code: 'bank', requiresFreshIssueDate: true };
  assert.deepEqual(derivePaperStatus({ ...bank, own: { status: 'approved', sentAt: 'x', issuedOn: '2027-01-20' } }), { status: 'approved' });
  assert.deepEqual(derivePaperStatus({ ...bank, own: { status: 'approved', sentAt: 'x', issuedOn: '2026-12-01' } }), {
    status: 'to_do', renewal: { issuedOn: '2026-12-01', freshFrom: '2027-01-09' },
  });
});

test('4: reused when the source is approved (bank also fresh)', () => {
  assert.deepEqual(derivePaperStatus({ ...base, source: approvedSource }), {
    status: 'approved', reusedFrom: { source: 'passport-copy:upload', attemptId: 'a1' },
  });
  assert.deepEqual(derivePaperStatus({ ...base, code: 'admission', source: { approved: true, ref: { recordId: 'r1' }, issuedOn: null } }), {
    status: 'approved', reusedFrom: { source: 'acceptance-tuition', recordId: 'r1' },
  });
  assert.deepEqual(derivePaperStatus({ ...base, reuse: false, source: approvedSource }), { status: 'to_do' });
  assert.deepEqual(derivePaperStatus({ ...base, source: { ...approvedSource, approved: false } }), { status: 'to_do' });
});

test('5: a stale or undated approved bank source is To do with renewal', () => {
  const bank = { ...base, code: 'bank', requiresFreshIssueDate: true };
  assert.deepEqual(derivePaperStatus({ ...bank, source: { approved: true, ref: { attemptId: 'b1' }, issuedOn: '2027-01-10' } }), {
    status: 'approved', reusedFrom: { source: 'bank-balance:upload', attemptId: 'b1' },
  });
  assert.deepEqual(derivePaperStatus({ ...bank, source: { approved: true, ref: { attemptId: 'b1' }, issuedOn: '2026-11-01' } }), {
    status: 'to_do', renewal: { issuedOn: '2026-11-01', freshFrom: '2027-01-09' },
  });
  assert.deepEqual(derivePaperStatus({ ...bank, source: { approved: true, ref: { attemptId: 'b1' }, issuedOn: null } }), {
    status: 'to_do', renewal: { issuedOn: null, freshFrom: '2027-01-09' },
  });
});

test('anchorOf: a more_documents request date wins, else the embassy date, in Asia/Yangon', () => {
  assert.deepEqual(anchorOf({ moreDocumentsAt: '2027-02-10T20:00:00.000Z', embassyAt: '2027-02-20T03:00:00.000Z' }), { requestDate: '2027-02-11' });
  assert.deepEqual(anchorOf({ moreDocumentsAt: null, embassyAt: '2027-02-20T03:00:00.000Z' }), { embassyDate: '2027-02-20' });
  assert.equal(anchorOf({ moreDocumentsAt: null, embassyAt: null }), null);
});

test('pickReuseSource: bank, then admission record, then approved attempt, then latest attempt', () => {
  const done = { status: 'completed' };
  const facts = { step: done, bank: null, admissionRecordId: null, approvedAttemptId: null, latestAttemptId: null };
  assert.equal(pickReuseSource('passport', { ...facts, step: null }), null);
  // Bank: the approved certificate's attempt and issue date, whatever the step status.
  assert.deepEqual(pickReuseSource('bank', { ...facts, step: { status: 'submitted' }, bank: { approved: true, attemptId: 'b1', issuedOn: '2027-01-20' } }),
    { approved: true, ref: { attemptId: 'b1' }, issuedOn: '2027-01-20' });
  assert.equal(pickReuseSource('bank', { ...facts, bank: { approved: false, attemptId: 'b1', issuedOn: null } }), null);
  assert.equal(pickReuseSource('bank', { ...facts, bank: null }), null);
  // Any other paper: a source step that isn't completed is not approved.
  assert.deepEqual(pickReuseSource('passport', { ...facts, step: { status: 'current' }, approvedAttemptId: 'a1' }),
    { approved: false, ref: { attemptId: '' }, issuedOn: null });
  assert.deepEqual(pickReuseSource('admission', { ...facts, admissionRecordId: 'r1' }), { approved: true, ref: { recordId: 'r1' }, issuedOn: null });
  assert.equal(pickReuseSource('admission', { ...facts, approvedAttemptId: 'a1' }), null);
  assert.deepEqual(pickReuseSource('passport', { ...facts, approvedAttemptId: 'a1', latestAttemptId: 'a2' }), { approved: true, ref: { attemptId: 'a1' }, issuedOn: null });
  assert.deepEqual(pickReuseSource('passport', { ...facts, latestAttemptId: 'a2' }), { approved: true, ref: { attemptId: 'a2' }, issuedOn: null });
  assert.equal(pickReuseSource('passport', facts), null);
});
