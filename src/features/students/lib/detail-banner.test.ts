import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detailBannerState, type DetailBannerInput } from "./detail-banner";

const now = new Date("2026-12-02T10:00:00Z");
const past = "2026-12-02T09:00:00Z";
const future = "2026-12-02T11:00:00Z";
const ready = { outcome: "ready_for_plan" } as const;
const base: DetailBannerInput = {
  journey: {},
  changePending: false,
  openBooking: null,
  lastCompleted: null,
  latestOutcome: null,
  plan: null,
};
const of = (patch: Partial<DetailBannerInput>) =>
  detailBannerState({ ...base, ...patch }, now);

describe("detailBannerState", () => {
  it("no journey: no button, no badge", () => {
    assert.deepEqual(
      of({ journey: null, openBooking: { startsAt: past } }),
      { kind: "noJourney", button: null, badge: null },
    );
  });
  it("plan confirmed without a change request", () => {
    assert.deepEqual(of({ plan: { status: "confirmed" } }), {
      kind: "confirmed",
      button: "openChecklist",
      badge: "confirmed",
    });
  });
  it("a change request on a confirmed plan", () => {
    assert.deepEqual(of({ plan: { status: "confirmed" }, changePending: true }), {
      kind: "changeRequested",
      button: "openPlan",
      badge: "changeRequested",
    });
  });
  it("a change request on a sent plan", () => {
    assert.equal(
      of({ plan: { status: "sent" }, changePending: true }).kind,
      "changeRequested",
    );
  });
  it("plan sent, not confirmed (also a replacement over a confirmed plan)", () => {
    assert.deepEqual(of({ plan: { status: "sent" } }), {
      kind: "planSent",
      button: "openPlan",
      badge: "planSent",
    });
  });
  it("completed booking without an outcome, no plan sent: Record outcome", () => {
    assert.deepEqual(of({ lastCompleted: {} }), {
      kind: "recordOutcome",
      button: "recordOutcome",
      badge: "planToWrite",
    });
  });
  it("Ready for a plan, no plan sent (a draft is no plan): Open plan editor", () => {
    assert.deepEqual(of({ lastCompleted: {}, latestOutcome: ready }), {
      kind: "planToWrite",
      button: "openPlan",
      badge: "planToWrite",
    });
  });
  it("any other latest outcome: Consultation done, no button", () => {
    for (const outcome of ["needs_help_choosing", "not_now", "not_eligible"] as const)
      assert.deepEqual(of({ lastCompleted: {}, latestOutcome: { outcome } }), {
        kind: "consultationDone",
        button: null,
        badge: "consultationDone",
      });
  });
  it("a plan sent without an outcome stays Plan sent (old rows)", () => {
    assert.equal(of({ lastCompleted: {}, plan: { status: "sent" } }).kind, "planSent");
    assert.equal(of({ lastCompleted: {}, plan: { status: "confirmed" } }).kind, "confirmed");
  });
  it("a completed booking and an open one: the completed one wins", () => {
    assert.equal(
      of({ lastCompleted: {}, latestOutcome: ready, openBooking: { startsAt: past } }).kind,
      "planToWrite",
    );
    assert.equal(of({ lastCompleted: {}, openBooking: { startsAt: past } }).kind, "recordOutcome");
  });
  it("open booking started: Record outcome", () => {
    assert.deepEqual(of({ openBooking: { startsAt: past } }), {
      kind: "booked",
      button: "recordOutcome",
      badge: "booked",
    });
  });
  it("Record outcome is hidden before the start time", () => {
    assert.deepEqual(of({ openBooking: { startsAt: future } }), {
      kind: "booked",
      button: null,
      badge: "booked",
    });
  });
  it("no booking and no completed consultation", () => {
    assert.deepEqual(of({}), {
      kind: "notBooked",
      button: null,
      badge: "notBooked",
    });
  });
});
