import assert from "node:assert/strict";
import { test } from "node:test";
import { deadlineStatus } from "./deadline-status";

const at = (applicationsOpenOn: string | null, deadlineOn: string | null, today: string) =>
  deadlineStatus({ applicationsOpenOn, deadlineOn }, today);

test("no dates: no status", () => {
  assert.equal(at(null, null, "2027-01-10"), null);
});

test("closed the day after the deadline, not on it", () => {
  assert.equal(at(null, "2027-03-01", "2027-03-02"), "closed");
  assert.equal(at("2027-01-01", "2027-03-01", "2027-03-01"), "closing_soon");
});

test("closing soon from 7 days before the deadline", () => {
  assert.equal(at(null, "2027-03-08", "2027-03-01"), "closing_soon");
  assert.equal(at(null, "2027-03-09", "2027-03-01"), "open");
});

test("closing soon wins over upcoming (deadline near, opens later)", () => {
  assert.equal(at("2027-03-05", "2027-03-06", "2027-03-01"), "closing_soon");
});

test("upcoming before applications open; open from that day", () => {
  assert.equal(at("2027-02-01", "2027-06-01", "2027-01-31"), "upcoming");
  assert.equal(at("2027-02-01", "2027-06-01", "2027-02-01"), "open");
  assert.equal(at("2027-02-01", null, "2027-01-01"), "upcoming");
  assert.equal(at("2027-02-01", null, "2027-09-01"), "open");
});

test("a deadline with no open date is open until closing soon", () => {
  assert.equal(at(null, "2027-06-01", "2027-01-01"), "open");
});

test("month and year edges", () => {
  assert.equal(at(null, "2027-01-03", "2026-12-27"), "closing_soon");
  assert.equal(at(null, "2027-01-03", "2026-12-26"), "open");
  assert.equal(at(null, "2024-03-01", "2024-02-23"), "closing_soon"); // leap year: 7 days before is Feb 23
  assert.equal(at(null, "2024-03-01", "2024-02-22"), "open");
});
