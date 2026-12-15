import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn, testEnv } from "./auth-test-utils";
import type {
  ImportLookups,
  ImportPlan,
} from "@/features/universities/import/check";
import type { ImportStore } from "./catalog-import";
import { Prisma } from "./generated/prisma/client";
import {
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
} from "@/features/universities/import/types";

// 17.5 upload actions bound to a real Better Auth session and a fake store; plus the store's
// all-or-nothing write on a fake SQL runner that only commits when the transaction returns.

let mod: typeof import("./catalog-import");
let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let writes: { plan: ImportPlan; userId: number }[];
let lookupCalls: string[][];
let logged: string[];
let actions: ReturnType<typeof import("./catalog-import").createImportActions>;
let writeOutcome: Awaited<ReturnType<ImportStore["write"]>> | null;

const lookups: ImportLookups = {
  existingNames: [],
  routes: ["care", "e7m"],
  visas: [{ id: "D-2-1", code: "D-2-1" }],
  fields: ["auto", "care", "elec", "nurse", "ship"],
  departments: ["Elderly Care"],
};

const store: ImportStore = {
  async lookups(names) {
    lookupCalls.push(names);
    return {
      ...lookups,
      existingNames: names.filter(
        (n) => n.toLowerCase() === "yonsei university",
      ),
    };
  },
  async write(plan, userId) {
    writes.push({ plan, userId });
    return (
      writeOutcome ?? {
        universities: plan.length,
        programs: plan.reduce((n, u) => n + u.programs.length, 0),
      }
    );
  },
};

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./catalog-import");
});

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  writes = [];
  lookupCalls = [];
  logged = [];
  writeOutcome = null;
  const { createStaffGuards } = await import("./staff");
  actions = mod.createImportActions({
    requireStaff: createStaffGuards(() =>
      t.auth.api.getSession({ headers: requestHeaders }),
    ).requireStaff,
    store,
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

const csv = [
  "University name,Region,Program,Route,Departments,Fields",
  "Hanbit University,regional,Caregiver,care,Elderly Care,care",
  "Hanbit University,regional,Caregiver,care,Social Welfare,nurse",
].join("\n");
const mapping = [
  "universityName",
  "region",
  "program",
  "route",
  "departments",
  "fields",
];

function form(text = csv, name = "unis.csv", map: unknown = mapping) {
  const data = new FormData();
  data.set("file", new File([text], name));
  // null: no mapping field at all.
  if (map !== null)
    data.set("mapping", typeof map === "string" ? map : JSON.stringify(map));
  return data;
}

test("signed-out and student callers are sent to /login by every upload action; nothing is read or written", async () => {
  for (const role of [null, "student"]) {
    if (role) {
      await signInAs("admin");
      const row = t.store.user.find((u) => u.email === "admin@meetta.test");
      assert.ok(row);
      row.role = role;
    }
    for (const run of [
      () => actions.readColumns(form()),
      () => actions.preview(form()),
      () => actions.importUniversities(form()),
    ])
      assert.equal(await redirectTarget(run), "/login", String(role));
  }
  assert.deepEqual(writes, []);
  assert.deepEqual(lookupCalls, []);
});

test("readColumns returns each header with a sample and a guess", async () => {
  await signInAs("admin");
  assert.deepEqual(await actions.readColumns(form()), {
    ok: true,
    rowCount: 2,
    columns: [
      {
        header: "University name",
        sample: "Hanbit University",
        guess: "universityName",
      },
      { header: "Region", sample: "regional", guess: "region" },
      { header: "Program", sample: "Caregiver", guess: "program" },
      { header: "Route", sample: "care", guess: "route" },
      { header: "Departments", sample: "Elderly Care", guess: "departments" },
      { header: "Fields", sample: "care", guess: "fields" },
    ],
  });
});

test("file limits: missing file, over 2 MB, wrong type, over IMPORT_MAX_ROWS rows", async () => {
  await signInAs("admin");
  assert.deepEqual(await actions.preview(new FormData()), {
    ok: false,
    error: "FILE_MISSING",
  });
  assert.deepEqual(
    await actions.preview(form("x".repeat(2 * 1024 * 1024 + 1))),
    {
      ok: false,
      error: "FILE_TOO_LARGE",
    },
  );
  assert.deepEqual(await actions.preview(form(csv, "unis.txt")), {
    ok: false,
    error: "FILE_TYPE",
  });
  const many = [
    "University name,Region",
    ...Array.from({ length: IMPORT_MAX_ROWS + 1 }, (_, i) => `U${i},capital`),
  ].join("\n");
  assert.deepEqual(
    await actions.preview(form(many, "u.csv", ["universityName", "region"])),
    {
      ok: false,
      error: "TOO_MANY_ROWS",
    },
  );
  const fine = [
    "University name,Region",
    ...Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => `U${i},capital`),
  ].join("\n");
  assert.equal(
    (await actions.preview(form(fine, "u.csv", ["universityName", "region"])))
      .ok,
    true,
  );
});

test("a 1.5 MB csv under 500 rows is read and previewed (only Next's body limit sits in front)", async () => {
  await signInAs("admin");
  const note = "x".repeat(3_000);
  const big = [
    "University name,Region,Note",
    ...Array.from({ length: 500 }, (_, i) => `U${i},capital,${note}`),
  ].join("\n");
  assert.ok(big.length > 1.4 * 1024 * 1024 && big.length < IMPORT_MAX_BYTES);
  const result = await actions.preview(
    form(big, "big.csv", ["universityName", "region", null]),
  );
  assert.ok(result.ok);
  assert.equal(result.counts.universities, 500);
});

test("a 1 MB Fields item previews in under a second", async () => {
  await signInAs("admin");
  const big = `University name,Region,Program,Route,Fields\nHanbit,regional,X,care,${"q".repeat(1_000_000)}\n`;
  const started = Date.now();
  const result = await actions.preview(
    form(big, "f.csv", [
      "universityName",
      "region",
      "program",
      "route",
      "fields",
    ]),
  );
  assert.ok(Date.now() - started < 1_000, `${Date.now() - started} ms`);
  assert.ok(result.ok);
  assert.deepEqual(
    result.lines[0].errors.map((e) => [e.column, e.code]),
    [["fields", "INVALID_VALUE"]],
  );
});

test("the mapping is validated: JSON, one entry per column, known keys, required mapped", async () => {
  await signInAs("admin");
  for (const bad of [
    null,
    "{nope",
    ["universityName"],
    [...mapping.slice(0, 5), "bogus"],
  ])
    assert.deepEqual(await actions.preview(form(csv, "unis.csv", bad)), {
      ok: false,
      error: "MAPPING_INVALID",
    });
  assert.deepEqual(
    await actions.preview(
      form(csv, "unis.csv", [
        null,
        "region",
        "program",
        "route",
        "departments",
        "fields",
      ]),
    ),
    {
      ok: false,
      error: "MAPPING_MISSING_REQUIRED",
      missing: ["universityName"],
    },
  );
});

test("preview merges rows, flags new departments, and writes nothing", async () => {
  await signInAs("admin");
  const result = await actions.preview(form());
  assert.ok(result.ok);
  assert.deepEqual(result.counts, {
    universities: 1,
    programs: 1,
    errors: 0,
    warnings: 1,
  });
  assert.deepEqual(result.lines[0].departments, [
    { name: "Elderly Care", isNew: false },
    { name: "Social Welfare", isNew: true },
  ]);
  assert.deepEqual(lookupCalls, [["Hanbit University"]]);
  assert.deepEqual(writes, []);
});

test("import writes the plan once with the session user and logs counts", async () => {
  const userId = await signInAs("admin");
  assert.deepEqual(await actions.importUniversities(form()), {
    ok: true,
    universities: 1,
    programs: 1,
  });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].userId, userId);
  assert.deepEqual(writes[0].plan[0].programs[0].departments, [
    "Elderly Care",
    "Social Welfare",
  ]);
  assert.equal(writes[0].plan[0].programs[0].confirmed, false);
  assert.deepEqual(logged, [
    `catalog.university_import actor=${userId} universities=1 programs=1`,
  ]);
});

