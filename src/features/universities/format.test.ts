import assert from "node:assert/strict";
import test from "node:test";
import { formatDate, formatKrw } from "./format";

test("formatDate prints the stored day with no timezone shift", () => {
  assert.equal(formatDate("2026-09-25"), "25 Sep 2026");
  assert.equal(formatDate("2026-01-05"), "5 Jan 2026");
  assert.equal(formatDate(null), "—");
});

test("formatKrw groups thousands", () => {
  assert.equal(formatKrw(10000000), "₩10,000,000");
  assert.equal(formatKrw(null), "—");
});
