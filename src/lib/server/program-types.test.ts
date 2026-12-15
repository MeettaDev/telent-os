import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";

// 26.1: program types (program-types.ts) with fake SQL runners.

let programTypes: typeof import("./program-types");

before(async () => {
  Object.assign(process.env, testEnv);
  programTypes = await import("./program-types");
});

type Query = { text: string; values: unknown[] };
const recorder = (answers: unknown[][]) => {
  const queries: Query[] = [];
  let i = 0;
  const run = async (query: { text: string; values: unknown[] }) => {
    queries.push({ text: query.text, values: query.values });
    return answers[i++] ?? [];
  };
  return { queries, run };
};
const programRow = {
  id: "caregiver",
  code: "caregiver",
  nameEn: "Caregiver",
  nameMm: null,
  active: true,
  sortOrder: 1,
  version: 2,
  routeCount: 2,
  updatedAt: new Date("2026-12-14T03:00:00.000Z"),
  updatedByName: "Aye Chan",
};

test("listProgramTypes: every program with its route count and editor's name, by sort order then English name", async () => {
  const { queries, run } = recorder([
    [
      programRow,
      {
        ...programRow,
        id: "x",
        code: "x",
        nameEn: "X",
        sortOrder: null,
        version: 1,
        routeCount: 0,
        updatedAt: null,
        updatedByName: null,
      },
    ],
  ]);
  const list = await programTypes.listProgramTypes(run);
  assert.deepEqual(list, {
    rows: [
      { ...programRow, updatedAt: "2026-12-14T03:00:00.000Z" },
      {
        id: "x",
        code: "x",
        nameEn: "X",
        nameMm: null,
        active: true,
        sortOrder: null,
        version: 1,
        routeCount: 0,
        updatedAt: null,
        updatedByName: null,
      },
    ],
  });
  const { programTypeListSchema } =
    await import("@/features/universities/program-types");
  assert.deepEqual(programTypeListSchema.parse(list), list);
  assert.equal(queries.length, 1);
  const [{ text }] = queries;
  assert.match(
    text,
    /count\(\*\)::int FROM routes r WHERE r\.program_type_id = p\.id/,
  );
  assert.match(text, /LEFT JOIN users u ON u\.id = p\.updated_by/);
  assert.match(
    text,
    /ORDER BY p\.sort_order NULLS LAST, lower\(p\.name_en\), p\.id/,
  );
  // The editor's name only: never ids or emails.
  assert.doesNotMatch(text, /email|AS "updatedBy"[^N]|SELECT \*|\.\*/);
});

test("getProgramType: the program, its routes and every other route (unconnected first); null when unknown", async () => {
  const connected = {
    id: "care",
    code: "care",
    nameEn: "Care",
    nameMm: null,
    active: true,
  };
  const candidates = [
    {
      id: "new",
      code: "new",
      nameEn: null,
      nameMm: null,
      active: false,
      programTypeId: null,
      programName: null,
    },
    {
      id: "gks_g",
      code: "gks_g",
      nameEn: "GKS grad",
      nameMm: null,
      active: true,
      programTypeId: "GKS",
      programName: "GKS scholarship",
    },
  ];
  const { queries, run } = recorder([[programRow], [connected], candidates]);
  const detail = await programTypes.getProgramType("caregiver", run);
  assert.deepEqual(detail, {
    program: { ...programRow, updatedAt: "2026-12-14T03:00:00.000Z" },
    routes: [connected],
    candidates,
  });
  const { programTypeDetailSchema } =
    await import("@/features/universities/program-types");
  assert.deepEqual(programTypeDetailSchema.parse(detail), detail);
  assert.equal(queries.length, 3);
  assert.ok(queries.every((q) => q.values.includes("caregiver")));
  assert.match(queries[1].text, /WHERE r\.program_type_id = \$1/);
  assert.match(
    queries[2].text,
    /WHERE r\.program_type_id IS DISTINCT FROM \$1/,
  );
  assert.match(
    queries[2].text,
    /ORDER BY r\.program_type_id IS NOT NULL, r\.sort_order NULLS LAST, r\.id/,
  );

  const missing = recorder([[], [], []]);
  assert.equal(await programTypes.getProgramType("nope", missing.run), null);
  // A code that cannot exist is not looked up.
  const bad = recorder([]);
  assert.equal(await programTypes.getProgramType("a b", bad.run), null);
  assert.equal(bad.queries.length, 0);
});

// Postgres errors as the Prisma Neon adapter reports them.
const pgError = (code: string, cause: Record<string, unknown> = {}) =>
  Object.assign(new Error("db"), {
    code: "P2010",
    meta: { driverAdapterError: { cause: { originalCode: code, ...cause } } },
  });
const uniqueOn = (fields: string[]) =>
  pgError("23505", {
    kind: "UniqueConstraintViolation",
    constraint: { fields },
  });

