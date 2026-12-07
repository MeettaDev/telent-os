// Mirrored in meetta-v3 src/features/chat/utils/ and telent-os src/features/inbox/lib/: keep both copies identical.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chatEventFallbackText,
  chatEventBaseId,
  chatEventOf,
  chatEventSchema,
  isMeettaEvent,
  type ChatEvent,
} from './chat-events';
import {
  nodeSdkSnapshotMessage,
  streamChatChannelGetMessage,
  streamChatGetMessage,
  streamChatLiveEventMessage,
} from './chat-events.fixtures';

const bookingId = '3f1c2a4e-1b2c-4d5e-8f90-1234567890ab';
const uuid = 'c0ffee00-1b2c-4d5e-8f90-1234567890ab';
const startsAt = '2026-08-12T03:00:00.000Z';
const title = { en: "Father's NRC", mm: '' };

const examples: ChatEvent[] = [
  { kind: 'consultation_booked', bookingId, startsAt, mode: 'online' },
  { kind: 'consultation_rescheduled', bookingId, startsAt, previousStartsAt: '2026-08-10T03:00:00.000Z', mode: 'office', actorId: 1 },
  { kind: 'consultation_cancelled', bookingId, startsAt, mode: 'online' },
  { kind: 'consultation_completed', bookingId, startsAt, mode: 'online', actorId: 1 },
  { kind: 'consultation_no_show', bookingId, startsAt, mode: 'office', actorId: 1 },
  { kind: 'plan_sent', journeyId: uuid, version: 2, actorId: 1 },
  { kind: 'plan_confirmed', journeyId: uuid, version: 2 },
  { kind: 'plan_confirmed', journeyId: uuid, version: 3, actorId: 1 },
  { kind: 'plan_change_requested', requestId: bookingId, journeyId: uuid, version: 2 },
  { kind: 'paper_received', attemptId: uuid, title, version: 2 },
  { kind: 'paper_approved', reviewId: bookingId, attemptId: uuid, title, version: 2, actorId: 1 },
  { kind: 'paper_fix_requested', reviewId: bookingId, attemptId: uuid, title, version: 2 },
  { kind: 'introduction', studentId: 7, bookingId, startsAt, mode: 'online' },
];

test('every kind parses and gets a distinct id in Stream message-id characters', () => {
  const ids = examples.map((event) => {
    assert.deepEqual(chatEventSchema.parse(event), event);
    return chatEventBaseId(event);
  });
  assert.equal(new Set(ids).size, examples.length);
  for (const id of ids) assert.match(id, /^event-[A-Za-z0-9_-]{1,249}$/);
});

test('base ids follow the event, so a retry repeats the same id', () => {
  assert.equal(chatEventBaseId(examples[0]), `event-booking-${bookingId}-booked`);
  assert.equal(chatEventBaseId(examples[9]), `event-evidence-${uuid}-received`);
  assert.equal(chatEventBaseId(examples[12]), 'event-intro-7');
  // A student confirm and a staff confirm of the same version share one id.
  assert.equal(
    chatEventBaseId({ kind: 'plan_confirmed', journeyId: uuid, version: 2 }),
    chatEventBaseId({ kind: 'plan_confirmed', journeyId: uuid, version: 2, actorId: 1 }),
  );
  // Each move to a new time is its own line.
  const moved: Extract<ChatEvent, { kind: 'consultation_rescheduled' }> = {
    kind: 'consultation_rescheduled',
    bookingId,
    startsAt,
    previousStartsAt: '2026-08-10T03:00:00.000Z',
    mode: 'office',
  };
  assert.notEqual(
    chatEventBaseId(moved),
    chatEventBaseId({ ...moved, startsAt: '2026-08-13T03:00:00.000Z' }),
  );
});

test('invalid payloads are refused', () => {
  const bad: unknown[] = [
    { kind: 'unknown' },
    { ...examples[0], bookingId: 'bad id!' },
    { ...examples[0], startsAt: 'tomorrow' },
    { ...examples[0], mode: 'phone' },
    { ...examples[9], title: { en: '', mm: '' } },
    { ...examples[9], version: 0 },
    { ...examples[5], actorId: 0 },
    { ...examples[12], studentId: -1 },
  ];
  for (const payload of bad) assert.equal(chatEventSchema.safeParse(payload).success, false);
});

test('chatEventOf reads the event under custom, only from meetta', () => {
  const event = examples[0];
  const custom = { meetta_event: event };
  assert.deepEqual(chatEventOf({ user: { id: 'meetta' }, custom }), event);
  assert.equal(chatEventOf({ user: { id: '7' }, custom }), null);
  assert.equal(chatEventOf({ user: null, custom }), null);
  assert.equal(chatEventOf({ custom }), null);
  assert.equal(chatEventOf({ user: { id: 'meetta' }, custom: { meetta_event: { kind: 'plan_sent' } } }), null);
  assert.equal(chatEventOf({ user: { id: 'meetta' }, custom: null }), null);
  assert.equal(chatEventOf({ user: { id: 'meetta' } }), null);
  // Only at the top level (not where stream-chat v10 puts it): refused by the type and at runtime.
  const topLevel = { user: { id: 'meetta' }, meetta_event: event };
  // @ts-expect-error the type check under test: a top-level meetta_event must not compile.
  assert.equal(chatEventOf(topLevel), null);
  // @ts-expect-error same rule for isMeettaEvent.
  assert.equal(isMeettaEvent(topLevel), false);
});

test('isMeettaEvent: meetta plus the field under custom, parsed or not', () => {
  assert.equal(isMeettaEvent({ user: { id: 'meetta' }, custom: { meetta_event: examples[0] } }), true);
  assert.equal(isMeettaEvent({ user: { id: 'meetta' }, custom: { meetta_event: { kind: 'future_kind' } } }), true);
  assert.equal(isMeettaEvent({ user: { id: 'meetta' }, custom: {} }), false);
  assert.equal(isMeettaEvent({ user: { id: 'meetta' } }), false);
  assert.equal(isMeettaEvent({ user: { id: '7' }, custom: { meetta_event: examples[0] } }), false);
});

test('English fallback text', () => {
  assert.equal(chatEventFallbackText(examples[0]), 'Consultation booked · Wed, Aug 12, 09:30 · Online');
  assert.equal(chatEventFallbackText(examples[1]), 'Consultation moved to Wed, Aug 12, 09:30');
  assert.equal(chatEventFallbackText(examples[9]), "Father's NRC v2 received");
  assert.equal(chatEventFallbackText(examples[11]), "Father's NRC · needs a fix");
});

test('real messages from both SDKs (captured live) are events; the same payload from a student is not', () => {
  for (const message of [
    nodeSdkSnapshotMessage,
    streamChatGetMessage,
    streamChatChannelGetMessage,
    streamChatLiveEventMessage,
  ]) {
    assert.equal(isMeettaEvent(message), true, message.id);
    assert.equal(chatEventOf(message)?.kind, message.custom.meetta_event.kind, message.id);
    const fromStudent = { ...message, user: { id: '7', role: 'user' } };
    assert.equal(isMeettaEvent(fromStudent), false);
    assert.equal(chatEventOf(fromStudent), null);
  }
});
