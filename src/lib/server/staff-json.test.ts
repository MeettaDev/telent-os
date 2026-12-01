import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let getStaff: () => Promise<{ userId: number } | null>;
let staffJson: typeof import("./staff-json").staffJson;
let reads: number;

const load = async () => (reads++, { ok: true });
const loadNothing = async () => (reads++, null);

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  reads = 0;
  const { createStaffGuards } = await import("./staff");
  ({ staffJson } = await import("./staff-json"));
  ({ getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers: requestHeaders }),
  ));
  for (const [email, role] of [
    ["admin@meetta.test", "admin"],
    ["boss@meetta.test", "super_admin"],
  ])
    await insertUser(t.auth, { email, role, password: "correct-horse" });
});

async function signInAs(email: string) {
  requestHeaders = await signIn(t.auth, email, "correct-horse");
}

test("signed out: 401 JSON before any read, no-store", async () => {
  const response = await staffJson(getStaff, load);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(reads, 0);
});

test("a session whose user is now a student: 401 before any read", async () => {
  await signInAs("admin@meetta.test");
  const row = t.store.user.find((user) => user.email === "admin@meetta.test");
  assert.ok(row);
  row.role = "student";
  assert.equal((await staffJson(getStaff, load)).status, 401);
  assert.equal(reads, 0);
});

test("both staff roles: 200 with the body, no-store", async () => {
  for (const email of ["admin@meetta.test", "boss@meetta.test"]) {
    await signInAs(email);
    const response = await staffJson(getStaff, load);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

test("a null body: 404 not_found, no-store", async () => {
  await signInAs("admin@meetta.test");
  const response = await staffJson(getStaff, loadNothing);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found" });
  assert.equal(response.headers.get("cache-control"), "no-store");
});
