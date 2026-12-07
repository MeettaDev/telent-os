import assert from "node:assert/strict";
import { test } from "node:test";
import { fileGate, requestIdFor } from "./application-form";

test("the lost request id is kept only for identical values", () => {
  const lost = { id: "a", signature: "s1" };
  assert.equal(requestIdFor(lost, "s1", () => "b"), "a");
  assert.equal(requestIdFor(lost, "s2", () => "b"), "b");
  assert.equal(requestIdFor(null, "s1", () => "b"), "b");
});

test("a failed upload disables Save but does not lock the sheet", () => {
  assert.deepEqual(fileGate({ busy: false, blocked: true }), { sheetBusy: false, saveDisabled: true });
  assert.deepEqual(fileGate({ busy: true, blocked: false }), { sheetBusy: true, saveDisabled: true });
  assert.deepEqual(fileGate({ busy: false, blocked: false }), { sheetBusy: false, saveDisabled: false });
});
