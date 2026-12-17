import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { consultationCanCancel, practicePills, type BookingFacts } from "./practice-buttons";

const b = { id: "b", startsAt: "2026-12-18T03:30:00.000Z" };
const facts = (over: Partial<BookingFacts>): BookingFacts => ({
  openBooking: null,
  openPractice: null,
  practice: { stepStatus: "current", done: false },
  ...over,
});

describe("practicePills", () => {
  it("offers Book when nothing is open and the step is current", () => {
    assert.deepEqual(practicePills(facts({})), ["bookPractice"]);
  });
  it("offers nothing when the step is not current, done, or missing", () => {
    assert.deepEqual(practicePills(facts({ practice: { stepStatus: "locked", done: false } })), []);
    assert.deepEqual(practicePills(facts({ practice: { stepStatus: "current", done: true } })), []);
    assert.deepEqual(practicePills(facts({ practice: null })), []);
  });
  it("offers no Book while a call is open", () => {
    assert.deepEqual(practicePills(facts({ openBooking: b })), []);
  });
  it("offers Move and Cancel on an open practice", () => {
    assert.deepEqual(practicePills(facts({ openPractice: b })), ["movePractice", "cancelBooking"]);
  });
  it("keeps Cancel (any time) but drops Move when the step rule fails", () => {
    assert.deepEqual(practicePills(facts({ openPractice: b, practice: { stepStatus: "current", done: true } })), ["cancelBooking"]);
    assert.deepEqual(practicePills(facts({ openPractice: b, practice: null })), ["cancelBooking"]);
  });
});

describe("consultationCanCancel", () => {
  it("is true only with an open call", () => {
    assert.equal(consultationCanCancel({ openBooking: b }), true);
    assert.equal(consultationCanCancel({ openBooking: null }), false);
  });
});
