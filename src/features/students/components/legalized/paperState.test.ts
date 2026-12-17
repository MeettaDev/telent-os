import assert from "node:assert/strict";
import { test } from "node:test";
import { noUploadReason } from "./paperState";

const window = { min: "2026-01-01", max: "2026-12-01", anchor: null };
const bank = { code: "bank", status: "to_do" as const, issueDate: window };

test("36.3 reason line: Visa bank to do, open step, no block and no anchor", () => {
  assert.equal(noUploadReason("visa-papers", "current", bank), "noAnchor");
  assert.equal(noUploadReason("visa-papers", "changes_requested", { ...bank, status: "changes_requested" }), "noAnchor");
});

test("36.3 reason line: not shown when an upload block exists, an anchor exists, or it is another paper or page", () => {
  assert.equal(noUploadReason("visa-papers", "current", { ...bank, upload: {} }), null);
  assert.equal(
    noUploadReason("visa-papers", "current", { ...bank, issueDate: { ...window, anchor: { kind: "embassy", date: "2026-12-20" } } }),
    null,
  );
  assert.equal(noUploadReason("visa-papers", "current", { ...bank, code: "form", issueDate: null }), null);
  assert.equal(noUploadReason("bank-balance", "current", bank), null);
  assert.equal(noUploadReason("visa-papers", "current", { ...bank, status: "approved" }), null);
  assert.equal(noUploadReason("visa-papers", "submitted", bank), null);
});
