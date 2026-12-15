import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  createTestAuth,
  insertUser,
  signIn,
} from "@/lib/server/auth-test-utils";
import type {
  DepartmentActions,
  DepartmentWriter,
} from "@/lib/server/departments";

// 26.5: the department actions from src/lib/server/departments.ts, bound to a real Better Auth
// session and an in-memory store whose writer keeps the database's rules (exact-name compare,
// unique name in any case, delete only with no offering links).

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let names: Map<string, string>;
let linked: Set<string>;
let logged: string[];
let writes: number;
type Offering = {
  version: number;
  retired: boolean;
  departments: Set<string>;
  /** Department ids whose link a plan or an employer uses. */
  inUse: Set<string>;
  updatedBy: number | null;
};
let offerings: Map<string, Offering>;
let actions: DepartmentActions;

const taken = (name: string, except?: string) =>
  [...names].some(
    ([id, other]) =>
      id !== except && other.toLowerCase() === name.toLowerCase(),
  );

const writer: DepartmentWriter = {
  async create({ name }) {
    writes += 1;
    if (taken(name)) return "DUPLICATE_NAME";
    const id = `dep-new${names.size}`;
    names.set(id, name);
    return { id, name };
  },
  async rename({ id, expectedName, name, userId }) {
    writes += 1;
    const current = names.get(id);
    if (current === undefined) return "NOT_FOUND";
    if (current !== expectedName) return { stale: { id, name: current } };
    if (taken(name, id)) return "DUPLICATE_NAME";
    names.set(id, name);
    // As the statement does: every offering linking it moves to a new version.
    if (name !== expectedName)
      for (const offering of offerings.values())
        if (offering.departments.has(id)) {
          offering.version += 1;
          offering.updatedBy = userId;
        }
    return { id, name };
  },
  async remove({ id, expectedName }) {
    writes += 1;
    const current = names.get(id);
    if (current === undefined) return "NOT_FOUND";
    if (linked.has(id)) return "IN_USE";
    if (current !== expectedName) return { stale: { id, name: current } };
    names.delete(id);
    return "DELETED";
  },
  async link({
    departmentId,
    expectedName,
    offeringId,
    expectedVersion,
    userId,
  }) {
    writes += 1;
    const offering = offerings.get(offeringId);
    const name = names.get(departmentId);
    if (!offering || name === undefined) return "NOT_FOUND";
    if (offering.version !== expectedVersion || name !== expectedName)
      return "STALE";
    if (offering.retired) return "INVALID";
    if (offering.departments.has(departmentId)) return "ALREADY_LINKED";
    if (offering.departments.size >= 20) return "LIMIT";
    offering.departments.add(departmentId);
    offering.version += 1;
    offering.updatedBy = userId;
    return { version: offering.version };
  },
  async unlink({ departmentId, offeringId, expectedVersion, userId }) {
    writes += 1;
    const offering = offerings.get(offeringId);
    if (!offering || !names.has(departmentId)) return "NOT_FOUND";
    if (offering.version !== expectedVersion) return "STALE";
    if (!offering.departments.has(departmentId)) return "NOT_FOUND";
    if (offering.inUse.has(departmentId)) return "IN_USE";
    offering.departments.delete(departmentId);
    offering.version += 1;
    offering.updatedBy = userId;
    return { version: offering.version };
  },
};

const offering = (version: number, departments: string[]): Offering => ({
  version,
  retired: false,
  departments: new Set(departments),
  inUse: new Set(),
  updatedBy: null,
});

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  names = new Map([
    ["dep-1", "Nursing"],
    ["dep-2", "IT"],
  ]);
  linked = new Set(["dep-2"]);
  offerings = new Map([
    ["off-a", offering(3, ["dep-2"])],
    ["off-b", offering(1, [])],
  ]);
  logged = [];
  writes = 0;
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { createDepartmentActions } = await import("@/lib/server/departments");
  actions = createDepartmentActions({
    requireStaff: createStaffGuards(() =>
      t.auth.api.getSession({ headers: requestHeaders }),
    ).requireStaff,
    writer,
    log: (line) => void logged.push(line),
  });
});

