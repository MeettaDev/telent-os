import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser } from "./auth-test-utils";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let listStaff: typeof import("./staff-directory").listStaff;

beforeEach(async () => {
  t = await createTestAuth();
  ({ listStaff } = await import("./staff-directory"));
});

async function addUser(email: string, role: string, name: string) {
  const user = await insertUser(t.auth, { email, role, password: "correct-horse" });
  const row = t.store.user.find((candidate) => candidate.id === user.id);
  assert.ok(row);
  row.name = name;
  row.createdAt = new Date("2026-11-30T08:00:00.000Z");
  return Number(user.id);
}

test("lists only staff, super admins first, then by name", async () => {
  const zaw = await addUser("zaw@meetta.test", "admin", "Zaw");
  await addUser("student@meetta.test", "student", "Aung Student");
  const may = await addUser("may@meetta.test", "super_admin", "May");
  const aye = await addUser("aye@meetta.test", "admin", "aye");
  const bo = await addUser("bo@meetta.test", "super_admin", "Bo");

  const staff = await listStaff(t.auth);

  assert.deepEqual(
    staff.map((member) => [member.id, member.role]),
    [
      [bo, "super_admin"],
      [may, "super_admin"],
      [aye, "admin"],
      [zaw, "admin"],
    ],
  );
  assert.deepEqual(staff[0], {
    id: bo,
    name: "Bo",
    email: "bo@meetta.test",
    role: "super_admin",
    createdAt: "2026-11-30T08:00:00.000Z",
  });
});

test("returns an empty list when there are no staff", async () => {
  await addUser("student@meetta.test", "student", "Aung Student");
  assert.deepEqual(await listStaff(t.auth), []);
});
