import assert from 'node:assert/strict';
import { test } from 'node:test';
import { yangonToday } from '../checklist/status';
import { KIND_STEPS, OUTCOME_KINDS, PROGRAM_SCOPED_TASKS, SHARED_KINDS, STAFF_CONFIRM_STEPS, STAFF_KINDS, STAFF_STEP_CONFIRM, STUDENT_KINDS, isSharedKind, isStaffKind, isStudentKind, itemRecordAllowed, parseRecord } from './record-kinds';
import { PROTECTED_KEYS, isProtectedKey } from './protected-keys';

const ok = (kind: string, outcome: string | null, details: unknown) =>
  assert.equal(parseRecord(kind, { outcome, details }).success, true, `${kind} should accept ${JSON.stringify(details)}`);
const bad = (kind: string, outcome: string | null, details: unknown) =>
  assert.equal(parseRecord(kind, { outcome, details }).success, false, `${kind} should refuse ${outcome} ${JSON.stringify(details)}`);

test('the writer split matches the SQL step_records_writer lists', () => {
  assert.deepEqual([...STUDENT_KINDS].sort(), [
    'arrival_itinerary', 'step_confirmed', 'tb_hospital', 'topik_certificate_held', 'topik_registration', 'topik_retake', 'topik_score', 'topik_study', 'topik_test',
  ]);
  assert.deepEqual([...STAFF_KINDS].sort(), [
    'admission_certificate', 'application_result', 'application_sent', 'item_appointment', 'item_done', 'practice_done', 'school_interview', 'tuition_invoice',
    'visa_appointment', 'visa_result',
  ]);
  assert.equal(isStudentKind('topik_score'), true);
  assert.equal(isStaffKind('topik_score'), false);
  assert.equal(isStaffKind('practice_done'), true);
  assert.equal(isStudentKind('practice_done'), false);
  assert.equal(isStudentKind('progress'), false);
});

test('shared kinds (09.4, 28.2, 36.4): student kinds staff may also write, never staff kinds', () => {
  assert.deepEqual([...SHARED_KINDS].sort(), [
    'arrival_itinerary', 'step_confirmed', 'tb_hospital', 'topik_certificate_held', 'topik_registration', 'topik_retake', 'topik_score', 'topik_study', 'topik_test',
  ]);
  for (const kind of SHARED_KINDS) {
    assert.equal(isStudentKind(kind), true, kind);
    assert.equal(isStaffKind(kind), false, kind);
  }
  assert.equal(isSharedKind('topik_score'), true);
  assert.equal(isSharedKind('topik_retake'), true);
  assert.equal(isSharedKind('topik_certificate_held'), true);
  assert.equal(isSharedKind('step_confirmed'), true);
  assert.equal(isSharedKind('tb_hospital'), true);
  assert.deepEqual(KIND_STEPS.tb_hospital, ['tb-test']);
  assert.equal(isSharedKind('visa_result'), false);
});

test('staff confirm Bank Plan and Hold (28.2) and Visa papers, Before flight, Confirm arrival (36.4; SQL step_records_writer)', () => {
  assert.deepEqual([...STAFF_CONFIRM_STEPS], ['bank-balance:plan', 'bank-balance:hold']);
  assert.deepEqual([...STAFF_STEP_CONFIRM], ['visa-papers', 'before-flight', 'confirm-arrival']);
  // Together they are every step_confirmed step: no student-only confirm step is left over.
  assert.deepEqual([...STAFF_CONFIRM_STEPS, ...STAFF_STEP_CONFIRM].sort(), [...KIND_STEPS.step_confirmed].sort());
});

test('a staff registration has no slip; details stay strict (no writer or name keys)', () => {
  ok('topik_registration', null, { sessionId: crypto.randomUUID() });
  bad('topik_registration', null, { sessionId: crypto.randomUUID(), enteredBy: 'staff' });
  bad('topik_registration', null, { sessionId: crypto.randomUUID(), staffName: 'x' });
  bad('topik_score', 'below_target', { level: 1, enteredBy: 'staff' });
  bad('topik_study', null, { state: 'done', recordedBy: 7 });
});

