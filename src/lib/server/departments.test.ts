import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";

// 26.5: the Departments page's reads and the writer's SQL, against a recording fake of runSql.

let departments: typeof import("./departments");

before(async () => {
  Object.assign(process.env, testEnv);
  departments = await import("./departments");
});

type Query = { text: string; values: unknown[] };
const recorder = (answers: (unknown[] | Error)[]) => {
  const queries: Query[] = [];
  let i = 0;
  const run = async (query: { text: string; values: unknown[] }) => {
    queries.push({ text: query.text, values: query.values });
    const answer = answers[i++] ?? [];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { queries, run };
};
const pgError = (code: string) =>
  Object.assign(new Error(`pg ${code}`), { code });

const nursing = {
  id: "dep-1",
  name: "Nursing",
  universityCount: 2,
  routeCount: 1,
  inUseCount: 1,
  linkCount: 3,
};

test("listDepartmentPage: one page A to Z ignoring case, counts per department, and the total", async () => {
  const { queries, run } = recorder([[nursing], [{ total: 11 }]]);
  const page = await departments.listDepartmentPage(
    { page: 3, pageSize: 5, q: "" },
    run,
  );
  assert.deepEqual(page, { rows: [nursing], total: 11, page: 3, pageSize: 5 });
  const [rows, total] = queries;
  assert.match(rows.text, /ORDER BY lower\(d\.name\), d\.name/);
  assert.match(rows.text, /LIMIT \$\d+ OFFSET \$\d+/);
  assert.ok(rows.values.includes(5) && rows.values.includes(10));
  // Links count live and retired offerings alike, as the delete rule does.
  assert.match(rows.text, /count\(DISTINCT o\.university_id\)/);
  assert.match(rows.text, /count\(DISTINCT o\.route_id\)/);
  assert.doesNotMatch(rows.text, /retired_at/);
  assert.match(rows.text, /university_assignments/);
  assert.match(rows.text, /employer_departments/);
  for (const query of queries) assert.doesNotMatch(query.text, /ILIKE/);
  assert.match(total.text, /count\(\*\)/);
});

test("listDepartmentPage: the search is trimmed, NFC, escaped and bound in both statements", async () => {
  const { queries, run } = recorder([[], [{ total: 0 }]]);
  await departments.listDepartmentPage(
    { page: 1, pageSize: 10, q: "  50%_off\\ Café " },
    run,
  );
  for (const query of queries) {
    assert.match(query.text, /d\.name ILIKE \$\d+/);
    assert.doesNotMatch(query.text, /50%/);
    assert.ok(query.values.includes("%50\\%\\_off\\\\ Café%"));
  }
});

test("getDepartment: a bad id reads nothing; an unknown id is null", async () => {
  const bad = recorder([]);
  assert.equal(await departments.getDepartment("dep 1;--", bad.run), null);
  assert.equal(bad.queries.length, 0);
  const unknown = recorder([[], []]);
  assert.equal(await departments.getDepartment("dep-9", unknown.run), null);
});

test("getDepartment: the department and each offering link with its university, route, degree, visa, program type, retired and in use", async () => {
  const link = {
    offeringId: "up-1",
    universityId: "7",
    universityName: "Busan University",
    routeId: "d4",
    routeName: "D-4 Language",
    degree: "bachelor",
    visaId: "D-4-1",
    programType: { id: "caregiver", nameEn: "Caregiver", nameMm: null },
    version: 4,
    retired: false,
    inUse: true,
  };
  const { queries, run } = recorder([
    [{ id: "dep-1", name: "Nursing" }],
    [
      link,
      {
        ...link,
        offeringId: "up-2",
        degree: null,
        visaId: null,
        programType: null,
        retired: true,
        inUse: false,
      },
    ],
  ]);
  assert.deepEqual(await departments.getDepartment("dep-1", run), {
    department: { id: "dep-1", name: "Nursing" },
    links: [
      link,
      {
        ...link,
        offeringId: "up-2",
        degree: null,
        visaId: null,
        programType: null,
        retired: true,
        inUse: false,
      },
    ],
  });
  assert.ok(queries.every((query) => query.values.includes("dep-1")));
  assert.match(queries[1].text, /pd\.department_id = \$\d+/);
  assert.match(queries[1].text, /o\.degree\b/);
  assert.match(queries[1].text, /o\.visa_id AS "visaId"/);
  assert.match(queries[1].text, /o\.version\b/);
});

test("create: refuses a name taken in any case inside the insert; the id never comes from the name", async () => {
  const { queries, run } = recorder([[{ id: "dep-abc", name: "Nursing" }]]);
  const writer = departments.createDepartmentWriter(run);
  assert.deepEqual(await writer.create({ name: "Nursing" }), {
    id: "dep-abc",
    name: "Nursing",
  });
  const [{ text, values }] = queries;
  assert.match(text, /INSERT INTO departments \(id, name\)/);
  assert.match(text, /lower\(name\) = lower\(\$\d+::text\)/);
  assert.match(text, /gen_random_uuid\(\)/);
  assert.doesNotMatch(text, /sha256/);
  assert.deepEqual([...new Set(values)], ["Nursing"]);

  assert.equal(
    await departments.createDepartmentWriter(recorder([[]]).run).create({
      name: "nursing",
    }),
    "DUPLICATE_NAME",
  );
  // Two adds racing for one exact name: the unique index refuses the second.
  assert.equal(
    await departments
      .createDepartmentWriter(recorder([pgError("23505")]).run)
      .create({ name: "Nursing" }),
    "DUPLICATE_NAME",
  );
  await assert.rejects(
    () =>
      departments
        .createDepartmentWriter(recorder([new Error("connection lost")]).run)
        .create({ name: "Nursing" }),
    /connection lost/,
  );
});

test("rename: compare-and-set on the name the client saw, refusing another department's name in any case", async () => {
  const { queries, run } = recorder([[{ id: "dep-1", name: "nursing" }]]);
  const writer = departments.createDepartmentWriter(run);
  assert.deepEqual(
    await writer.rename({
      id: "dep-1",
      expectedName: "Nursing",
      name: "nursing",
      userId: 7,
    }),
    { id: "dep-1", name: "nursing" },
  );
  assert.equal(queries.length, 1);
  const [{ text, values }] = queries;
  assert.match(
    text,
    /UPDATE departments SET name = \$\d+::text\s+WHERE id = \$\d+ AND name = \$\d+::text/,
  );
  // Its own row is not a duplicate: a case-only change of itself is allowed.
  assert.match(text, /lower\(name\) = lower\(\$\d+::text\) AND id <> \$\d+/);
  // In the same statement, every offering linking it moves to a new version (an open offering
  // dialog then saves STALE_VERSION instead of re-adding the old name); no history rows.
  assert.match(
    text,
    /UPDATE university_programs o SET version = o\.version \+ 1, updated_by = \$\d+::int, updated_at = now\(\)\s+WHERE EXISTS \(SELECT 1 FROM saved\) AND \$\d+::text <> \$\d+::text\s+AND o\.id IN \(SELECT pd\.university_program_id FROM university_program_departments pd\s+WHERE pd\.department_id = \$\d+\)/,
  );
  assert.doesNotMatch(text, /university_histories/);
  assert.ok(values.includes(7));
});

test("rename: a deadlock with an offering save is retried as a fresh statement", async () => {
  const { queries, run } = recorder([
    pgError("40P01"),
    [{ id: "dep-1", name: "IT 2" }],
  ]);
  assert.deepEqual(
    await departments.createDepartmentWriter(run).rename({
      id: "dep-1",
      expectedName: "IT",
      name: "IT 2",
      userId: 7,
    }),
    { id: "dep-1", name: "IT 2" },
  );
  assert.equal(queries.length, 2);
});

test("rename: nothing written → a fresh read says NOT_FOUND, STALE with the current name, or DUPLICATE_NAME; 23505 is DUPLICATE_NAME", async () => {
  const input = { id: "dep-1", expectedName: "Nursing", name: "IT", userId: 7 };
  const cases: [unknown[], unknown][] = [
    [[{ current: null, duplicate: false }], "NOT_FOUND"],
    [
      [{ current: "Nursing Science", duplicate: true }],
      { stale: { id: "dep-1", name: "Nursing Science" } },
    ],
    [[{ current: "Nursing", duplicate: true }], "DUPLICATE_NAME"],
    // Changed and changed back between the update and the read.
    [
      [{ current: "Nursing", duplicate: false }],
      { stale: { id: "dep-1", name: "Nursing" } },
    ],
  ];
  for (const [read, expected] of cases) {
    const { queries, run } = recorder([[], read]);
    assert.deepEqual(
      await departments.createDepartmentWriter(run).rename(input),
      expected,
    );
    assert.equal(queries.length, 2);
    assert.doesNotMatch(queries[1].text, /UPDATE|DELETE/);
  }
  assert.equal(
    await departments
      .createDepartmentWriter(recorder([pgError("23505")]).run)
      .rename(input),
    "DUPLICATE_NAME",
  );
});

test("remove: one DELETE at the name the client saw and only with no offering links", async () => {
  const { queries, run } = recorder([[{ id: "dep-1" }]]);
  assert.equal(
    await departments
      .createDepartmentWriter(run)
      .remove({ id: "dep-1", expectedName: "Nursing" }),
    "DELETED",
  );
  assert.equal(queries.length, 1);
  assert.match(
    queries[0].text,
    /DELETE FROM departments d WHERE d\.id = \$\d+ AND d\.name = \$\d+::text\s+AND NOT EXISTS \(SELECT 1 FROM university_program_departments pd WHERE pd\.department_id = d\.id\)/,
  );
});

test("remove: nothing deleted → NOT_FOUND, IN_USE, or STALE with the current name; FK 23503 is IN_USE", async () => {
  const input = { id: "dep-1", expectedName: "Nursing" };
  const cases: [unknown[], unknown][] = [
    [[{ current: null, linked: false }], "NOT_FOUND"],
    [[{ current: "Nursing", linked: true }], "IN_USE"],
    // Links first: a stale page that missed a link learns why it cannot delete.
    [[{ current: "Nursing Science", linked: true }], "IN_USE"],
    [
      [{ current: "Nursing Science", linked: false }],
      { stale: { id: "dep-1", name: "Nursing Science" } },
    ],
  ];
  for (const [read, expected] of cases) {
    const { run } = recorder([[], read]);
    assert.deepEqual(
      await departments.createDepartmentWriter(run).remove(input),
      expected,
    );
  }
  for (const error of [
    pgError("23503"),
    Object.assign(new Error("fk"), { code: "P2003" }),
  ])
    assert.equal(
      await departments
        .createDepartmentWriter(recorder([error]).run)
        .remove(input),
      "IN_USE",
    );
});

// 26.5 (added): link and unlink one department and one offering from the Departments page.

const linkInput = {
  departmentId: "dep-1",
  expectedName: "Nursing",
  offeringId: "a-care-caregiver",
  expectedVersion: 3,
  userId: 7,
};

test("link: one statement, at the offering's version, live only, under 20 links, not linked yet; bumps the version and writes the history row", async () => {
  const { queries, run } = recorder([[{ version: 4 }]]);
  assert.deepEqual(
    await departments.createDepartmentWriter(run).link(linkInput),
    { version: 4 },
  );
  assert.equal(queries.length, 1);
  const [{ text, values }] = queries;
  assert.match(
    text,
    /UPDATE university_programs SET version = version \+ 1, updated_by = \$\d+::int, updated_at = now\(\)\s+WHERE id = \$\d+ AND version = \$\d+::int AND retired_at IS NULL/,
  );
  assert.match(
    text,
    /SELECT id, name FROM departments WHERE id = \$\d+ AND name = \$\d+::text/,
  );
  assert.match(text, /\(SELECT n FROM existing_links\) < \$\d+/);
  assert.ok(values.includes(20));
  assert.match(
    text,
    /INSERT INTO university_program_departments \(id, university_program_id, department_id\)\s+SELECT 'upd-' \|\| left\(md5\(gen_random_uuid\(\)::text\), 16\)/,
  );
  // The same history row a dialog save writes: before from the snapshot, after with the new list.
  assert.match(
    text,
    /INSERT INTO university_histories \(university_id, university_program_id, before, after, changed_by\)/,
  );
  assert.match(text, /'departments'/);
  assert.ok(
    ["dep-1", "Nursing", "a-care-caregiver", 3, 7].every((v) =>
      values.includes(v),
    ),
  );
});

test("link: nothing written → a fresh read says NOT_FOUND, STALE, INVALID (retired), ALREADY_LINKED or LIMIT", async () => {
  const now = {
    offeringVersion: 3,
    retired: false,
    departmentName: "Nursing",
    linked: false,
    count: 2,
  };
  const cases: [object, string][] = [
    [{ ...now, offeringVersion: null, retired: null }, "NOT_FOUND"],
    [{ ...now, departmentName: null }, "NOT_FOUND"],
    [{ ...now, offeringVersion: 4 }, "STALE"],
    [{ ...now, departmentName: "Nursing Science" }, "STALE"],
    [{ ...now, retired: true }, "INVALID"],
    [{ ...now, linked: true }, "ALREADY_LINKED"],
    [{ ...now, count: 20 }, "LIMIT"],
    // Changed and changed back in between: the client refetches.
    [now, "STALE"],
  ];
  for (const [read, expected] of cases) {
    const { queries, run } = recorder([[], [read]]);
    assert.equal(
      await departments.createDepartmentWriter(run).link(linkInput),
      expected,
      JSON.stringify(read),
    );
    assert.doesNotMatch(queries[1].text, /INSERT|UPDATE|DELETE/);
  }
  // Races the statement's snapshot missed: the unique pair and the FKs refuse.
  for (const [error, expected] of [
    [pgError("23505"), "ALREADY_LINKED"],
    [pgError("23503"), "NOT_FOUND"],
  ] as const)
    assert.equal(
      await departments
        .createDepartmentWriter(recorder([error]).run)
        .link(linkInput),
      expected,
    );
});

const unlinkInput = {
  departmentId: "dep-1",
  offeringId: "a-care-caregiver",
  expectedVersion: 3,
  userId: 7,
};

test("unlink: one statement, at the offering's version, only a link no plan or employer uses; bumps the version and writes the history row", async () => {
  const { queries, run } = recorder([[{ version: 4 }]]);
  assert.deepEqual(
    await departments.createDepartmentWriter(run).unlink(unlinkInput),
    { version: 4 },
  );
  const [{ text }] = queries;
  assert.match(text, /WHERE id = \$\d+ AND version = \$\d+::int/);
  assert.match(text, /university_assignments/);
  assert.match(text, /employer_departments/);
  assert.match(text, /DELETE FROM university_program_departments/);
  assert.match(text, /INSERT INTO university_histories/);
});

test("unlink: nothing written → NOT_FOUND, STALE, IN_USE; FK 23503 is IN_USE", async () => {
  const now = {
    offeringVersion: 3,
    departmentFound: true,
    linked: true,
    inUse: false,
  };
  const cases: [object, string][] = [
    [{ ...now, offeringVersion: null }, "NOT_FOUND"],
    [{ ...now, departmentFound: false }, "NOT_FOUND"],
    [{ ...now, offeringVersion: 5 }, "STALE"],
    [{ ...now, linked: false, inUse: false }, "NOT_FOUND"],
    [{ ...now, inUse: true }, "IN_USE"],
    [now, "STALE"],
  ];
  for (const [read, expected] of cases) {
    const { run } = recorder([[], [read]]);
    assert.equal(
      await departments.createDepartmentWriter(run).unlink(unlinkInput),
      expected,
      JSON.stringify(read),
    );
  }
  assert.equal(
    await departments
      .createDepartmentWriter(recorder([pgError("23503")]).run)
      .unlink(unlinkInput),
    "IN_USE",
  );
});

test("listDepartmentOfferings: the university's live offerings with route, degree, program type, version, link count and whether this department is linked; null for an unknown department or university", async () => {
  const offering = {
    offeringId: "a-care-caregiver",
    routeId: "d4",
    routeName: "D-4 Language",
    degree: null,
    programType: null,
    version: 3,
    departmentCount: 2,
    linked: true,
  };
  const { queries, run } = recorder([
    [{ department: true, university: true }],
    [offering],
  ]);
  assert.deepEqual(
    await departments.listDepartmentOfferings("dep-1", BigInt(7), run),
    { offerings: [offering] },
  );
  assert.match(queries[1].text, /retired_at IS NULL/);
  assert.match(queries[1].text, /o\.university_id = \$\d+::bigint/);
  for (const found of [
    { department: false, university: true },
    { department: true, university: false },
  ]) {
    const missing = recorder([[found], [offering]]);
    assert.equal(
      await departments.listDepartmentOfferings(
        "dep-1",
        BigInt(7),
        missing.run,
      ),
      null,
    );
  }
  const bad = recorder([]);
  assert.equal(
    await departments.listDepartmentOfferings("dep 1", BigInt(7), bad.run),
    null,
  );
  assert.equal(bad.queries.length, 0);
});