test("import re-checks: any error returns HAS_ERRORS with the preview and writes nothing", async () => {
  await signInAs("admin");
  const result = await actions.importUniversities(
    form(csv.replaceAll("Hanbit University", "Yonsei University")),
  );
  assert.equal(result.ok, false);
  assert.ok(!result.ok && result.error === "HAS_ERRORS");
  assert.equal(result.preview.lines[0].errors[0].code, "NAME_EXISTS");
  assert.deepEqual(writes, []);
});

test("import passes on the store's NAME_EXISTS and WRITE_FAILED", async () => {
  await signInAs("admin");
  writeOutcome = { error: "NAME_EXISTS", name: "Hanbit University" };
  assert.deepEqual(await actions.importUniversities(form()), {
    ok: false,
    error: "NAME_EXISTS",
    name: "Hanbit University",
  });
  writeOutcome = { error: "WRITE_FAILED" };
  assert.deepEqual(await actions.importUniversities(form()), {
    ok: false,
    error: "WRITE_FAILED",
  });
  assert.deepEqual(logged, []);
});

// ---- the store on a fake database ----

type Fake = {
  committed: string[];
  failAt?: number;
  /** The error thrown at failAt (default: a lost connection). */
  failWith?: unknown;
  takenNames?: string[];
  /** Names taken by others as seen after the transaction (default: takenNames). */
  takenLater?: string[];
  fieldsLanding?: number;
  /** The departments INSERT's SQL text, as last run. */
  departmentsSql?: string;
  linksSql?: string;
};