test('each kind names the steps it may sit on', () => {
  assert.deepEqual(KIND_STEPS.topik_certificate_held, ['topik:study', 'topik:register', 'topik:test']);
  assert.deepEqual(KIND_STEPS.step_confirmed, ['bank-balance:plan', 'bank-balance:hold', 'visa-papers', 'before-flight', 'confirm-arrival']);
  assert.deepEqual(KIND_STEPS.arrival_itinerary, ['book-flight']);
  assert.deepEqual(KIND_STEPS.admission_certificate, ['acceptance-tuition']);
});

test('TOPIK student kinds', () => {
  ok('topik_study', null, { state: 'started' });
  ok('topik_study', null, { state: 'done' });
  bad('topik_study', null, { state: 'paused' });
  ok('topik_certificate_held', null, {});
  bad('topik_certificate_held', null, { level: 3 });
  ok('topik_registration', null, { sessionId: crypto.randomUUID(), submissionId: crypto.randomUUID() });
  bad('topik_registration', null, { sessionId: 'x', submissionId: crypto.randomUUID() });
  ok('topik_test', null, {});
  ok('topik_retake', null, {});
  ok('topik_score', 'target_level_reached', { level: 3, totalScore: 150 });
  ok('topik_score', 'below_target', { level: 1 });
  bad('topik_score', null, { level: 3 });
  bad('topik_score', 'target-level-reached', { level: 3 });
  bad('topik_score', 'below_target', { level: 9 });
  ok('step_confirmed', null, {});
  bad('step_confirmed', 'done', {});
  ok('tb_hospital', null, { hospitalId: 'nine-star' });
  bad('tb_hospital', null, { hospitalId: '' });
});

test('application staff kinds (10)', () => {
  ok('practice_done', null, { bookingId: crypto.randomUUID() });
  ok('school_interview', null, { interviewOn: '2027-01-12' });
  bad('school_interview', null, { interviewOn: '2027-13-40' });
  ok('application_sent', null, { sentOn: '2027-01-02' });
  ok('application_sent', null, { sentOn: '2027-01-02', applicationNumber: 'A-123' });
  bad('application_sent', null, { sentOn: '2027-01-02', applicationNumber: '   ' });
  ok('application_sent', null, { sentOn: '2027-01-02', applicationNumber: 'A'.repeat(60) });
  bad('application_sent', null, { sentOn: '2027-01-02', applicationNumber: 'A'.repeat(61) });
  ok('application_result', 'accepted', { decidedOn: '2027-02-01' });
  ok('application_result', 'rejected', { decidedOn: '2027-02-01' });
  bad('application_result', null, { decidedOn: '2027-02-01' });
  ok('tuition_invoice', null, { amountMinor: 4_500_000, currency: 'KRW', payBy: '2027-03-01' });
  bad('tuition_invoice', null, { amountMinor: 0, currency: 'KRW', payBy: '2027-03-01' });
  bad('tuition_invoice', null, { amountMinor: 10, currency: 'EUR', payBy: '2027-03-01' });
  ok('admission_certificate', 'admission_certificate_received', { receivedOn: '2027-03-05' });
  bad('admission_certificate', null, { receivedOn: '2027-03-05' });
  bad('admission_certificate', 'admission_certificate_received', { receivedOn: '2027-03-05', fileIds: [] });
});

