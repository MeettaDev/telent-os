import assert from "node:assert/strict";
import { test } from "node:test";
import { flightDetailsOf, flightFieldErrors, flightFormOf } from "./arrival-flight";

const blank = flightFormOf(null, null);

test("blank form saves as {} and has no errors", () => {
  assert.deepEqual(flightDetailsOf(blank), {});
  assert.deepEqual(flightFieldErrors(blank), {});
});

test("only filled fields are sent, and the staff note stays out of details", () => {
  const form = { ...blank, departOn: "2027-03-01", departTime: "23:35", staffNote: "x" };
  assert.deepEqual(flightDetailsOf(form), { departOn: "2027-03-01", departTime: "23:35" });
});

test("a time needs its date; landing can't be before leaving", () => {
  assert.equal(flightFieldErrors({ ...blank, landTime: "07:45" }).landTime, "timeNeedsDate");
  assert.equal(flightFieldErrors({ ...blank, departOn: "2027-03-02", landOn: "2027-03-01" }).landOn, "beforeLeaving");
  assert.deepEqual(flightFieldErrors({ ...blank, departOn: "2027-03-01", landOn: "2027-03-01" }), {});
});