const list = (value: unknown) =>
  Array.isArray(value) ? value.map(String).join("|") : String(value);

/** Answers the set-based writer's 8 statements; pending writes are kept only when the transaction returns. */
function fakeDb(fake: Fake) {
  const transaction = async <T>(
    work: (run: (q: Prisma.Sql) => Promise<unknown[]>) => Promise<T>,
  ) => {
    const pending: string[] = [];
    let n = 0;
    const run = async (query: Prisma.Sql) => {
      if (fake.failAt === ++n)
        throw fake.failWith ?? new Error("connection lost");
      const text = query.sql;
      const v = query.values;
      if (text.includes("SELECT lower(university_name) AS name"))
        return (fake.takenNames ?? []).map((name) => ({ name }));
      if (text.includes("INSERT INTO universities")) {
        const names = v[1];
        assert.ok(Array.isArray(names));
        pending.push(
          `universities:${list(names)} by ${v[0]}`,
          "university history",
        );
        return names.map((name, i) => ({ id: String(i + 10), name }));
      }
      if (text.includes("LIKE ANY")) return [{ id: "a-care-caregiver" }];
      if (text.includes("INSERT INTO programs")) {
        pending.push(
          `programs:${list(v[0])} at ${list(v[1])} length ${list(v[16])} seats ${list(v[17])}`,
        );
        return [];
      }
      if (text.includes("INSERT INTO departments")) {
        fake.departmentsSql = text;
        pending.push(`departments:${list(v[0])}`);
        return [];
      }
      if (text.includes("INSERT INTO university_program_departments")) {
        fake.linksSql = text;
        pending.push(`links:${list(v[0])} / ${list(v[1])}`);
        return [{ n: Array.isArray(v[1]) ? v[1].length : 0 }];
      }
      if (text.includes("INSERT INTO university_program_fields")) {
        pending.push(`fields:${list(v[1])}`);
        return [
          { n: fake.fieldsLanding ?? (Array.isArray(v[1]) ? v[1].length : 0) },
        ];
      }
      if (text.includes("INSERT INTO university_histories")) {
        pending.push(`program history:${list(v[1])}`);
        return [];
      }
      throw new Error(`unexpected SQL: ${text.slice(0, 80)}`);
    };
    const result = await work(run);
    fake.committed.push(...pending);
    return result;
  };
  // Reads outside the transaction (after a rollback) see the names taken by others.
  const run = async () =>
    (fake.takenLater ?? fake.takenNames ?? []).map((name) => ({ name }));
  return { run, transaction };
}