test('visa staff kinds (11)', () => {
  ok('visa_appointment', null, { applicationNumber: 'V123', embassyAt: '2027-02-08T09:30:00+06:30', location: { en: 'Embassy, Yangon' } });
  ok('visa_appointment', null, { applicationNumber: 'V123', embassyAt: '2027-02-08T03:00:00Z', location: { en: 'E', mm: '' } });
  bad('visa_appointment', null, { applicationNumber: 'V123', embassyAt: '2027-02-08T09:30:00', location: { en: 'E' } });
  bad('visa_appointment', null, { applicationNumber: 'V123', embassyAt: '2027-02-08T03:00:00Z', location: { en: '' } });
  ok('visa_result', 'issued', { issuedOn: '2027-02-20' });
  ok('visa_result', 'more_documents', { paperCodes: ['bank', 'tb'], message: 'New bank certificate please.' });
  bad('visa_result', 'more_documents', { paperCodes: ['bank', 'bank'], message: 'x' });
  bad('visa_result', 'more_documents', { paperCodes: [], message: 'x' });
  ok('visa_result', 'refused', {});
  bad('visa_result', 'refused', { issuedOn: '2027-02-20' });
  bad('visa_result', 'issued', { paperCodes: ['bank'], message: 'x' });
  bad('visa_result', 'approved', {});
});

test('arrival_itinerary (12.1): all optional, a time needs its date, landing not before leaving', () => {
  ok('arrival_itinerary', null, {});
  ok('arrival_itinerary', null, { departOn: '2027-03-01', departTime: '23:35', landOn: '2027-03-02', landTime: '07:45', orientationOn: '2027-03-05' });
  ok('arrival_itinerary', null, { departOn: '2027-03-01', landOn: '2027-03-01' });
  ok('arrival_itinerary', null, { landOn: '2027-03-02', landTime: '00:00' });
  ok('arrival_itinerary', null, { departOn: '2027-03-01', departTime: '23:59' });
  ok('arrival_itinerary', null, { orientationOn: '2027-03-05' });
  bad('arrival_itinerary', null, { departTime: '23:35' });
  bad('arrival_itinerary', null, { landTime: '07:45', departOn: '2027-03-01' });
  bad('arrival_itinerary', null, { departOn: '2027-03-02', landOn: '2027-03-01' });
  for (const t of ['24:00', '23:60', '7:45', '07:45:00', '0745', ' 07:45', ''])
    bad('arrival_itinerary', null, { departOn: '2027-03-01', departTime: t });
  bad('arrival_itinerary', null, { departOn: '2027-02-30' });
  bad('arrival_itinerary', null, { departOn: null });
  bad('arrival_itinerary', null, { departOn: '2027-03-01', airport: 'ICN' });
  bad('arrival_itinerary', null, { departOn: '2027-03-01', staffNote: 'x' });
  bad('arrival_itinerary', 'booked', {});
});

test('unknown kinds are refused', () => {
  bad('progress', null, {});
});

test('outcome kinds sit on their own step', () => {
  for (const [stepKey, kind] of Object.entries(OUTCOME_KINDS)) assert.ok(KIND_STEPS[kind].includes(stepKey), stepKey);
  assert.equal(OUTCOME_KINDS['acceptance-tuition'], 'admission_certificate');
});

test('application and visa tasks are read per university program', () => {
  assert.deepEqual([...PROGRAM_SCOPED_TASKS], ['university-application', 'visa-application']);
});

test('protected keys (35.4): tasks and steps by key, papers by step key and code', () => {
  assert.equal(isProtectedKey('passport-copy'), true);
  assert.equal(isProtectedKey('passport-copy:upload'), true);
  assert.equal(isProtectedKey('visa-papers', 'tb'), true);
  assert.equal(isProtectedKey('passport-copy:upload', 'passport'), false);
  assert.equal(isProtectedKey('uat35-seed-upload'), false);
  assert.equal(isProtectedKey('toString'), false);
  // 11 tasks + 46 steps + 5 visa papers.
  assert.equal(Object.keys(PROTECTED_KEYS).length, 62);
});

