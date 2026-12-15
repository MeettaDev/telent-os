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

test("28.2: the bank side box reads the latest two reports that are not removed", async () => {
  const seen: string[] = [];
  const run = async (q: { sql: string }) => {
    const text = q.sql.replace(/\s+/g, " ");
    seen.push(text);
    if (text.includes("FROM student_journeys j")) return [{ journeyId: "j-1", checklistId: "00000000-0000-4000-8000-000000000001" }];
    if (text.includes("currency_rates")) return [{ programKrw: null, capitalKrw: null, regionalKrw: null, region: null, rate: null }];
    return [];
  };
  await mod.readReviewSide(run as never, 1868, "bank-balance");
  const reports = seen.find((t) => t.includes("FROM bank_balance_reports b"));
  assert.match(reports ?? "", /WHERE b\.journey_id = \? AND b\.removed_at IS NULL ORDER BY b\.reported_at DESC, b\.id DESC LIMIT 2/);
});
