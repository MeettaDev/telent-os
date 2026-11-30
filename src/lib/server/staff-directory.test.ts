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

test("lists only staff, super admins first, then by name, with the staff total", async () => {
  const zaw = await addUser("zaw@meetta.test", "admin", "Zaw");
  await addUser("student@meetta.test", "student", "Aung Student");
  const may = await addUser("may@meetta.test", "super_admin", "May");
  const aye = await addUser("aye@meetta.test", "admin", "Aye");
  const bo = await addUser("bo@meetta.test", "super_admin", "Bo");

  const { rows, total } = await listStaff({ offset: 0, limit: 10 }, t.auth);

  assert.equal(total, 4);
  assert.deepEqual(
    rows.map((member) => [member.id, member.role]),
    [
      [bo, "super_admin"],
      [may, "super_admin"],
      [aye, "admin"],
      [zaw, "admin"],
    ],
  );
  assert.deepEqual(rows[0], {
    id: bo,
    name: "Bo",
    email: "bo@meetta.test",
    role: "super_admin",
    createdAt: "2026-11-30T08:00:00.000Z",
  });
});

test("pages keep the order across the super admin / admin boundary", async () => {
  for (const [name, role] of [
    ["Cho", "super_admin"],
    ["Ali", "super_admin"],
    ["Bo", "super_admin"],
    ["Zin", "admin"],
    ["Hla", "admin"],
    ["Aye", "admin"],
    ["Mya", "admin"],
  ]) {
    await addUser(`${name.toLowerCase()}@meetta.test`, role, name);
  }
  await addUser("student@meetta.test", "student", "Aaa Student");
  const names = async (offset: number, limit: number) => {
    const { rows, total } = await listStaff({ offset, limit }, t.auth);
    assert.equal(total, 7);
    return rows.map((member) => member.name);
  };

  assert.deepEqual(await names(0, 2), ["Ali", "Bo"]);
  assert.deepEqual(await names(2, 2), ["Cho", "Aye"]);
  assert.deepEqual(await names(4, 2), ["Hla", "Mya"]);
  assert.deepEqual(await names(6, 2), ["Zin"]);
  assert.deepEqual(await names(8, 2), []);
});

test("returns no rows and a zero total when there are no staff", async () => {
  await addUser("student@meetta.test", "student", "Aung Student");
  assert.deepEqual(await listStaff({ offset: 0, limit: 10 }, t.auth), { rows: [], total: 0 });
});
