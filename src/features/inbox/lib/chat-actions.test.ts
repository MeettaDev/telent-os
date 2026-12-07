// Mirrored in meetta-v3 src/features/chat/ and telent-os src/features/inbox/lib/: keep both copies identical.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatActionOf, type ChatAction } from './chat-actions';
import {
  fileRequestAction,
  paperlessFileRequestAction,
  staffFileRequestMessage,
  staffPaperlessFileRequestMessage,
  studentFileRequestMessage,
  systemFileRequestMessage,
} from './chat-actions.fixtures';

// chatActionOf (13.4): the file-request card renders only from a staff author's valid payload.

const action: ChatAction = {
  kind: 'file_request',
  requestId: '0b7c2f2e-8d1a-4c3e-9f00-1234567890ab',
  taskId: '5a1d0c3e-2b4f-4e6a-8c90-abcdefabcdef',
  taskStepId: '9e8d7c6b-5a49-4382-9170-fedcbafedcba',
  paperId: '3c2b1a09-8f7e-4d6c-9b5a-0123456789ab',
  paperCode: 'fathers-nrc',
  title: { en: "Father's NRC", mm: '' },
  dueAt: '2026-12-10T17:29:59.000Z',
  previousDueAt: null,
};
const staff = { id: '12', role: 'staff' };

test('the SDK-shaped fixtures: staff parses, a student or the system user is plain text', () => {
  assert.deepEqual(chatActionOf(staffFileRequestMessage), fileRequestAction);
  assert.equal(chatActionOf(studentFileRequestMessage), null);
  assert.equal(chatActionOf(systemFileRequestMessage), null);
  assert.deepEqual(chatActionOf(staffPaperlessFileRequestMessage), paperlessFileRequestAction);
});

test('a paperless upload step: paperId null, paperCode the step key', () => {
  const paperless = { ...action, paperId: null, paperCode: 'topik:upload' };
  assert.deepEqual(chatActionOf({ user: staff, custom: { meetta_action: paperless } }), paperless);
});

test("a staff author's valid payload parses", () => {
  assert.deepEqual(chatActionOf({ user: staff, custom: { meetta_action: action } }), action);
  const moved = { ...action, previousDueAt: '2026-12-08T17:29:59.000Z' };
  assert.deepEqual(chatActionOf({ user: staff, custom: { meetta_action: moved } }), moved);
  const { previousDueAt: _omit, ...first } = action;
  assert.deepEqual(chatActionOf({ user: staff, custom: { meetta_action: first } }), first);
  const noMm = { ...action, title: { en: "Father's NRC" } };
  assert.deepEqual(chatActionOf({ user: staff, custom: { meetta_action: noMm } }), noMm);
  const offset = { ...action, dueAt: '2026-12-10T23:59:59+06:30' };
  assert.deepEqual(chatActionOf({ user: staff, custom: { meetta_action: offset } }), offset);
});

test('a student, the system user or no author renders plain text', () => {
  assert.equal(chatActionOf({ user: { id: '7', role: 'user' }, custom: { meetta_action: action } }), null);
  assert.equal(chatActionOf({ user: { id: 'meetta', role: 'staff' }, custom: { meetta_action: action } }), null);
  assert.equal(chatActionOf({ user: { id: 'meetta', role: 'admin' }, custom: { meetta_action: action } }), null);
  assert.equal(chatActionOf({ user: { id: '12' }, custom: { meetta_action: action } }), null);
  assert.equal(chatActionOf({ user: null, custom: { meetta_action: action } }), null);
});

test('an unknown kind or a broken payload renders plain text', () => {
  const bad: unknown[] = [
    undefined,
    null,
    'x',
    { ...action, kind: 'guide' },
    { ...action, requestId: 'not a uuid' },
    { ...action, paperId: undefined },
    { ...action, paperId: 'fathers-nrc' },
    { ...action, title: { en: '', mm: '' } },
    { ...action, title: { en: 'x'.repeat(201) } },
    { ...action, dueAt: 'tomorrow' },
    { ...action, dueAt: '2026-12-10T17:29:59' },
    { ...action, paperCode: 'a b' },
    { ...action, paperCode: 'x'.repeat(81) },
  ];
  for (const meetta_action of bad) assert.equal(chatActionOf({ user: staff, custom: { meetta_action } }), null);
  assert.equal(chatActionOf({ user: staff }), null);
});
