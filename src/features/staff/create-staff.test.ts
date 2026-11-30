import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";
import type { CreateStaffInput } from "./schemas";

type Run = (input: CreateStaffInput) => Promise<unknown>;
let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let revalidated: string[];
let logged: string[];
let createStaff: Run;

const input: CreateStaffInput = { name: "Aye Chan", email: "aye.chan@meetta.test", password: "first-password", role: "admin" };

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  revalidated = [];
  logged = [];
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { createStaffAccount } = await import("@/lib/server/staff-accounts");
  const { createStaffWith } = await import("./create-staff");
  createStaff = createStaffWith({
    requireSuperAdmin: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireSuperAdmin,
    createStaffAccount: (data) => createStaffAccount(data, t.auth),
    revalidatePath: (path) => void revalidated.push(path),
    log: (line) => void logged.push(line),
  });
});

async function signInAs(role: string) {
  const user = await insertUser(t.auth, { email: `${role}@meetta.test`, role, password: "correct-horse" });
  requestHeaders = await signIn(t.auth, `${role}@meetta.test`, "correct-horse");
  return user;
}

async function redirectTarget(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const digest = error instanceof Error ? Reflect.get(error, "digest") : undefined;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw error;
  }
  return null;
}

test("a super admin adds staff and the list is revalidated", async () => {
  await signInAs("super_admin");
  assert.deepEqual(await createStaff(input), { ok: true });
  assert.ok(t.store.user.some((row) => row.email === "aye.chan@meetta.test" && row.role === "admin"));
  assert.deepEqual(revalidated, ["/staffs"]);
});

test("a successful create logs one audit line with actor, target and role, and no secrets", async () => {
  const actor = await signInAs("super_admin");
  await createStaff(input);
  const created = t.store.user.find((row) => row.email === input.email);
  assert.deepEqual(logged, [`staff.create actor=${actor.id} target=${created?.id} role=admin`]);
  assert.ok(!logged[0].includes(input.password) && !logged[0].includes(input.email));
});

test("failed creates log nothing", async () => {
  await signInAs("super_admin");
  await createStaff(input);
  logged = [];
  await createStaff(input);
  await createStaff({ ...input, password: "short" });
  assert.deepEqual(logged, []);
});

test("a signed-out caller is redirected to /login and nothing is created", async () => {
  assert.equal(await redirectTarget(() => createStaff(input)), "/login");
  assert.equal(t.store.user.length, 0);
  assert.deepEqual(revalidated, []);
});

test("an admin is refused and nothing is created", async () => {
  await signInAs("admin");
  assert.equal(await redirectTarget(() => createStaff(input)), "/");
  assert.equal(t.store.user.length, 1);
  assert.deepEqual(revalidated, []);
});

test("invalid input returns invalid without writing", async () => {
  await signInAs("super_admin");
  assert.deepEqual(await createStaff({ ...input, password: "short" }), { ok: false, error: "invalid" });
  assert.deepEqual(await createStaff({ ...input, role: "student" as "admin" }), { ok: false, error: "invalid" });
  assert.equal(t.store.user.length, 1);
});

test("an existing staff email returns staffExists", async () => {
  await signInAs("super_admin");
  await createStaff(input);
  revalidated = [];
  assert.deepEqual(await createStaff({ ...input, role: "super_admin" }), { ok: false, error: "staffExists" });
  assert.deepEqual(revalidated, []);
});

test("a student email returns emailUnavailable and the student is untouched", async () => {
  await signInAs("super_admin");
  await insertUser(t.auth, { email: "student@meetta.test", role: "student", password: "student-pass" });
  const before = structuredClone(t.store);
  assert.deepEqual(await createStaff({ ...input, email: "student@meetta.test" }), {
    ok: false,
    error: "emailUnavailable",
  });
  assert.deepEqual(t.store, before);
  assert.deepEqual(revalidated, []);
});
