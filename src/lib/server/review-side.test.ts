import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";

let mod: typeof import("./review-side");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./review-side");
});

// 09.0 B4: the side box shows parent support as the send saved it, never re-derived.
test("parentSupportOf: father needed, mine not needed, pending or missing is null", () => {
  assert.deepEqual(mod.parentSupportOf({ requirement: "required", reason: "bank_report:7f0c:father" }), { needed: true, owner: "father" });
  assert.deepEqual(mod.parentSupportOf({ requirement: "not_required", reason: "bank_report:7f0c:mine" }), { needed: false, owner: "mine" });
  assert.equal(mod.parentSupportOf({ requirement: "pending_decision", reason: null }), null);
  assert.equal(mod.parentSupportOf(undefined), null);
  assert.deepEqual(mod.parentSupportOf({ requirement: "required", reason: "garbage" }), { needed: true, owner: null });
});