async function signInAs(role: string) {
  const user = await insertUser(t.auth, {
    email: `${role}@meetta.test`,
    role,
    password: "correct-horse",
  });
  requestHeaders = await signIn(t.auth, `${role}@meetta.test`, "correct-horse");
  return Number(user.id);
}

async function redirectTarget(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const digest =
      error instanceof Error ? Reflect.get(error, "digest") : undefined;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT"))
      return digest.split(";")[2];
    throw error;
  }
  return null;
}

const calls = () => [
  () => actions.createDepartment({ name: "UAT Dept 26.5" }),
  () =>
    actions.renameDepartment({
      id: "dep-1",
      expectedName: "Nursing",
      name: "Nursing Science",
    }),
  () => actions.deleteDepartment({ id: "dep-1", expectedName: "Nursing" }),
  () =>
    actions.linkDepartment({
      departmentId: "dep-1",
      expectedName: "Nursing",
      offeringId: "off-a",
      expectedVersion: 3,
    }),
  () =>
    actions.unlinkDepartment({
      departmentId: "dep-2",
      offeringId: "off-a",
      expectedVersion: 3,
    }),
];

test("signed-out, student and deactivated staff callers are sent to /login and nothing is written", async () => {
  for (const kind of [null, "student", "deactivated"]) {
    if (kind) {
      const staffRole = kind === "student" ? "admin" : "super_admin";
      await signInAs(staffRole);
      const row = t.store.user.find(
        (candidate) => candidate.email === `${staffRole}@meetta.test`,
      );
      assert.ok(row);
      if (kind === "student") row.role = "student";
      else row.deactivatedAt = new Date();
    }
    for (const call of calls())
      assert.equal(await redirectTarget(call), "/login", String(kind));
  }
  assert.equal(writes, 0);
  assert.deepEqual(logged, []);
  assert.deepEqual([...names.values()], ["Nursing", "IT"]);
});

test("admin and super_admin may use every department action", async () => {
  for (const role of ["admin", "super_admin"]) {
    await signInAs(role);
    const created = await actions.createDepartment({ name: `UAT ${role}` });
    assert.equal(created.ok, true, role);
  }
});

test("createDepartment: trimmed name, the new department back, logged with actor and id only", async () => {
  const userId = await signInAs("admin");
  const result = await actions.createDepartment({ name: "  UAT Dept 26.5 " });
  assert.ok(result.ok);
  assert.deepEqual(result.department, {
    id: result.department.id,
    name: "UAT Dept 26.5",
  });
  assert.deepEqual(logged, [
    `catalog.department_create actor=${userId} department=${result.department.id}`,
  ]);
});

test("createDepartment: a name taken in any case is DUPLICATE_NAME", async () => {
  await signInAs("admin");
  assert.deepEqual(await actions.createDepartment({ name: "nursing" }), {
    ok: false,
    code: "DUPLICATE_NAME",
  });
  assert.deepEqual(logged, []);
});

test("every action refuses invalid input as INVALID without writing", async () => {
  await signInAs("admin");
  const bad: (() => Promise<{ ok: boolean; code?: string }>)[] = [
    () => actions.createDepartment({ name: "" }),
    () => actions.createDepartment({ name: "   " }),
    () => actions.createDepartment({ name: "x".repeat(161) }),
    () => actions.createDepartment({ name: "Line\nbreak" }),
    () => actions.createDepartment({ name: "Nul\u0000" }),
    // A client may send anything.
    () => actions.createDepartment(JSON.parse('{"name":7}')),
    () =>
      actions.renameDepartment({
        id: "dep 1",
        expectedName: "Nursing",
        name: "X",
      }),
    () =>
      actions.renameDepartment({ id: "dep-1", expectedName: "", name: "X" }),
    () =>
      actions.renameDepartment({
        id: "dep-1",
        expectedName: "Nursing",
        name: "a\r\nb",
      }),
    () => actions.deleteDepartment({ id: "", expectedName: "Nursing" }),
    () => actions.deleteDepartment(JSON.parse('{"id":"dep-1"}')),
  ];
  for (const call of bad)
    assert.deepEqual(await call(), { ok: false, code: "INVALID" });
  assert.equal(writes, 0);
});