test("createProgramType: id = code, active, version 1, editor and time together; sort order defaults to max + 1", async () => {
  const { queries, run } = recorder([[{ id: "uat_prog_1", version: 1 }]]);
  const writer = programTypes.createProgramTypeWriter(run);
  assert.deepEqual(
    await writer.create({
      code: "uat_prog_1",
      nameEn: "UAT one",
      nameMm: null,
      sortOrder: null,
      userId: 7,
    }),
    { id: "uat_prog_1", version: 1 },
  );
  const [{ text, values }] = queries;
  assert.match(
    text,
    /INSERT INTO program_types \(id, code, name_en, name_mm, active, sort_order, version, updated_by, updated_at\)/,
  );
  assert.match(text, /VALUES \(\$1, \$2, \$3::text, \$4::text, true,/);
  assert.match(
    text,
    /COALESCE\(\$5::int, \(SELECT COALESCE\(max\(sort_order\), 0\) \+ 1 FROM program_types\)\),\s+1, \$6::int, now\(\)\)/,
  );
  // id and code are the same typed code.
  assert.deepEqual(values, [
    "uat_prog_1",
    "uat_prog_1",
    "UAT one",
    null,
    null,
    7,
  ]);
});

test("createProgramType: a taken code (any case) is DUPLICATE_CODE, a taken English name DUPLICATE_NAME, a CHECK INVALID", async () => {
  const input = {
    code: "GKS",
    nameEn: "GKS",
    nameMm: null,
    sortOrder: null,
    userId: 7,
  };
  const cases: [unknown, string][] = [
    [uniqueOn(["id"]), "DUPLICATE_CODE"],
    [uniqueOn(["code"]), "DUPLICATE_CODE"],
    [uniqueOn(["lower(code)"]), "DUPLICATE_CODE"],
    [uniqueOn(["lower(name_en)"]), "DUPLICATE_NAME"],
    [
      Object.assign(new Error("dup"), {
        code: "23505",
        constraint: "program_types_name_en_lower_key",
      }),
      "DUPLICATE_NAME",
    ],
    [
      Object.assign(new Error("dup"), {
        code: "23505",
        constraint: "program_types_code_lower_key",
      }),
      "DUPLICATE_CODE",
    ],
    [
      Object.assign(new Error("dup"), {
        code: "P2002",
        meta: { target: ["name_en"] },
      }),
      "DUPLICATE_NAME",
    ],
    [pgError("23514"), "INVALID"],
  ];
  for (const [error, expected] of cases) {
    const writer = programTypes.createProgramTypeWriter(async () => {
      throw error;
    });
    assert.equal(await writer.create(input), expected, JSON.stringify(error));
  }
  const broken = programTypes.createProgramTypeWriter(async () => {
    throw new Error("connection lost");
  });
  await assert.rejects(() => broken.create(input), /connection lost/);
});

test("saveProgramType: one versioned UPDATE that bumps the version and sets editor and time; never the code", async () => {
  const { queries, run } = recorder([[{ version: 3, found: true }]]);
  const writer = programTypes.createProgramTypeWriter(run);
  assert.deepEqual(
    await writer.save({
      id: "GKS",
      version: 2,
      nameEn: "GKS",
      nameMm: "မြန်မာ",
      sortOrder: 5,
      active: false,
      userId: 7,
    }),
    { version: 3 },
  );
  const [{ text, values }] = queries;
  assert.match(
    text,
    /UPDATE program_types SET name_en = \$\d+::text, name_mm = \$\d+::text, sort_order = \$\d+::int,\s+active = \$\d+, version = version \+ 1, updated_by = \$\d+::int, updated_at = now\(\)\s+WHERE id = \$\d+ AND version = \$\d+::int/,
  );
  assert.doesNotMatch(text, /\bcode =|SET id/);
  assert.ok(values.includes(false) && values.includes(7) && values.includes(2));
});

test("saveProgramType: STALE_VERSION, NOT_FOUND, DUPLICATE_NAME, INVALID", async () => {
  const input = {
    id: "GKS",
    version: 2,
    nameEn: "GKS",
    nameMm: null,
    sortOrder: 5,
    active: true,
    userId: 7,
  };
  for (const [rows, expected] of [
    [[{ version: null, found: true }], "STALE_VERSION"],
    [[{ version: null, found: false }], "NOT_FOUND"],
  ] as const) {
    const writer = programTypes.createProgramTypeWriter(async () => [...rows]);
    assert.equal(await writer.save(input), expected);
  }
  for (const [error, expected] of [
    [uniqueOn(["lower(name_en)"]), "DUPLICATE_NAME"],
    [pgError("23514"), "INVALID"],
  ] as const) {
    const writer = programTypes.createProgramTypeWriter(async () => {
      throw error;
    });
    assert.equal(await writer.save(input), expected);
  }
});

