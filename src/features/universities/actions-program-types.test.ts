import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  createTestAuth,
  insertUser,
  signIn,
} from "@/lib/server/auth-test-utils";
import type {
  ProgramTypeActions,
  ProgramTypeWriter,
} from "@/lib/server/program-types";

// 26.1: the program type actions from src/lib/server/program-types.ts, bound to a real Better Auth session
// and an in-memory store whose writer keeps the database's rules (version check, unique code and
// name in any case, delete only when empty, compare-and-set of the route's program).

type Program = {
  id: string;
  nameEn: string;
  nameMm: string | null;
  active: boolean;
  sortOrder: number | null;
  version: number;
  updatedBy: number | null;
};
type Route = {
  programTypeId: string | null;
  programType: string | null;
  version: number;
  updatedBy: number | null;
};

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let programs: Map<string, Program>;
let routes: Map<string, Route>;
let logged: string[];
let writes: number;
let actions: ProgramTypeActions;

const program = (id: string, nameEn: string, sortOrder: number): Program => ({
  id,
  nameEn,
  nameMm: null,
  active: true,
  sortOrder,
  version: 1,
  updatedBy: null,
});

const writer: ProgramTypeWriter = {
  async create({ code, nameEn, nameMm, sortOrder, userId }) {
    writes += 1;
    const lower = (text: string) => text.toLowerCase();
    const all = [...programs.values()];
    if (all.some((p) => lower(p.id) === lower(code))) return "DUPLICATE_CODE";
    if (all.some((p) => lower(p.nameEn) === lower(nameEn)))
      return "DUPLICATE_NAME";
    const max = Math.max(0, ...all.map((p) => p.sortOrder ?? 0));
    programs.set(code, {
      id: code,
      nameEn,
      nameMm,
      active: true,
      sortOrder: sortOrder ?? max + 1,
      version: 1,
      updatedBy: userId,
    });
    return { id: code, version: 1 };
  },
  async save({ id, version, userId, ...fields }) {
    writes += 1;
    const current = programs.get(id);
    if (!current) return "NOT_FOUND";
    if (current.version !== version) return "STALE_VERSION";
    if (
      [...programs.values()].some(
        (p) =>
          p.id !== id && p.nameEn.toLowerCase() === fields.nameEn.toLowerCase(),
      )
    )
      return "DUPLICATE_NAME";
    programs.set(id, {
      ...current,
      ...fields,
      version: version + 1,
      updatedBy: userId,
    });
    return { version: version + 1 };
  },
  async remove({ id, version }) {
    writes += 1;
    const current = programs.get(id);
    if (!current) return "NOT_FOUND";
    if ([...routes.values()].some((r) => r.programTypeId === id))
      return "HAS_ROUTES";
    if (current.version !== version) return "STALE_VERSION";
    programs.delete(id);
    return "DELETED";
  },
  async setRouteProgram({ routeId, expectedFrom, to, userId }) {
    writes += 1;
    const route = routes.get(routeId);
    if (!route) return "NOT_FOUND";
    const ref = (id: string | null) => {
      const p = id === null ? undefined : programs.get(id);
      return p ? { id: p.id, nameEn: p.nameEn } : null;
    };
    if (route.programTypeId !== expectedFrom)
      return { changed: ref(route.programTypeId) };
    const target = to === null ? null : programs.get(to);
    if (target === undefined) return "NOT_FOUND";
    if (target && !target.active) return "PROGRAM_INACTIVE";
    routes.set(routeId, {
      ...route,
      programTypeId: to,
      programType: to,
      updatedBy: userId,
    });
    return { program: ref(to) };
  },
};

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  programs = new Map([
    ["caregiver", program("caregiver", "Caregiver", 1)],
    ["GKS", program("GKS", "GKS scholarship", 5)],
  ]);
  routes = new Map([
    [
      "care",
      {
        programTypeId: "caregiver",
        programType: "caregiver",
        version: 4,
        updatedBy: null,
      },
    ],
    [
      "uat_route_26",
      { programTypeId: null, programType: null, version: 1, updatedBy: null },
    ],
  ]);
  logged = [];
  writes = 0;
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { createProgramTypeActions } =
    await import("@/lib/server/program-types");
  actions = createProgramTypeActions({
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
  () =>
    actions.createProgramType({
      code: "uat_prog_1",
      nameEn: "UAT one",
      nameMm: null,
      sortOrder: null,
    }),
  () =>
    actions.saveProgramType({
      id: "GKS",
      version: 1,
      nameEn: "Renamed",
      nameMm: null,
      sortOrder: 5,
      active: false,
    }),
  () => actions.deleteProgramType({ id: "GKS", version: 1 }),
  () =>
    actions.setRouteProgram({
      routeId: "uat_route_26",
      expectedFrom: null,
      to: "GKS",
    }),
];

test("signed-out, student and deactivated staff callers are sent to /login and nothing is written", async () => {
  for (const kind of [null, "student", "deactivated"]) {
    if (kind) {
      // A fresh staff user each time: the student one can no longer sign in.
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
  assert.equal(programs.size, 2);
});

test("admin and super_admin may use every program type action", async () => {
  for (const role of ["admin", "super_admin"]) {
    await signInAs(role);
    const created = await actions.createProgramType({
      code: `uat_${role}`,
      nameEn: `UAT ${role}`,
    });
    assert.equal(created.ok, true, role);
  }
});

test("createProgramType: id = code, active, editor from the session, sort order after the last; logged", async () => {
  const userId = await signInAs("admin");
  const result = await actions.createProgramType({
    code: "uat_prog_1",
    nameEn: "  UAT one ",
    nameMm: " ",
    sortOrder: null,
    // Never trusted.
    ...({ active: false, version: 9, updatedBy: 999, id: "x" } as object),
  });
  assert.deepEqual(result, { ok: true, id: "uat_prog_1", version: 1 });
  assert.deepEqual(programs.get("uat_prog_1"), {
    id: "uat_prog_1",
    nameEn: "UAT one",
    nameMm: null,
    active: true,
    sortOrder: 6,
    version: 1,
    updatedBy: userId,
  });
  assert.deepEqual(logged, [
    `catalog.program_type_create actor=${userId} program=uat_prog_1`,
  ]);
});

test("createProgramType: a taken code or name, any case, is refused; a retry of the same add is DUPLICATE_CODE", async () => {
  await signInAs("admin");
  const add = { code: "uat_prog_1", nameEn: "UAT one" };
  assert.equal((await actions.createProgramType(add)).ok, true);
  assert.deepEqual(await actions.createProgramType(add), {
    ok: false,
    code: "DUPLICATE_CODE",
  });
  assert.deepEqual(
    await actions.createProgramType({ code: "gks", nameEn: "Other" }),
    { ok: false, code: "DUPLICATE_CODE" },
  );
  assert.deepEqual(
    await actions.createProgramType({ code: "new", nameEn: "CAREGIVER" }),
    { ok: false, code: "DUPLICATE_NAME" },
  );
  assert.equal(programs.size, 3);
});

test("createProgramType: invalid input is INVALID and the writer is never called", async () => {
  await signInAs("admin");
  for (const input of [
    { code: "a b", nameEn: "X" },
    { code: "x".repeat(31), nameEn: "X" },
    { code: "ok", nameEn: "" },
    { code: "ok", nameEn: "A\nB" },
    { code: "ok", nameEn: "X", sortOrder: -1 },
    null,
  ])
    assert.deepEqual(
      await actions.createProgramType(input as never),
      { ok: false, code: "INVALID" },
      JSON.stringify(input),
    );
  assert.equal(writes, 0);
});

test("saveProgramType: renames, sorts and deactivates at the version; a second tab's save is STALE_VERSION", async () => {
  const userId = await signInAs("admin");
  const edit = {
    id: "GKS",
    version: 1,
    nameEn: "GKS scholarship (Korea)",
    nameMm: "ဂျီကေအက်စ်",
    sortOrder: 2,
    active: false,
  };
  assert.deepEqual(await actions.saveProgramType(edit), {
    ok: true,
    version: 2,
  });
  assert.deepEqual(
    await actions.saveProgramType({ ...edit, nameEn: "Second tab" }),
    { ok: false, code: "STALE_VERSION" },
  );
  assert.deepEqual(programs.get("GKS"), {
    id: "GKS",
    nameEn: "GKS scholarship (Korea)",
    nameMm: "ဂျီကေအက်စ်",
    active: false,
    sortOrder: 2,
    version: 2,
    updatedBy: userId,
  });
  assert.deepEqual(logged, [
    `catalog.program_type_save actor=${userId} program=GKS version=2`,
  ]);
});

test("saveProgramType: unknown id NOT_FOUND, another program's name DUPLICATE_NAME, bad input INVALID", async () => {
  await signInAs("admin");
  const edit = {
    id: "GKS",
    version: 1,
    nameEn: "GKS",
    nameMm: null,
    sortOrder: null,
    active: true,
  };
  assert.deepEqual(await actions.saveProgramType({ ...edit, id: "nope" }), {
    ok: false,
    code: "NOT_FOUND",
  });
  assert.deepEqual(
    await actions.saveProgramType({ ...edit, nameEn: "caregiver" }),
    { ok: false, code: "DUPLICATE_NAME" },
  );
  const before = writes;
  for (const patch of [{ version: 0 }, { active: "yes" }, { nameEn: " " }])
    assert.deepEqual(
      await actions.saveProgramType({ ...edit, ...patch } as never),
      { ok: false, code: "INVALID" },
      JSON.stringify(patch),
    );
  assert.equal(writes, before);
});

test("deleteProgramType: only an empty program; one with routes is HAS_ROUTES, a stale or gone one refused", async () => {
  const userId = await signInAs("admin");
  assert.deepEqual(
    await actions.deleteProgramType({ id: "caregiver", version: 1 }),
    { ok: false, code: "HAS_ROUTES" },
  );
  assert.deepEqual(await actions.deleteProgramType({ id: "GKS", version: 7 }), {
    ok: false,
    code: "STALE_VERSION",
  });
  assert.deepEqual(await actions.deleteProgramType({ id: "GKS", version: 1 }), {
    ok: true,
  });
  // A retry after it went through.
  assert.deepEqual(await actions.deleteProgramType({ id: "GKS", version: 1 }), {
    ok: false,
    code: "NOT_FOUND",
  });
  assert.deepEqual(await actions.deleteProgramType({ id: "" } as never), {
    ok: false,
    code: "INVALID",
  });
  assert.deepEqual(logged, [
    `catalog.program_type_delete actor=${userId} program=GKS`,
  ]);
});

test("deleteProgramType from a stale modal after another tab connected a route is refused with the reason", async () => {
  await signInAs("admin");
  assert.equal(
    (
      await actions.setRouteProgram({
        routeId: "uat_route_26",
        expectedFrom: null,
        to: "GKS",
      })
    ).ok,
    true,
  );
  assert.deepEqual(await actions.deleteProgramType({ id: "GKS", version: 1 }), {
    ok: false,
    code: "HAS_ROUTES",
  });
  assert.ok(programs.has("GKS"));
});

test("setRouteProgram: connect, move and remove write both columns and the editor, never the route version; logged", async () => {
  const userId = await signInAs("admin");
  assert.deepEqual(
    await actions.setRouteProgram({
      routeId: "uat_route_26",
      expectedFrom: null,
      to: "GKS",
    }),
    { ok: true, program: { id: "GKS", nameEn: "GKS scholarship" } },
  );
  assert.deepEqual(
    await actions.setRouteProgram({
      routeId: "uat_route_26",
      expectedFrom: "GKS",
      to: "caregiver",
    }),
    { ok: true, program: { id: "caregiver", nameEn: "Caregiver" } },
  );
  assert.deepEqual(
    await actions.setRouteProgram({
      routeId: "uat_route_26",
      expectedFrom: "caregiver",
      to: null,
    }),
    { ok: true, program: null },
  );
  assert.deepEqual(routes.get("uat_route_26"), {
    programTypeId: null,
    programType: null,
    version: 1,
    updatedBy: userId,
  });
  assert.deepEqual(logged, [
    `catalog.route_program_set actor=${userId} route=uat_route_26 from=none to=GKS`,
    `catalog.route_program_set actor=${userId} route=uat_route_26 from=GKS to=caregiver`,
    `catalog.route_program_set actor=${userId} route=uat_route_26 from=caregiver to=none`,
  ]);
});

test("setRouteProgram: two tabs connect the same route to A and B: one wins, the other learns where it went", async () => {
  await signInAs("admin");
  const connect = (to: string) =>
    actions.setRouteProgram({
      routeId: "uat_route_26",
      expectedFrom: null,
      to,
    });
  assert.equal((await connect("caregiver")).ok, true);
  assert.deepEqual(await connect("GKS"), {
    ok: false,
    code: "ROUTE_CHANGED",
    current: { id: "caregiver", nameEn: "Caregiver" },
  });
  assert.equal(routes.get("uat_route_26")?.programType, "caregiver");
  assert.equal(logged.length, 1);
});

test("setRouteProgram: removing from a stale modal after another tab moved the route leaves it in the new program", async () => {
  await signInAs("admin");
  assert.equal(
    (
      await actions.setRouteProgram({
        routeId: "care",
        expectedFrom: "caregiver",
        to: "GKS",
      })
    ).ok,
    true,
  );
  assert.deepEqual(
    await actions.setRouteProgram({
      routeId: "care",
      expectedFrom: "caregiver",
      to: null,
    }),
    {
      ok: false,
      code: "ROUTE_CHANGED",
      current: { id: "GKS", nameEn: "GKS scholarship" },
    },
  );
  assert.equal(routes.get("care")?.programTypeId, "GKS");
});

test("setRouteProgram: an inactive target is PROGRAM_INACTIVE; an unknown route or program NOT_FOUND; bad input INVALID", async () => {
  await signInAs("admin");
  const gks = programs.get("GKS");
  assert.ok(gks);
  programs.set("GKS", { ...gks, active: false });
  const move = { routeId: "uat_route_26", expectedFrom: null, to: "GKS" };
  assert.deepEqual(await actions.setRouteProgram(move), {
    ok: false,
    code: "PROGRAM_INACTIVE",
  });
  assert.deepEqual(await actions.setRouteProgram({ ...move, to: "gone" }), {
    ok: false,
    code: "NOT_FOUND",
  });
  assert.deepEqual(
    await actions.setRouteProgram({ ...move, routeId: "nope" }),
    { ok: false, code: "NOT_FOUND" },
  );
  const before = writes;
  for (const input of [
    { routeId: "uat_route_26", to: "GKS" },
    { ...move, to: "a b" },
    { ...move, routeId: "" },
  ])
    assert.deepEqual(
      await actions.setRouteProgram(input as never),
      { ok: false, code: "INVALID" },
      JSON.stringify(input),
    );
  assert.equal(writes, before);
  assert.equal(routes.get("uat_route_26")?.programTypeId, null);
  assert.deepEqual(logged, []);
});
