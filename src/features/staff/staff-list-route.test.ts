import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let getStaffList: () => Promise<Response>;

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { listStaff } = await import("@/lib/server/staff-directory");
  const { staffListResponse } = await import("./staff-list-route");
  const { getStaff } = createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders }));
  getStaffList = () => staffListResponse({ getStaff, listStaff: () => listStaff(t.auth) });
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

test("staff get 200 with only the five public fields per row, no-store", async () => {
  await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "correct-horse" });
  await signInAs("admin@meetta.test");
  const response = await getStaffList();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const rows: Record<string, unknown>[] = await response.json();
  assert.deepEqual(
    rows.map((row) => row.email),
    ["boss@meetta.test", "admin@meetta.test"],
  );
  for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ["createdAt", "email", "id", "name", "role"]);
});
