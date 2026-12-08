import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";

test("display names can be changed only by the signed-in staff account", async () => {
  const { auth } = await createTestAuth();
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { updateStaffNameWith } = await import("./update-staff-name");
  let requestHeaders = new Headers();
  const writes: { userId: number; name: string }[] = [];
  let active = true;
  const updateName = updateStaffNameWith({
    requireStaff: createStaffGuards(() => auth.api.getSession({ headers: requestHeaders })).requireStaff,
    writeName: async (userId, name) => {
      writes.push({ userId, name });
      return active;
    },
  });

  await assert.rejects(updateName("Aye Chan"), /NEXT_REDIRECT/);
  assert.equal(writes.length, 0);

  for (const role of ["admin", "super_admin"]) {
    const email = `${role}@meetta.test`;
    const user = await insertUser(auth, { email, role, password: "correct-horse" });
    requestHeaders = await signIn(auth, email, "correct-horse");

    const before: number = writes.length;
    assert.deepEqual(await updateName("   "), { ok: false, error: "invalid" });
    assert.deepEqual(await updateName("a".repeat(101)), { ok: false, error: "invalid" });
    assert.deepEqual(await updateName({ name: "Aye Chan", userId: 999 }), { ok: false, error: "invalid" });
    assert.equal(writes.length, before);
    assert.deepEqual(await updateName("  Aye Chan  "), { ok: true });
    assert.deepEqual(writes.at(-1), { userId: Number(user.id), name: "Aye Chan" });
  }

  active = false;
  assert.deepEqual(await updateName("Aye Chan"), { ok: false, error: "inactive" });
});
