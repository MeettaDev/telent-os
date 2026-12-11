import assert from "node:assert/strict";
import { test } from "node:test";
import { recordOutcomeTarget, rescheduleSlotError, yangonInstant } from "./consultation-outcome";

const now = Date.parse("2026-10-05T06:00:00Z"); // Oct 5 12:30 Yangon
const past = "2026-10-05T03:30:00.000Z";
const future = "2026-10-06T03:30:00.000Z";
const done = { bookingId: "b-done", startsAt: "2026-10-01T03:30:00.000Z" };
const base = { journey: {}, openBooking: null, lastCompleted: null, latestOutcome: null };
const openPast = { id: "b-open", startsAt: past };
const openFuture = { id: "b-open", startsAt: future };
const onOpen = { kind: "booking", bookingId: "b-open", startsAt: past, open: true };
const onDone = { kind: "booking", bookingId: "b-done", startsAt: done.startsAt, open: false };

test("recordOutcomeTarget header: started open booking, completed without outcome, else walk-in", () => {
  const header = (patch: object) => recordOutcomeTarget({ ...base, ...patch }, now, "header");
  assert.equal(header({ journey: null }), null);
  assert.deepEqual(header({}), { kind: "walkIn" });
  assert.deepEqual(header({ openBooking: openPast }), onOpen);
  assert.deepEqual(header({ openBooking: openFuture }), { ...onOpen, startsAt: openFuture.startsAt, bookingId: openFuture.id });
  assert.deepEqual(header({ lastCompleted: done }), onDone);
  assert.equal(header({ lastCompleted: done, latestOutcome: {} }), null);
  // An open booking decides the header even next to a completed one without outcome.
  assert.equal(header({ lastCompleted: done, openBooking: openFuture })?.kind, "booking");
  assert.deepEqual(header({ lastCompleted: done, openBooking: openPast }), onOpen);
});

test("recordOutcomeTarget banner: a completed booking without outcome wins over a later open one", () => {
  const banner = (patch: object) => recordOutcomeTarget({ ...base, ...patch }, now, "banner");
  assert.deepEqual(banner({ lastCompleted: done, openBooking: openPast }), onDone);
  assert.deepEqual(banner({ lastCompleted: done, openBooking: openFuture }), onDone);
  assert.deepEqual(banner({ lastCompleted: done, latestOutcome: {}, openBooking: openPast }), onOpen);
  assert.equal(banner({ openBooking: openFuture })?.kind, "booking");
  assert.equal(banner({}), null); // no walk-in from the banner
  assert.equal(banner({ journey: null, lastCompleted: done }), null);
});

test("yangonInstant is the Yangon wall-clock hour (UTC+06:30)", () => {
  assert.equal(yangonInstant("2026-10-06", 14), "2026-10-06T07:30:00.000Z");
  assert.equal(yangonInstant("2027-01-01", 9), "2027-01-01T02:30:00.000Z");
});

test("rescheduleSlotError: off-grid, past and same time", () => {
  const err = (date: string, hour: number) => rescheduleSlotError({ date, hour }, past, now);
  assert.equal(err("2026-10-06", 14), null);
  assert.equal(err("2026-10-05", 13), null); // later today
  for (const [date, hour] of [["2026-10-06", 8], ["2026-10-06", 21], ["2026-10-06", 14.5], ["2026-02-30", 10], ["", 10]] as const)
    assert.equal(err(date, hour), "offGrid", `${date} ${hour}`);
  assert.equal(err("2026-10-05", 12), "past"); // 12:00 is before 12:30
  assert.equal(err("2026-10-04", 15), "past");
  assert.equal(rescheduleSlotError({ date: "2026-10-06", hour: 10 }, future, now), "same");
});