const program: ImportPlan[number]["programs"][number] = {
  name: "Caregiver",
  routeId: "care",
  visaId: null,
  degree: null,
  departments: ["Elderly Care"],
  fields: ["care"],
  topikRequirement: null,
  minTopik: null,
  bankProofKrw: null,
  tuitionKrw: null,
  applicationFeeKrw: null,
  deadline: null,
  rounds: null,
  selection: null,
  source: null,
  note: null,
  confirmed: false,
  checkedAt: null,
  length: null,
  seats: null,
};
const uni = (name: string): ImportPlan[number] => ({
  fields: {
    name,
    nameKo: null,
    city: null,
    region: "regional",
    ownership: null,
    regionalVisa: false,
    intakeLabel: null,
    applicationOpens: null,
    applicationCloses: null,
    interviewNote: null,
    resultNote: null,
    tuitionDeadlineNote: null,
    admissionCertificateNote: null,
    orientationNote: null,
    documents: null,
    legalization: null,
    contactOffice: null,
    contactChannel: null,
    contactLast: null,
    guidelineUrl: null,
  },
  programs: [
    program,
    { ...program, name: "Second", length: "2 yrs", seats: 30 },
  ],
});

test("store.write: 8 set-based statements write everything in one transaction, ids picked up front", async () => {
  const fake: Fake = { committed: [] };
  const writer = mod.createImportStore(fakeDb(fake));
  assert.deepEqual(await writer.write([uni("A"), uni("B")], 5), {
    universities: 2,
    programs: 4,
  });
  assert.deepEqual(fake.committed, [
    "universities:A|B by 5",
    "university history",
    "programs:a-care-caregiver-2|a-care-second|b-care-caregiver|b-care-second at 10|10|11|11 length null|2 yrs|null|2 yrs seats null|30|null|30",
    "departments:Elderly Care",
    "links:a-care-caregiver-2|a-care-second|b-care-caregiver|b-care-second / Elderly Care|Elderly Care|Elderly Care|Elderly Care",
    "fields:care|care|care|care",
    "program history:a-care-caregiver-2|a-care-second|b-care-caregiver|b-care-second",
  ]);
});

test("store.write: a new department gets a random id, never one from its name (26.5: a renamed department keeps its old id)", async () => {
  const fake: Fake = { committed: [] };
  await mod.createImportStore(fakeDb(fake)).write([uni("A")], 5);
  assert.match(
    fake.departmentsSql ?? "",
    /SELECT 'dep-' \|\| left\(md5\(gen_random_uuid\(\)::text\), 16\), w\.name/,
  );
  assert.doesNotMatch(fake.departmentsSql ?? "", /sha256/);
});

test("store.write: a link gets a random id, never one from the department name; only the (offering, department) pair conflicts", async () => {
  const fake: Fake = { committed: [] };
  await mod.createImportStore(fakeDb(fake)).write([uni("A")], 5);
  assert.match(
    fake.linksSql ?? "",
    /SELECT 'upd-' \|\| left\(md5\(gen_random_uuid\(\)::text\), 16\), w\.program_id, d\.id/,
  );
  assert.match(
    fake.linksSql ?? "",
    /ON CONFLICT \(university_program_id, department_id\) DO NOTHING/,
  );
  assert.doesNotMatch(fake.linksSql ?? "", /sha256/);
});