const tomorrow = () => {
  const d = new Date(`${yangonToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

test('item_appointment (35.4): no outcome; date, time, place 1-200', () => {
  ok('item_appointment', null, { date: '2027-01-12', time: '10:30', place: 'Korean Embassy' });
  ok('item_appointment', null, { date: '2027-01-12', time: '00:00', place: 'x'.repeat(200) });
  bad('item_appointment', null, { date: '2027-01-12', time: '10:30', place: 'x'.repeat(201) });
  bad('item_appointment', null, { date: '2027-01-12', time: '10:30', place: '   ' });
  bad('item_appointment', null, { date: '2027-02-30', time: '10:30', place: 'x' });
  bad('item_appointment', null, { date: '2027-01-12', time: '24:00', place: 'x' });
  bad('item_appointment', null, { date: '2027-01-12', time: '10:30' });
  bad('item_appointment', null, { date: '2027-01-12', time: '10:30', place: 'x', staffNote: 'y' });
  bad('item_appointment', 'done', { date: '2027-01-12', time: '10:30', place: 'x' });
});

test('item_done (35.4): done with doneOn not after Yangon today; undone with nothing', () => {
  ok('item_done', 'done', { doneOn: yangonToday() });
  ok('item_done', 'done', { doneOn: '2026-01-01' });
  bad('item_done', 'done', { doneOn: tomorrow() });
  bad('item_done', 'done', {});
  bad('item_done', 'done', { doneOn: '2026-02-30' });
  ok('item_done', 'undone', {});
  bad('item_done', 'undone', { doneOn: '2026-01-01' });
  bad('item_done', 'reopened', {});
  bad('item_done', null, {});
  assert.deepEqual(KIND_STEPS.item_done, []);
  assert.deepEqual(KIND_STEPS.item_appointment, []);
});

test('item records sit only on staff-added steps of the matching kind (SQL step_records_writer)', () => {
  const step = (key: string, kind: string, actor = 'student', completion = 'manual') => ({ key, kind, actor, completion });
  assert.equal(itemRecordAllowed('item_appointment', null, step('uat35-seed-appointment', 'appointment')), true);
  assert.equal(itemRecordAllowed('item_appointment', null, step('uat35-seed-milestone', 'external_milestone')), false);
  assert.equal(itemRecordAllowed('item_appointment', null, step('visa-number', 'appointment')), false);
  assert.equal(itemRecordAllowed('item_done', 'done', step('uat35-seed-appointment', 'appointment')), true);
  assert.equal(itemRecordAllowed('item_done', 'done', step('uat35-seed-milestone', 'external_milestone')), true);
  assert.equal(itemRecordAllowed('item_done', 'undone', step('uat35-seed-milestone', 'external_milestone')), true);
  assert.equal(itemRecordAllowed('item_done', 'undone', step('uat35-seed-confirmation', 'confirmation')), true);
  // 36.4: staff Mark done on a confirmation step the student completes by hand; not on a staff or auto one.
  assert.equal(itemRecordAllowed('item_done', 'done', step('uat35-seed-confirmation', 'confirmation')), true);
  assert.equal(itemRecordAllowed('item_done', 'done', step('uat35-seed-confirmation', 'confirmation', 'meetta')), false);
  assert.equal(itemRecordAllowed('item_done', 'done', step('uat35-seed-confirmation', 'confirmation', 'student', 'review')), false);
  assert.equal(itemRecordAllowed('item_done', 'undone', step('uat35-seed-confirmation', 'confirmation', 'meetta')), true);
  assert.equal(itemRecordAllowed('item_done', 'reopened', step('uat35-seed-confirmation', 'confirmation')), false);
  assert.equal(itemRecordAllowed('item_done', 'done', step('before-flight', 'confirmation')), false);
  assert.equal(itemRecordAllowed('item_done', 'done', step('uat35-seed-upload', 'upload')), false);
  assert.equal(itemRecordAllowed('item_done', 'undone', step('uat35-seed-information', 'information')), false);
  assert.equal(itemRecordAllowed('item_done', 'done', step('school-interview', 'appointment')), false);
  assert.equal(itemRecordAllowed('visa_result', 'issued', step('uat35-seed-milestone', 'external_milestone')), false);
});
