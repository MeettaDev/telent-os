import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let getStaffList: (query?: string) => Promise<Response>;

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { listStaff } = await import("@/lib/server/staff-directory");
  const { staffListResponse } = await import("./staff-list-route");
  const { getStaff } = createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders }));
  getStaffList = (query = "") =>
    staffListResponse(new Request(`http://localhost:3000/api/staff${query}`), {
      getStaff,
      listStaff: (range) => listStaff(range, t.auth),
    });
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

test("staff get page 1 of 10 by default, with only the five public fields per row, no-store", async () => {
  await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "correct-horse" });
  await signInAs("admin@meetta.test");
  const response = await getStaffList();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.deepEqual({ ...body, rows: undefined }, { rows: undefined, total: 2, page: 1, pageSize: 10 });
  assert.deepEqual(
    body.rows.map((row: Record<string, unknown>) => row.email),
    ["boss@meetta.test", "admin@meetta.test"],
  );
  for (const row of body.rows) assert.deepEqual(Object.keys(row).sort(), ["createdAt", "email", "id", "name", "role"]);
});

test("page and pageSize select one page of the list", async () => {
  for (let index = 1; index <= 6; index++) {
    await insertUser(t.auth, { email: `admin${index}@meetta.test`, role: "admin", password: "correct-horse" });
  }
  await signInAs("boss@meetta.test");
  const body = await (await getStaffList("?page=2&pageSize=5")).json();
  assert.equal(body.total, 7);
  assert.equal(body.page, 2);
  assert.equal(body.pageSize, 5);
  assert.equal(body.rows.length, 2);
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
