import assert from "node:assert/strict";
import test from "node:test";
import { elapsed, headerDate, yangonDay } from "./format";

test("headerDate shows the day and its weekday", () => {
  assert.equal(headerDate("2026-12-08", "en"), "2026-12-08 Tue");
});

test("yangonDay crosses midnight at 17:30 UTC", () => {
  assert.equal(yangonDay("2026-12-07T17:29:00.000Z"), "2026-12-07");
  assert.equal(yangonDay("2026-12-07T17:30:00.000Z"), "2026-12-08");
});

test("elapsed picks the largest whole unit", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  assert.deepEqual(elapsed("2026-12-08T11:30:00Z", now), { unit: "minutes", n: 30 });
  assert.deepEqual(elapsed("2026-12-08T07:00:00Z", now), { unit: "hours", n: 5 });
  assert.deepEqual(elapsed("2026-12-05T12:00:00Z", now), { unit: "days", n: 3 });
});
