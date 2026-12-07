import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arcDueOn } from './dates';

test('ARC due = Korea date of arrival + 90 calendar days', () => {
  // 23:30 Korea on Mar 2 (14:30 UTC) -> May 31 (acceptance check 12.1).
  assert.equal(arcDueOn(new Date('2027-03-02T14:30:00Z')), '2027-05-31');
  assert.equal(arcDueOn('2027-03-02T14:30:00.000Z'), '2027-05-31');
  // 00:30 Korea on Mar 3 is still 15:30 UTC Mar 2: the Korea date wins.
  assert.equal(arcDueOn('2027-03-02T15:30:00Z'), '2027-06-01');
  // Calendar days across a month end and a year end.
  assert.equal(arcDueOn('2027-11-30T03:00:00Z'), '2028-02-28');
  assert.equal(arcDueOn('2028-01-01T00:00:00Z'), '2028-03-31'); // 2028 is a leap year
});