test("renameDepartment: renames at the name seen; a case-only change of itself is allowed; logged", async () => {
  const userId = await signInAs("admin");
  assert.deepEqual(
    await actions.renameDepartment({
      id: "dep-1",
      expectedName: "Nursing",
      name: " NURSING ",
    }),
    { ok: true, department: { id: "dep-1", name: "NURSING" } },
  );
  assert.equal(names.get("dep-1"), "NURSING");
  assert.deepEqual(logged, [
    `catalog.department_rename actor=${userId} department=dep-1`,
  ]);
});

test("renameDepartment: another department's name in any case is DUPLICATE_NAME; a stale name is STALE with the current one; unknown is NOT_FOUND", async () => {
  await signInAs("admin");
  assert.deepEqual(
    await actions.renameDepartment({
      id: "dep-1",
      expectedName: "Nursing",
      name: "it",
    }),
    { ok: false, code: "DUPLICATE_NAME" },
  );
  names.set("dep-1", "Nursing Science");
  assert.deepEqual(
    await actions.renameDepartment({
      id: "dep-1",
      expectedName: "Nursing",
      name: "Care",
    }),
    {
      ok: false,
      code: "STALE",
      current: { id: "dep-1", name: "Nursing Science" },
    },
  );
  assert.deepEqual(
    await actions.renameDepartment({
      id: "dep-9",
      expectedName: "Nursing",
      name: "Care",
    }),
    { ok: false, code: "NOT_FOUND" },
  );
  assert.equal(names.get("dep-1"), "Nursing Science");
  assert.deepEqual(logged, []);
});

test("deleteDepartment: deletes an unlinked department at the name seen; logged", async () => {
  const userId = await signInAs("admin");
  assert.deepEqual(
    await actions.deleteDepartment({ id: "dep-1", expectedName: "Nursing" }),
    { ok: true },
  );
  assert.equal(names.has("dep-1"), false);
  assert.deepEqual(logged, [
    `catalog.department_delete actor=${userId} department=dep-1`,
  ]);
});

test("deleteDepartment: linked is IN_USE, a stale name STALE with the current one, unknown NOT_FOUND; nothing deleted", async () => {
  await signInAs("admin");
  assert.deepEqual(
    await actions.deleteDepartment({ id: "dep-2", expectedName: "IT" }),
    { ok: false, code: "IN_USE" },
  );
  assert.deepEqual(
    await actions.deleteDepartment({ id: "dep-1", expectedName: "nursing" }),
    { ok: false, code: "STALE", current: { id: "dep-1", name: "Nursing" } },
  );
  assert.deepEqual(
    await actions.deleteDepartment({ id: "dep-9", expectedName: "X" }),
    { ok: false, code: "NOT_FOUND" },
  );
  assert.equal(names.size, 2);
  assert.deepEqual(logged, []);
});

// Link and unlink from the Departments page.

const link = (over: object = {}) =>
  actions.linkDepartment({
    departmentId: "dep-1",
    expectedName: "Nursing",
    offeringId: "off-a",
    expectedVersion: 3,
    ...over,
  });
const unlink = (over: object = {}) =>
  actions.unlinkDepartment({
    departmentId: "dep-2",
    offeringId: "off-a",
    expectedVersion: 3,
    ...over,
  });

