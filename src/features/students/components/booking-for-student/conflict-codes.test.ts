import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { conflictCodes } from "./conflict-codes";

describe("conflictCodes", () => {
  it("toasts and closes on every already-changed code", () => {
    for (const code of ["NOT_CANCELLABLE", "BOOKING_CHANGED", "NOT_FOUND", "NOT_PRACTICE", "BUSY", "STALE_PLAN", "CHANGE_PENDING"])
      assert.equal(conflictCodes.has(code), true, code);
  });
  it("keeps the form errors inline", () => {
    for (const code of ["BOOKING_EXISTS", "SLOT_TAKEN", "SLOT_UNAVAILABLE", "STEP_NOT_OPEN", "PRACTICE_DONE", "PLAN_NOT_SENT", "UNKNOWN_BACKUP", "INVALID"])
      assert.equal(conflictCodes.has(code), false, code);
  });
});
