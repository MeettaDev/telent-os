import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";

// Guides and templates (13.5) without a database: who may call and what input is refused before any
// SQL runs. The SQL itself is checked on Neon in chat-content.db.test.ts (rolled back).
let guides: typeof import("./chat-guides");
let templates: typeof import("./chat-templates");

before(async () => {
  Object.assign(process.env, testEnv);
  guides = await import("./chat-guides");
  templates = await import("./chat-templates");
});

const noSql = async (): Promise<unknown[]> => {
  throw new Error("no SQL expected");
};
const nobody = { getStaff: async () => null, run: noSql };
const staff = { getStaff: async () => ({ userId: 5 }), run: noSql };
const id = "8a7b6c5d-4e3f-4a1b-9c8d-7e6f5a4b3c2d";
const guide = { title: { en: "Legalize papers" }, summary: { en: "Where to go" }, body: { en: "Step 1", mm: "" } };
const template = { label: { en: "Hello" }, body: { en: "Hi, how can we help?" } };

test("without active staff every read is a 401 and every write FORBIDDEN, before any SQL", async () => {
  for (const s of [guides.guideService(nobody), templates.templateService(nobody)]) {
    const res = await s.listResponse(new URLSearchParams());
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
  }
  const g = guides.guideService(nobody);
  assert.deepEqual(await g.create(guide), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await g.update({ id, version: 1, ...guide }), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await g.archive({ id }), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await g.restore({ id }), { ok: false, code: "FORBIDDEN" });
  const t = templates.templateService(nobody);
  assert.deepEqual(await t.create(template), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await t.update({ id, version: 1, ...template }), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await t.archive({ id }), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await t.restore({ id }), { ok: false, code: "FORBIDDEN" });
  assert.equal(await g.get(id), null);
});

test("guide input mirrors the CHECKs: English non-blank, both languages within the limits, no extra keys", async () => {
  const g = guides.guideService(staff);
  const bad: unknown[] = [
    null,
    {},
    { ...guide, title: { en: "   " } },
    { ...guide, title: { en: "" } },
    { ...guide, title: { mm: "only Myanmar" } },
    { ...guide, title: { en: "x".repeat(121) } },
    { ...guide, title: { en: "x", mm: "y".repeat(121) } },
    { ...guide, summary: { en: "x".repeat(241) } },
    { ...guide, body: { en: "x".repeat(20001) } },
    { ...guide, title: { en: "x", fr: "y" } },
    { ...guide, extra: true },
    { ...guide, body: undefined },
    // jsonb refuses these: INVALID, not a 500.
    { ...guide, title: { en: "a\u0000b" } },
    { ...guide, summary: { en: "x", mm: "half \uD800 pair" } },
    { ...guide, body: { en: "lone \uDC00 low" } },
  ];
  for (const input of bad) assert.deepEqual(await g.create(input), { ok: false, code: "INVALID" }, JSON.stringify(input)?.slice(0, 80));
  // A valid surrogate pair (emoji) is fine: it reaches SQL (noSql throws).
  await assert.rejects(g.create({ ...guide, title: { en: "📘 Guide" } }), /no SQL expected/);
  assert.deepEqual(await g.update({ id, version: 0, ...guide }), { ok: false, code: "INVALID" });
  assert.deepEqual(await g.update({ id, version: 1.5, ...guide }), { ok: false, code: "INVALID" });
  assert.deepEqual(await g.update({ id: "nope", version: 1, ...guide }), { ok: false, code: "INVALID" });
  assert.deepEqual(await g.update({ version: 1, ...guide }), { ok: false, code: "INVALID" });
  assert.deepEqual(await g.archive({ id: "nope" }), { ok: false, code: "INVALID" });
  assert.deepEqual(await g.restore({}), { ok: false, code: "INVALID" });
  assert.equal(await g.get("nope"), null);
});

test("template input: label ≤80, body ≤1000, English non-blank", async () => {
  const t = templates.templateService(staff);
  const bad: unknown[] = [
    { ...template, label: { en: "x".repeat(81) } },
    { ...template, label: { en: "x", mm: "y".repeat(81) } },
    { ...template, body: { en: "x".repeat(1001) } },
    { ...template, body: { en: "\n\t " } },
    { ...template, title: { en: "a guide field" } },
  ];
  for (const input of bad) assert.deepEqual(await t.create(input), { ok: false, code: "INVALID" });
});
