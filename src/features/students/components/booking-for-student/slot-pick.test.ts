import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isSameSlot, pickSlot, yangonSlot } from "./slot-pick";

const day = (date: string, open: string[], all = ["09:00", "10:00", "11:00"]) => ({
  date,
  times: all.map((time) => ({ time, open: open.includes(time) })),
});

describe("pickSlot", () => {
  const days = [day("2026-12-18", []), day("2026-12-19", ["10:00", "11:00"]), day("2026-12-20", ["09:00"])];
  it("falls to the first day with an open time", () => {
    const r = pickSlot(days, null, null);
    assert.equal(r.activeDay?.date, "2026-12-19");
    assert.deepEqual(r.times.map((t) => t.time), ["10:00", "11:00"]);
    assert.equal(r.activeTime, null);
  });
  it("keeps the chosen day and time while open", () => {
    const r = pickSlot(days, "2026-12-20", "09:00");
    assert.equal(r.activeDay?.date, "2026-12-20");
    assert.equal(r.activeTime, "09:00");
  });
  it("drops a chosen time that is no longer open and a day with none", () => {
    assert.equal(pickSlot(days, "2026-12-19", "09:00").activeTime, null);
    assert.equal(pickSlot(days, "2026-12-18", null).activeDay?.date, "2026-12-19");
  });
  it("reports no open day, and shows five days at most", () => {
    const none = pickSlot([day("2026-12-18", [])], null, null);
    assert.equal(none.anyOpen, false);
    assert.equal(none.activeDay, null);
    const seven = Array.from({ length: 7 }, (_, i) => day(`2026-12-2${i}`, ["09:00"]));
    assert.equal(pickSlot(seven, null, null).days.length, 5);
  });
});

describe("yangonSlot and isSameSlot", () => {
  it("reads Yangon wall time (UTC+6:30)", () => {
    assert.deepEqual(yangonSlot("2026-12-18T03:30:00.000Z"), { date: "2026-12-18", time: "10:00" });
    assert.deepEqual(yangonSlot("2026-12-17T18:00:00.000Z"), { date: "2026-12-18", time: "00:30" });
  });
  it("is the same slot only with the same start and mode", () => {
    const current = { startsAt: "2026-12-18T03:30:00.000Z", mode: "online" };
    assert.equal(isSameSlot(current, { date: "2026-12-18", time: "10:00", mode: "online" }), true);
    assert.equal(isSameSlot(current, { date: "2026-12-18", time: "10:00", mode: "office" }), false);
    assert.equal(isSameSlot(current, { date: "2026-12-18", time: "11:00", mode: "online" }), false);
    assert.equal(isSameSlot(current, { date: null, time: null, mode: "online" }), false);
  });
});
