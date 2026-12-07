// Mirror of meetta-v3 server/consultation/slots.test.ts: the same test vectors in both repos.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canCancelBooking,
  consultationDates,
  consultationTimes,
  fromStartsAt,
  isSlotInWindow,
  toStartsAt,
  yangonDate,
} from './consultation-slots';

const at = (local: string) => new Date(`${local}+06:30`).getTime();

test('the grid is hourly 09:00-20:00, 12 starts', () => {
  assert.equal(consultationTimes.length, 12);
  assert.equal(consultationTimes[0], '09:00');
  assert.equal(consultationTimes.at(-1), '20:00');
});

test('days are today plus the next 4 in Yangon, across the UTC date line', () => {
  // 2050-08-12 01:00 Yangon is still 2050-08-11 in UTC.
  assert.deepEqual(consultationDates(at('2050-08-12T01:00:00')), [
    '2050-08-12',
    '2050-08-13',
    '2050-08-14',
    '2050-08-15',
    '2050-08-16',
  ]);
  assert.equal(yangonDate(at('2050-08-12T23:59:00')), '2050-08-12');
});

test('startsAt round-trips through Yangon date and time', () => {
  const startsAt = toStartsAt('2050-08-12', '14:00');
  assert.equal(startsAt.toISOString(), '2050-08-12T07:30:00.000Z');
  assert.deepEqual(fromStartsAt(startsAt), {
    date: '2050-08-12',
    time: '14:00',
  });
  assert.deepEqual(fromStartsAt('2050-08-12T13:30:00.000Z'), {
    date: '2050-08-12',
    time: '20:00',
  });
});

test('at 15:30 Yangon the earliest bookable time today is 18:00', () => {
  const now = at('2050-08-12T15:30:00');
  assert.equal(isSlotInWindow('2050-08-12', '17:00', now), false);
  assert.equal(isSlotInWindow('2050-08-12', '18:00', now), true);
  assert.equal(isSlotInWindow('2050-08-12', '17:30', now), false);
  assert.equal(isSlotInWindow('2050-08-12', '21:00', now), false);
  assert.equal(isSlotInWindow('2050-08-16', '09:00', now), true);
  assert.equal(isSlotInWindow('2050-08-17', '09:00', now), false);
  assert.equal(isSlotInWindow('2050-08-11', '20:00', now), false);
});

test('exactly 2 hours ahead is bookable', () => {
  assert.equal(
    isSlotInWindow('2050-08-12', '14:00', at('2050-08-12T12:00:00')),
    true,
  );
});

test('a 14:00 call can be cancelled until 12:00 the same day', () => {
  const startsAt = toStartsAt('2050-08-12', '14:00');
  assert.equal(canCancelBooking(startsAt, at('2050-08-12T11:59:00')), true);
  assert.equal(canCancelBooking(startsAt, at('2050-08-12T12:00:00')), false);
});
