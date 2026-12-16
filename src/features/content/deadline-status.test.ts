import assert from "node:assert/strict";
import { test } from "node:test";
import { yangonToday } from "@/shared/checklist/status";
import { deadlineStatus, type DeadlineStatus } from "./deadline-status";

// Keep identical to meetta-landing/tests/content.test.mjs (DEADLINE_CASES): the OS and the website share one rule.
// Rows: [applicationsOpenOn, deadlineOn, now (UTC instant), expected].
const DEADLINE_CASES: [string | null, string | null, string, DeadlineStatus | null][] = [
  [null, null, "2027-01-10T03:00:00Z", null],
  // Closed the day after the deadline, not on it; the Yangon day changes at 17:30 UTC.
  [null, "2027-03-01", "2027-03-01T17:29:59Z", "closing_soon"],
  [null, "2027-03-01", "2027-03-01T17:30:00Z", "closed"],
  ["2027-01-01", "2027-03-01", "2027-03-01T03:00:00Z", "closing_soon"],
  // Closing soon from 7 days before the deadline.
  [null, "2027-03-08", "2027-03-01T03:00:00Z", "closing_soon"],
  [null, "2027-03-09", "2027-03-01T03:00:00Z", "open"],
  [null, "2027-03-08", "2027-02-28T17:29:59Z", "open"],
  [null, "2027-03-08", "2027-02-28T17:30:00Z", "closing_soon"],
  // Closing soon wins over upcoming.
  ["2027-03-05", "2027-03-06", "2027-03-01T03:00:00Z", "closing_soon"],
  // Upcoming before applications open; open from that day.
  ["2027-02-01", "2027-06-01", "2027-01-31T03:00:00Z", "upcoming"],
  ["2027-02-01", "2027-06-01", "2027-01-31T17:30:00Z", "open"],
  ["2027-02-01", null, "2027-01-01T03:00:00Z", "upcoming"],
  ["2027-02-01", null, "2027-09-01T03:00:00Z", "open"],
  // A deadline with no open date is open until closing soon.
  [null, "2027-06-01", "2027-01-01T03:00:00Z", "open"],
  // Month and year edges.
  [null, "2027-01-03", "2026-12-27T03:00:00Z", "closing_soon"],
  [null, "2027-01-03", "2026-12-26T03:00:00Z", "open"],
  // Leap year: 7 days before 2024-03-01 is Feb 23; Feb 29 exists.
  [null, "2024-03-01", "2024-02-23T03:00:00Z", "closing_soon"],
  [null, "2024-03-01", "2024-02-22T03:00:00Z", "open"],
  [null, "2024-02-29", "2024-02-29T17:29:59Z", "closing_soon"],
  [null, "2024-02-29", "2024-02-29T17:30:00Z", "closed"],
];

test("deadline status: shared case table with the website (Yangon dates)", () => {
  for (const [open, deadline, now, expected] of DEADLINE_CASES)
    assert.equal(
      deadlineStatus({ applicationsOpenOn: open, deadlineOn: deadline }, yangonToday(new Date(now))),
      expected,
      `${open} ${deadline} at ${now}`,
    );
});