test("linkDepartment: links at the offering's version, returns the new version, editor from the session; logged", async () => {
  const userId = await signInAs("admin");
  assert.deepEqual(await link(), { ok: true, version: 4 });
  const saved = offerings.get("off-a");
  assert.ok(saved);
  assert.deepEqual([...saved.departments], ["dep-2", "dep-1"]);
  assert.equal(saved.updatedBy, userId);
  assert.deepEqual(logged, [
    `catalog.department_link actor=${userId} department=dep-1 offering=off-a version=4`,
  ]);
});

test("linkDepartment: STALE (version or name), INVALID (retired), ALREADY_LINKED, LIMIT, NOT_FOUND; nothing changes", async () => {
  await signInAs("admin");
  assert.deepEqual(await link({ expectedVersion: 2 }), {
    ok: false,
    code: "STALE",
  });
  assert.deepEqual(await link({ expectedName: "nursing" }), {
    ok: false,
    code: "STALE",
  });
  assert.deepEqual(await link({ departmentId: "dep-2", expectedName: "IT" }), {
    ok: false,
    code: "ALREADY_LINKED",
  });
  assert.deepEqual(await link({ offeringId: "off-x" }), {
    ok: false,
    code: "NOT_FOUND",
  });
  const b = offerings.get("off-b");
  assert.ok(b);
  b.retired = true;
  assert.deepEqual(await link({ offeringId: "off-b", expectedVersion: 1 }), {
    ok: false,
    code: "INVALID",
  });
  b.retired = false;
  b.departments = new Set(Array.from({ length: 20 }, (_, i) => `dep-x${i}`));
  assert.deepEqual(await link({ offeringId: "off-b", expectedVersion: 1 }), {
    ok: false,
    code: "LIMIT",
  });
  assert.equal(offerings.get("off-a")?.version, 3);
  assert.deepEqual(logged, []);
});

test("unlinkDepartment: removes an unused link at the version; IN_USE, STALE, NOT_FOUND otherwise; logged", async () => {
  const userId = await signInAs("admin");
  const a = offerings.get("off-a");
  assert.ok(a);
  a.inUse.add("dep-2");
  assert.deepEqual(await unlink(), { ok: false, code: "IN_USE" });
  assert.deepEqual(await unlink({ expectedVersion: 9 }), {
    ok: false,
    code: "STALE",
  });
  assert.deepEqual(await unlink({ departmentId: "dep-1" }), {
    ok: false,
    code: "NOT_FOUND",
  });
  assert.deepEqual(logged, []);
  a.inUse.clear();
  assert.deepEqual(await unlink(), { ok: true, version: 4 });
  assert.deepEqual([...a.departments], []);
  assert.deepEqual(logged, [
    `catalog.department_unlink actor=${userId} department=dep-2 offering=off-a version=4`,
  ]);
});

test("link and unlink refuse invalid input as INVALID without writing", async () => {
  await signInAs("admin");
  for (const call of [
    () => link({ departmentId: "dep 1" }),
    () => link({ expectedName: "" }),
    () => link({ offeringId: "" }),
    () => link({ expectedVersion: 0 }),
    () => link({ expectedVersion: "3" }),
    () => unlink({ offeringId: "x".repeat(101) }),
    () => unlink({ expectedVersion: 1.5 }),
  ])
    assert.deepEqual(await call(), { ok: false, code: "INVALID" });
  assert.equal(writes, 0);
});

test("renameDepartment: every offering linking it gets a new version and the session's editor; a save at the old version is then STALE", async () => {
  const userId = await signInAs("admin");
  assert.deepEqual(
    await actions.renameDepartment({
      id: "dep-2",
      expectedName: "IT",
      name: "Information Technology",
    }),
    {
      ok: true,
      department: { id: "dep-2", name: "Information Technology" },
    },
  );
  const a = offerings.get("off-a");
  assert.equal(a?.version, 4);
  assert.equal(a?.updatedBy, userId);
  assert.equal(offerings.get("off-b")?.version, 1);
  assert.deepEqual(await unlink({ expectedVersion: 3 }), {
    ok: false,
    code: "STALE",
  });
});
