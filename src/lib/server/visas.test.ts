import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { RunSql } from "./sql";

let createVisa: typeof import("./visas").createVisa;
let deleteVisa: typeof import("./visas").deleteVisa;
let updateVisa: typeof import("./visas").updateVisa;

before(async () => {
  Object.assign(process.env, testEnv);
  ({ createVisa, deleteVisa, updateVisa } = await import("./visas"));
});

const rows =
  (...answers: unknown[][]): RunSql =>
  async () =>
    answers.shift() ?? [];

test("create: a taken code (any case) is DUPLICATE_CODE", async () => {
  assert.deepEqual(
    await createVisa(
      { code: "d-2-1", nameEn: "Name", nameMm: "", active: true },
      rows([]),
    ),
    { ok: false, code: "DUPLICATE_CODE" },
  );
  assert.deepEqual(
    await createVisa(
      { code: "F-1", nameEn: "Name", nameMm: "", active: true },
      rows([{ id: "F-1" }]),
    ),
    { ok: true },
  );
});

test("create and update refuse invalid input without touching the database", async () => {
  const never: RunSql = async () => assert.fail("no query");
  assert.deepEqual(
    await createVisa(
      { code: "bad code", nameEn: "Name", nameMm: "", active: true },
      never,
    ),
    { ok: false, code: "INVALID" },
  );
  assert.deepEqual(
    await updateVisa(
      { id: "D-2-1", nameEn: "", nameMm: "", active: true },
      never,
    ),
    { ok: false, code: "INVALID" },
  );
});

test("update: an unknown id is NOT_FOUND", async () => {
  assert.deepEqual(
    await updateVisa(
      { id: "X", nameEn: "Name", nameMm: "", active: false },
      rows([]),
    ),
    { ok: false, code: "NOT_FOUND" },
  );
});

test("delete: gone, in use, or deleted", async () => {
  assert.deepEqual(await deleteVisa({ id: "X" }, rows([], [])), {
    ok: false,
    code: "NOT_FOUND",
  });
  assert.deepEqual(
    await deleteVisa({ id: "D-2-1" }, rows([], [{ "?column?": 1 }])),
    { ok: false, code: "IN_USE" },
  );
  assert.deepEqual(await deleteVisa({ id: "F-1" }, rows([{ id: "F-1" }])), {
    ok: true,
  });
});
