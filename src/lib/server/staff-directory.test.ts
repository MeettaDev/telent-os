import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { RunSql } from "./sql";

// The SQL's order and paging across the active/deactivated boundary run on Neon in
// staff-accounts.db.test.ts; here, what listStaff sends and how it shapes the rows.
let listStaff: typeof import("./staff-directory").listStaff;
let queries: { sql: string; values: unknown[] }[];
let result: unknown[];
const run: RunSql = async (query) => {
  queries.push({ sql: query.sql, values: query.values });
  return result;
};

beforeEach(async () => {
  Object.assign(process.env, testEnv);
  ({ listStaff } = await import("./staff-directory"));
  queries = [];
});

const row = (id: number, role: string, deactivated = false) => ({
  total: 3,
  id,
  name: `Staff ${id}`,
  email: `staff${id}@meetta.test`,
  role,
  createdAt: new Date("2026-11-30T08:00:00.000Z"),
  deactivated,
});

test("one query for the page and the total; rows carry deactivated and only the public fields", async () => {
  result = [row(1, "super_admin"), row(2, "admin"), row(3, "admin", true)];
  const { rows, total } = await listStaff({ offset: 5, limit: 25 }, run);
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].values, [5, 25]);
  assert.equal(total, 3);
  assert.deepEqual(rows[2], {
    id: 3,
    name: "Staff 3",
    email: "staff3@meetta.test",
    role: "admin",
    createdAt: "2026-11-30T08:00:00.000Z",
    deactivated: true,
  });
  assert.deepEqual(
    rows.map((member) => [member.id, member.deactivated]),
    [
      [1, false],
      [2, false],
      [3, true],
    ],
  );
});

test("a page past the end keeps the total with no rows", async () => {
  result = [{ total: 3, id: null, name: null, email: null, role: null, createdAt: null, deactivated: null }];
  assert.deepEqual(await listStaff({ offset: 10, limit: 5 }, run), { rows: [], total: 3 });
});

test("a non-staff row never reaches the client", async () => {
  result = [row(1, "student")];
  assert.deepEqual((await listStaff({ offset: 0, limit: 5 }, run)).rows, []);
});
