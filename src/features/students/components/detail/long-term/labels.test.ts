import assert from "node:assert/strict";
import { test } from "node:test";
import { changeParts, reviewLabelKey, stepLabelKey } from "./labels";

test("stepLabelKey: a date-gated step says when it opens, current or locked", () => {
  assert.equal(stepLabelKey("locked", "2026-12-20"), "opensOn");
  assert.equal(stepLabelKey("current", "2026-12-20"), "opensOn");
  assert.equal(stepLabelKey("locked", null), "notStarted");
  assert.equal(stepLabelKey("current", null), "inProgress");
});

test("stepLabelKey: later statuses ignore opensOn", () => {
  assert.equal(stepLabelKey("submitted", "2026-12-20"), "toReview");
  assert.equal(stepLabelKey("changes_requested", "2026-12-20"), "waiting");
  assert.equal(stepLabelKey("completed", "2026-12-20"), "approved");
});

test("reviewLabelKey: Open review, View, or no link", () => {
  assert.equal(reviewLabelKey("submitted"), "openReview");
  assert.equal(reviewLabelKey("completed"), "view");
  assert.equal(reviewLabelKey("changes_requested"), "view");
  assert.equal(reviewLabelKey("current"), null);
  assert.equal(reviewLabelKey("locked"), null);
  assert.equal(reviewLabelKey(null), null);
});

test("changeParts: first, no change (never a signed zero), plus and minus", () => {
  assert.deepEqual(changeParts(null), { kind: "first" });
  assert.deepEqual(changeParts(0), { kind: "same" });
  assert.deepEqual(changeParts(500), {
    kind: "signed",
    sign: "+",
    amount: 500,
  });
  assert.deepEqual(changeParts(-1200), {
    kind: "signed",
    sign: "−",
    amount: 1200,
  });
});
