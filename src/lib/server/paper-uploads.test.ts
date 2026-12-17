import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";

// 36.3 uploadPaperForStudent: the input checks made before the transaction (strict zod, the step key
// of the document). The rules under the journey lock run on real Postgres (paper-uploads.db.test.ts).

let mod: typeof import("./paper-uploads");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./paper-uploads");
});

const input = (over: Record<string, unknown> = {}) => ({
  studentId: 42,
  documentId: "legalized-papers",
  stepKey: "legalized-papers:stage-notary",
  paperId: randomUUID(),
  expectedStepId: randomUUID(),
  files: [{ id: randomUUID(), side: null }],
  requestId: randomUUID(),
  ...over,
});
/** A store that must never be reached. */
const untouched = { transact: async () => assert.fail("no transaction expected") };
const deps = { getStaff: async () => ({ userId: 7 }), store: untouched, log: () => {} };

test("UNAUTHORIZED without a staff session, before anything else", async () => {
  assert.deepEqual(await mod.uploadPaperForStudent({}, { ...deps, getStaff: async () => null }), { ok: false, error: "UNAUTHORIZED" });
});

test("strict zod: 4 files, no file, a repeated file, an unknown key, a bad side, another document → INVALID", async () => {
  const f = () => ({ id: randomUUID(), side: null });
  const same = randomUUID();
  for (const bad of [
    input({ files: [f(), f(), f(), f()] }),
    input({ files: [] }),
    input({ files: [{ id: same, side: "front" }, { id: same, side: "back" }] }),
    input({ extra: 1 }),
    input({ files: [{ id: randomUUID(), side: "left" }] }),
    input({ files: [{ id: randomUUID() }] }),
    input({ documentId: "bank-balance", stepKey: "bank-balance:upload" }),
    input({ issuedOn: "16-12-2026" }),
    input({ studentId: 0 }),
  ])
    assert.deepEqual(await mod.uploadPaperForStudent(bad, deps), { ok: false, error: "INVALID" }, JSON.stringify(bad));
});

test("step resolution: a step key of the other document, or none of the document's, is NOT_FOUND", async () => {
  for (const bad of [
    input({ documentId: "legalized-papers", stepKey: "visa-papers" }),
    input({ documentId: "visa-papers", stepKey: "legalized-papers:stage-mofa" }),
    input({ documentId: "visa-papers", stepKey: "bank-balance:upload" }),
    input({ documentId: "legalized-papers", stepKey: "toString" }),
  ])
    assert.deepEqual(await mod.uploadPaperForStudent(bad, deps), { ok: false, error: "NOT_FOUND" }, bad.stepKey);
});

test("sidesIssue: a slot paper takes one front and one back; other papers 1..3 files without a side", () => {
  const slots = ["front", "back"] as const;
  assert.equal(mod.sidesIssue(slots, [{ side: "front" }, { side: "back" }]), false);
  assert.equal(mod.sidesIssue(slots, [{ side: "back" }, { side: "front" }]), false);
  assert.equal(mod.sidesIssue(slots, [{ side: "front" }]), true, "missing a side");
  assert.equal(mod.sidesIssue(slots, [{ side: "front" }, { side: "front" }]), true, "two on one side");
  assert.equal(mod.sidesIssue(slots, [{ side: "front" }, { side: null }]), true);
  assert.equal(mod.sidesIssue([], [{ side: null }, { side: null }, { side: null }]), false);
  assert.equal(mod.sidesIssue([], [{ side: "front" }]), true, "side on a non-slot paper");
});