test("deleteProgramType: one statement, only at version and with no routes; HAS_ROUTES before STALE_VERSION", async () => {
  const { queries, run } = recorder([
    [{ deleted: true, current: 4, hasRoutes: false }],
  ]);
  const writer = programTypes.createProgramTypeWriter(run);
  assert.equal(
    await writer.remove({ id: "uat_prog_1", version: 4 }),
    "DELETED",
  );
  assert.equal(queries.length, 1);
  assert.match(
    queries[0].text,
    /DELETE FROM program_types p WHERE p\.id = \$\d+ AND p\.version = \$\d+::int\s+AND NOT EXISTS \(SELECT 1 FROM routes r WHERE r\.program_type_id = p\.id\)/,
  );
  for (const [row, expected] of [
    [{ deleted: false, current: null, hasRoutes: false }, "NOT_FOUND"],
    [{ deleted: false, current: 4, hasRoutes: true }, "HAS_ROUTES"],
    [{ deleted: false, current: 5, hasRoutes: true }, "HAS_ROUTES"],
    [{ deleted: false, current: 5, hasRoutes: false }, "STALE_VERSION"],
    // Changed after the statement's snapshot (a concurrent save held the row).
    [{ deleted: false, current: 4, hasRoutes: false }, "STALE_VERSION"],
  ] as const) {
    const w = programTypes.createProgramTypeWriter(async () => [row]);
    assert.equal(
      await w.remove({ id: "uat_prog_1", version: 4 }),
      expected,
      JSON.stringify(row),
    );
  }
  // A route connected between the check and the delete: the FK refuses it.
  const raced = programTypes.createProgramTypeWriter(async () => {
    throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
  });
  assert.equal(
    await raced.remove({ id: "uat_prog_1", version: 4 }),
    "HAS_ROUTES",
  );
});

test("setRouteProgram: compare-and-set on the current program, both columns together, editor and time, no version bump", async () => {
  const { queries, run } = recorder([
    [{ id: "care", nameEn: "GKS scholarship" }],
  ]);
  const writer = programTypes.createProgramTypeWriter(run);
  assert.deepEqual(
    await writer.setRouteProgram({
      routeId: "care",
      expectedFrom: "caregiver",
      to: "GKS",
      userId: 7,
    }),
    { program: { id: "GKS", nameEn: "GKS scholarship" } },
  );
  assert.equal(queries.length, 1);
  const [{ text, values }] = queries;
  assert.match(
    text,
    /UPDATE routes SET program_type_id = \$\d+::text, program_type = \$\d+::text,\s+updated_by = \$\d+::int, updated_at = now\(\)/,
  );
  assert.match(
    text,
    /WHERE id = \$\d+ AND program_type_id IS NOT DISTINCT FROM \$\d+::text/,
  );
  assert.match(
    text,
    /AND \(\$\d+::text IS NULL OR EXISTS \(SELECT 1 FROM program_types WHERE id = \$\d+::text AND active\)\)/,
  );
  assert.doesNotMatch(text, /version/);
  assert.deepEqual(
    values.filter((v) => v === "GKS").length >= 2 &&
      values.includes("caregiver") &&
      values.includes(7),
    true,
  );
});

test("setRouteProgram: removing writes both columns NULL", async () => {
  const { queries, run } = recorder([[{ id: "care", nameEn: null }]]);
  const writer = programTypes.createProgramTypeWriter(run);
  assert.deepEqual(
    await writer.setRouteProgram({
      routeId: "care",
      expectedFrom: "caregiver",
      to: null,
      userId: 7,
    }),
    { program: null },
  );
  assert.ok(queries[0].values.includes(null));
});

test("setRouteProgram: nothing updated reads the route again: ROUTE_CHANGED with where it is, NOT_FOUND, PROGRAM_INACTIVE", async () => {
  const input = { routeId: "care", expectedFrom: null, to: "GKS", userId: 7 };
  const cases: [Record<string, unknown>, unknown][] = [
    [
      { found: false, currentId: null, currentName: null, targetActive: true },
      "NOT_FOUND",
    ],
    [
      {
        found: true,
        currentId: "caregiver",
        currentName: "Caregiver",
        targetActive: true,
      },
      { changed: { id: "caregiver", nameEn: "Caregiver" } },
    ],
    [
      { found: true, currentId: null, currentName: null, targetActive: null },
      "NOT_FOUND",
    ],
    [
      { found: true, currentId: null, currentName: null, targetActive: false },
      "PROGRAM_INACTIVE",
    ],
    // Still where the client saw it and the target is active: changed and back meanwhile.
    [
      { found: true, currentId: null, currentName: null, targetActive: true },
      { changed: null },
    ],
  ];
  for (const [row, expected] of cases) {
    const { queries, run } = recorder([[], [row]]);
    const writer = programTypes.createProgramTypeWriter(run);
    assert.deepEqual(
      await writer.setRouteProgram(input),
      expected,
      JSON.stringify(row),
    );
    assert.equal(queries.length, 2);
    assert.match(
      queries[1].text,
      /LEFT JOIN program_types p ON p\.id = r\.program_type_id/,
    );
  }
  // A move to a program deleted meanwhile: the FK refuses it.
  const raced = programTypes.createProgramTypeWriter(async () => {
    throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
  });
  assert.equal(await raced.setRouteProgram(input), "NOT_FOUND");
});