test("store.write: a name with several case variants links the exact-case department first, else the lowest id (as the offering save)", async () => {
  const fake: Fake = { committed: [] };
  await mod.createImportStore(fakeDb(fake)).write([uni("A")], 5);
  assert.match(
    fake.linksSql ?? "",
    /WHERE lower\(d\.name\) = lower\(w\.name\)\s+ORDER BY d\.name = w\.name DESC, d\.id LIMIT 1/,
  );
});

test("store.write: a taken name, a missing field or a failed statement leaves nothing behind", async () => {
  const taken: Fake = { committed: [], takenNames: ["taken university"] };
  assert.deepEqual(
    await mod
      .createImportStore(fakeDb(taken))
      .write([uni("A"), uni("Taken University")], 5),
    { error: "NAME_EXISTS", name: "Taken University" },
  );
  assert.deepEqual(taken.committed, []);
  const fieldGone: Fake = { committed: [], fieldsLanding: 3 };
  assert.deepEqual(
    await mod
      .createImportStore(fakeDb(fieldGone))
      .write([uni("A"), uni("B")], 5),
    {
      error: "WRITE_FAILED",
    },
  );
  assert.deepEqual(fieldGone.committed, []);
  for (const failAt of [2, 4, 6, 8]) {
    const broken: Fake = { committed: [], failAt };
    assert.deepEqual(
      await mod
        .createImportStore(fakeDb(broken))
        .write([uni("A"), uni("B")], 5),
      {
        error: "WRITE_FAILED",
      },
    );
    assert.deepEqual(broken.committed, [], `fail at ${failAt}`);
  }
});

test("store.write: a unique violation on the university name key is NAME_EXISTS; any other is WRITE_FAILED", async () => {
  const nameKey = Object.assign(new Error("duplicate key"), {
    code: "23505",
    constraint: "universities_university_name_key",
  });
  // Another save added "B" (same case) between the name check and the insert.
  const raced: Fake = {
    committed: [],
    failAt: 2,
    failWith: nameKey,
    takenLater: ["b"],
  };
  assert.deepEqual(
    await mod.createImportStore(fakeDb(raced)).write([uni("A"), uni("B")], 5),
    {
      error: "NAME_EXISTS",
      name: "B",
    },
  );
  assert.deepEqual(raced.committed, []);
  // The Prisma adapter's shape, with the field list instead of the index name.
  const adapter = {
    code: "P2002",
    meta: {
      driverAdapterError: {
        cause: {
          kind: "UniqueConstraintViolation",
          constraint: { fields: ["university_name"] },
        },
      },
    },
  };
  assert.deepEqual(
    await mod
      .createImportStore(
        fakeDb({ committed: [], failAt: 2, failWith: adapter }),
      )
      .write([uni("A")], 5),
    { error: "NAME_EXISTS", name: "A" },
  );
  const otherKey = Object.assign(new Error("duplicate key"), {
    code: "23505",
    constraint: "department_name_key",
  });
  assert.deepEqual(
    await mod
      .createImportStore(
        fakeDb({ committed: [], failAt: 5, failWith: otherKey }),
      )
      .write([uni("A")], 5),
    { error: "WRITE_FAILED" },
  );
});

test("store.write never writes the photo columns (29.1): explicit INSERT columns only", async () => {
  const db = fakeDb({ committed: [] });
  const texts: string[] = [];
  const writer = mod.createImportStore({
    run: db.run,
    transaction: (work) =>
      db.transaction((run) =>
        work((query) => {
          texts.push(query.sql);
          return run(query);
        }),
      ),
  });
  await writer.write([uni("A")], 5);
  const insert = texts.find((text) => text.includes("INSERT INTO universities"));
  assert.ok(insert);
  assert.match(insert, /INSERT INTO universities \(university_name,/);
  for (const text of texts) assert.doesNotMatch(text, /photo/);
});
