import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let getStaffList: (query?: string) => Promise<Response>;
let ranges: { offset: number; limit: number }[];

// listStaff's SQL (order, paging, fields) is tested in staff-directory.test.ts and on Neon in
// staff-accounts.db.test.ts; here it is a fake over a fixed list.
const member = (id: number) => ({
  id,
  name: `Staff ${id}`,
  email: `staff${id}@meetta.test`,
  role: "admin" as const,
  createdAt: "2026-11-30T08:00:00.000Z",
  deactivated: false,
});
const fixture = Array.from({ length: 7 }, (_, index) => member(index + 1));

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { staffListResponse } = await import("./staff-list-route");
  const { getStaff } = createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders }));
  getStaffList = (query = "") =>
    staffListResponse(new Request(`http://localhost:3000/api/staff${query}`), {
      getStaff,
      listStaff: async (range) => {
        ranges.push(range);
        return { rows: fixture.slice(range.offset, range.offset + range.limit), total: fixture.length };
      },
    });
  ranges = [];
  await insertUser(t.auth, { email: "boss@meetta.test", role: "super_admin", password: "correct-horse" });
  await insertUser(t.auth, { email: "student@meetta.test", role: "student", password: "correct-horse" });
});

async function signInAs(email: string) {
  requestHeaders = await signIn(t.auth, email, "correct-horse");
}

test("signed out: 401 JSON, not a redirect, and never cached", async () => {
  const response = await getStaffList();
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("a session whose user is a student gets 401", async () => {
  await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "correct-horse" });
  await signInAs("admin@meetta.test");
  const row = t.store.user.find((candidate) => candidate.email === "admin@meetta.test");
  assert.ok(row);
  row.role = "student";
  assert.equal((await getStaffList()).status, 401);
});

test("staff get page 1 of 5 by default, no-store", async () => {
  await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "correct-horse" });
  await signInAs("admin@meetta.test");
  const response = await getStaffList();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { rows: fixture.slice(0, 5), total: 7, page: 1, pageSize: 5 });
  assert.deepEqual(ranges, [{ offset: 0, limit: 5 }]);
});

test("page and pageSize select one page of the list", async () => {
  await signInAs("boss@meetta.test");
  const body = await (await getStaffList("?page=2&pageSize=5")).json();
  assert.deepEqual(ranges, [{ offset: 5, limit: 5 }]);
  assert.deepEqual(body, { rows: fixture.slice(5), total: 7, page: 2, pageSize: 5 });
});

test("an unsupported page size or page is a 400, never a silent default", async () => {
  await signInAs("boss@meetta.test");
  for (const query of ["?pageSize=7", "?pageSize=1000", "?pageSize=abc", "?page=0", "?page=-1", "?page=1.5", "?page=x"]) {
    const response = await getStaffList(query);
    assert.equal(response.status, 400, query);
    assert.deepEqual(await response.json(), { error: "invalid" });
  }
  for (const pageSize of [5, 10, 25, 100]) {
    assert.equal((await getStaffList(`?pageSize=${pageSize}`)).status, 200);
  }
});
