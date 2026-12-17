import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { RunSql, Transact } from "./sql";

// The 21.1 SQL store with a scripted runner: which statements run, in what order, with which bound
// values, and how each database answer maps to the contract. The same SQL ran on Neon in a
// rolled-back transaction (trigger, unique index, FKs, the version race).

let employers: typeof import("./employers");
before(async () => {
  Object.assign(process.env, testEnv);
  employers = await import("./employers");
});

type Statement = { text: string; values: unknown[] };
type Rule = [RegExp, unknown[] | (() => unknown[])];
let statements: Statement[];
let rules: Rule[];

/** Answers each statement with the first rule matching its text; no match is an empty result. */
const run: RunSql = async (query) => {
  statements.push({ text: query.text, values: query.values });
  const rule = rules.find(([pattern]) => pattern.test(query.text));
  if (!rule) return [];
  return typeof rule[1] === "function" ? rule[1]() : rule[1];
};
const transact: Transact = (fn) => fn(run);
const pgError = (code: string) => () => {
  throw Object.assign(new Error(`db said ${code} secret detail`), { code });
};
const ran = (pattern: RegExp) => statements.filter((s) => pattern.test(s.text));

beforeEach(() => {
  statements = [];
  rules = [];
});

const values = {
  companyName: "Hanil Machinery",
  field: "Machinery",
  region: "Gyeongnam" as const,
  jobs: ["Welder"],
  departmentIds: ["upd-1", "upd-2"],
  routes: ["e7m" as const, "care_ba" as const],
  partnerStatus: "agreement" as const,
  checkedBy: 7,
  checkedOn: "2026-12-01",
  showOnWebsite: false,
  websiteLine: null as string | null,
};

const CHECKER = /FROM users[\s\S]*FOR SHARE/;
const LIVE_DEPTS =
  /FROM university_program_departments pd[\s\S]*FOR SHARE OF up/;
const LOCK = /FROM employers[\s\S]*FOR UPDATE/;
const INSERT = /INSERT INTO employers /;
const UPDATE = /UPDATE employers/;

// ---- reads ----

const row = {
  id: "12",
  companyName: "Hanil Machinery",
  field: "Machinery",
  region: "Gyeongnam",
  jobs: ["Welder", "CNC operator"],
  routes: ["e7m", "care_ba"],
  partnerStatus: "agreement",
  checkedBy: { id: 7, name: "Hsu Wai", deactivated: false },
  checkedOn: "2026-12-08",
  retired: false,
  version: 2,
  showOnWebsite: true,
  websiteLine: "Hires our welders",
};

test("list: one page sorted by name, total, chip counts; the search is escaped and bound", async () => {
  rules = [
    [/AS caregiver/, [{ all: 3, e7m: 2, root: 0, caregiver: 1, total: 3 }]],
    [/ORDER BY lower\(e\.company_name\), e\.id/, [row]],
  ];
  const page = await employers.listEmployers(
    { page: 1, pageSize: 5, q: "  50%_off\\ ", route: "all", retired: false },
    run,
  );
  assert.deepEqual(page, {
    rows: [row],
    total: 3,
    page: 1,
    pageSize: 5,
    counts: { all: 3, e7m: 2, root: 0, caregiver: 1 },
  });
  for (const s of statements) {
    assert.doesNotMatch(s.text, /50%/);
    assert.ok(s.values.includes("%50\\%\\_off\\\\%"), JSON.stringify(s.values));
    assert.match(s.text, /company_name ILIKE/);
    assert.match(s.text, /unnest\(e\.jobs\)/);
    assert.match(s.text, /e\.retired_at IS NOT NULL\) = /);
  }
  // Caregiver counts care or care_ba once per employer.
  assert.match(statements[0].text, /route_id IN \('care', 'care_ba'\)/);
});

test("list: the chip counts ignore the route; the rows and total apply it; Caregiver covers care_ba", async () => {
  rules = [
    [/AS caregiver/, [{ all: 3, e7m: 2, root: 0, caregiver: 1, total: 1 }]],
    [/ORDER BY/, [row]],
  ];
  await employers.listEmployers(
    { page: 1, pageSize: 5, q: "", route: "care", retired: true },
    run,
  );
  const [counts, rows] = statements;
  assert.match(
    counts.text,
    /FILTER \(WHERE EXISTS[\s\S]*route_id IN \('care', 'care_ba'\)[\s\S]*\)::int AS total/,
  );
  assert.match(rows.text, /route_id IN \('care', 'care_ba'\)/);
  assert.ok(counts.values.includes(true));
});

test("list: a page past the end shows the last page; no rows is page 1", async () => {
  rules = [
    [/AS caregiver/, [{ all: 12, e7m: 0, root: 0, caregiver: 0, total: 12 }]],
    [/ORDER BY/, []],
  ];
  const page = await employers.listEmployers(
    { page: 9, pageSize: 5, q: "", route: "all", retired: false },
    run,
  );
  assert.equal(page.page, 3);
  // LIMIT 5 OFFSET 10
  assert.deepEqual(statements[1].values.slice(-2), [5, 10]);
  statements = [];
  rules = [
    [/AS caregiver/, [{ all: 0, e7m: 0, root: 0, caregiver: 0, total: 0 }]],
  ];
  const empty = await employers.listEmployers(
    { page: 4, pageSize: 5, q: "", route: "all", retired: false },
    run,
  );
  assert.equal(empty.page, 1);
  assert.deepEqual(empty.rows, []);
});

test("detail: departments with label and retired flag, creator and ISO created time", async () => {
  rules = [
    [
      /FROM employers e/,
      [
        {
          ...row,
          departments: [
            {
              id: "upd-1",
              label: "Ajou University · Mechanical",
              retired: false,
              routeId: "e7m",
            },
            {
              id: "upd-2",
              label: "Busan University · Nursing",
              retired: true,
              routeId: null,
            },
          ],
          createdBy: { name: "Aye Chan" },
          createdAt: new Date("2026-12-08T03:00:00.000Z"),
        },
      ],
    ],
  ];
  const detail = await employers.getEmployer("12", run);
  assert.equal(detail?.employer.createdAt, "2026-12-08T03:00:00.000Z");
  assert.equal(detail?.employer.departments[1].retired, true);
  assert.deepEqual(
    detail?.employer.departments.map((d) => d.routeId),
    ["e7m", null],
  );
  assert.match(statements[0].text, /'routeId', up\.route_id/);
  assert.equal(detail?.employer.checkedBy.name, "Hsu Wai");
  assert.match(statements[0].text, /' · '/);
});

test("detail: a bad id is null without a query; an unknown id is null", async () => {
  for (const id of ["0", "abc", "1.5", "-1", "99999999999999999999"])
    assert.equal(await employers.getEmployer(id, run), null, id);
  assert.equal(statements.length, 0);
  assert.equal(await employers.getEmployer("404", run), null);
});

test("department options: live programs only, labelled University · Department", async () => {
  rules = [
    [
      /university_program_departments/,
      [{ id: "upd-1", label: "Ajou University · Mechanical", routeId: "e7m" }],
    ],
  ];
  assert.deepEqual(await employers.listDepartmentOptions(run), {
    options: [
      { id: "upd-1", label: "Ajou University · Mechanical", routeId: "e7m" },
    ],
  });
  assert.match(statements[0].text, /up\.retired_at IS NULL/);
});

test("handlers: 401 JSON without staff and nothing read; 404 for an unknown employer", async () => {
  let loads = 0;
  const load = async () => {
    loads++;
    return null;
  };
  const noStaff = async () => null;
  for (const response of [
    await employers.employersResponse(new URLSearchParams(), {
      getStaff: noStaff,
      list: load,
    }),
    await employers.employerResponse("1", { getStaff: noStaff, get: load }),
    await employers.departmentOptionsResponse({
      getStaff: noStaff,
      list: load,
    }),
  ]) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "unauthorized" });
  }
  assert.equal(loads, 0);
  const missing = await employers.employerResponse("1", {
    getStaff: async () => ({ userId: 5 }),
    get: load,
  });
  assert.equal(missing.status, 404);
  // Bad query values fall back to the defaults.
  let seen: unknown;
  await employers.employersResponse(new URLSearchParams("page=x&route=d4"), {
    getStaff: async () => ({ userId: 5 }),
    list: async (query) => {
      seen = query;
      return { ok: true };
    },
  });
  assert.deepEqual(seen, {
    page: 1,
    pageSize: 5,
    q: "",
    route: "all",
    retired: false,
  });
});

// ---- writes ----

const writer = () => employers.createEmployerWriter(transact);

test("create: checker read FOR SHARE, links checked live, then the row and its links", async () => {
  rules = [
    [CHECKER, [{ ok: true }]],
    [LIVE_DEPTS, [{ id: "upd-1" }, { id: "upd-2" }]],
    [INSERT, [{ id: "31", version: 1 }]],
  ];
  assert.deepEqual(await writer().create({ values, userId: 5 }), {
    id: "31",
    version: 1,
  });
  assert.deepEqual(
    statements.map(
      (s) => s.text.match(/INSERT INTO \w+|FOR SHARE OF up|FOR SHARE/)?.[0],
    ),
    [
      "FOR SHARE",
      "FOR SHARE OF up",
      "INSERT INTO employers",
      "INSERT INTO employer_routes",
      "INSERT INTO employer_departments",
    ],
  );
  const insert = ran(INSERT)[0];
  assert.ok(insert.values.includes("Hanil Machinery"));
  assert.ok(insert.values.includes(5));
});

test("create: an inactive or student checker is refused before any write", async () => {
  rules = [[CHECKER, []]];
  assert.equal(
    await writer().create({ values, userId: 5 }),
    "INACTIVE_CHECKER",
  );
  assert.equal(ran(/INSERT/).length, 0);
});

test("create: a retired or missing department is refused before any write", async () => {
  rules = [
    [CHECKER, [{ ok: true }]],
    [LIVE_DEPTS, [{ id: "upd-1" }]],
  ];
  assert.equal(await writer().create({ values, userId: 5 }), "INVALID");
  assert.equal(ran(/INSERT/).length, 0);
});

test("create: no departments skips the department check and insert", async () => {
  rules = [
    [CHECKER, [{ ok: true }]],
    [INSERT, [{ id: "31", version: 1 }]],
  ];
  await writer().create({
    values: { ...values, departmentIds: [] },
    userId: 5,
  });
  assert.equal(ran(LIVE_DEPTS).length, 0);
  assert.equal(ran(/INSERT INTO employer_departments/).length, 0);
});

test("database errors map to codes and never carry the database message", async () => {
  for (const [code, expected] of [
    ["23505", "DUPLICATE_NAME"],
    ["23503", "INVALID"],
    ["23514", "INVALID"],
    ["P0001", "INVALID"],
  ] as const) {
    statements = [];
    rules = [
      [CHECKER, [{ ok: true }]],
      [LIVE_DEPTS, [{ id: "upd-1" }, { id: "upd-2" }]],
      [INSERT, pgError(code)],
    ];
    assert.equal(await writer().create({ values, userId: 5 }), expected, code);
  }
  // The Prisma driver adapter's shape for a raw-query error.
  rules = [
    [CHECKER, [{ ok: true }]],
    [LIVE_DEPTS, [{ id: "upd-1" }, { id: "upd-2" }]],
    [
      INSERT,
      () => {
        throw {
          code: "P2010",
          meta: { driverAdapterError: { cause: { originalCode: "P0001" } } },
        };
      },
    ],
  ];
  assert.equal(await writer().create({ values, userId: 5 }), "INVALID");
  // Anything else (a lost connection) is not hidden as a validation error.
  rules = [[CHECKER, pgError("08006")]];
  await assert.rejects(writer().create({ values, userId: 5 }));
});

const current = (
  over: Partial<{
    version: number;
    retired: boolean;
    checkedBy: number;
    departmentIds: string[];
  }> = {},
) => [
  {
    version: 2,
    retired: false,
    checkedBy: 7,
    departmentIds: ["upd-1"],
    ...over,
  },
];

test("update: NOT_FOUND, RETIRED and STALE_VERSION from the locked row, nothing written", async () => {
  for (const [reply, expected] of [
    [[], "NOT_FOUND"],
    [current({ retired: true }), "RETIRED"],
    [current({ retired: true, version: 9 }), "RETIRED"],
    [current({ version: 3 }), "STALE_VERSION"],
  ] as const) {
    statements = [];
    rules = [[LOCK, [...reply]]];
    assert.equal(
      await writer().update({ id: BigInt(4), version: 2, values, userId: 5 }),
      expected,
    );
    assert.equal(ran(/UPDATE employers|INSERT|DELETE/).length, 0);
  }
});

test("update: bumps the version, names the editor, replaces links; an unchanged checker is not re-checked", async () => {
  rules = [
    [LOCK, current()],
    [LIVE_DEPTS, [{ id: "upd-2" }]],
    [UPDATE, [{ id: "4", version: 3 }]],
  ];
  assert.deepEqual(
    await writer().update({ id: BigInt(4), version: 2, values, userId: 5 }),
    { id: "4", version: 3 },
  );
  assert.equal(ran(CHECKER).length, 0);
  // Only the new link (upd-2) must be live; the kept upd-1 may belong to a retired program.
  assert.deepEqual(ran(LIVE_DEPTS)[0].values.find(Array.isArray), ["upd-2"]);
  const update = ran(UPDATE)[0].text;
  assert.match(update, /version = version \+ 1/);
  assert.match(update, /updated_by = /);
  assert.match(update, /updated_at = now\(\)/);
  assert.match(
    update,
    /WHERE id = [\s\S]*AND version = [\s\S]*AND retired_at IS NULL/,
  );
  assert.equal(ran(/DELETE FROM employer_routes/).length, 1);
  assert.equal(ran(/DELETE FROM employer_departments/).length, 1);
  assert.match(
    ran(/INSERT INTO employer_routes/)[0].text,
    /ON CONFLICT DO NOTHING/,
  );
});

test("update: a changed checker must be active staff", async () => {
  rules = [
    [LOCK, current({ checkedBy: 6 })],
    [CHECKER, []],
  ];
  assert.equal(
    await writer().update({ id: BigInt(4), version: 2, values, userId: 5 }),
    "INACTIVE_CHECKER",
  );
  assert.equal(ran(UPDATE).length, 0);
});

test("update: the version-checked update matching nothing writes no links", async () => {
  rules = [
    [LOCK, current({ departmentIds: ["upd-1", "upd-2"] })],
    [UPDATE, []],
  ];
  assert.equal(
    await writer().update({ id: BigInt(4), version: 2, values, userId: 5 }),
    "STALE_VERSION",
  );
  assert.equal(ran(/DELETE|INSERT/).length, 0);
});

test("retire and restore: same state is ok with no bump; else version-checked with the editor named", async () => {
  rules = [[LOCK, current({ retired: true, version: 5 })]];
  assert.deepEqual(
    await writer().setRetired({
      id: BigInt(4),
      version: 2,
      retired: true,
      userId: 5,
    }),
    { id: "4", version: 5 },
  );
  assert.equal(ran(UPDATE).length, 0);

  statements = [];
  rules = [[LOCK, current({ version: 3 })]];
  assert.equal(
    await writer().setRetired({
      id: BigInt(4),
      version: 2,
      retired: true,
      userId: 5,
    }),
    "STALE_VERSION",
  );

  statements = [];
  rules = [[LOCK, []]];
  assert.equal(
    await writer().setRetired({
      id: BigInt(4),
      version: 2,
      retired: false,
      userId: 5,
    }),
    "NOT_FOUND",
  );

  for (const retired of [true, false]) {
    statements = [];
    rules = [
      [LOCK, current({ retired: !retired })],
      [UPDATE, [{ id: "4", version: 3 }]],
    ];
    assert.deepEqual(
      await writer().setRetired({
        id: BigInt(4),
        version: 2,
        retired,
        userId: 5,
      }),
      { id: "4", version: 3 },
    );
    const text = ran(UPDATE)[0].text;
    assert.match(text, /version = version \+ 1/);
    assert.match(text, /updated_by = [\s\S]*updated_at = now\(\)/);
    assert.match(text, /retired_at = /);
  }
});

test("a database refusal mapped to INVALID logs its code and constraint, never the message", async () => {
  const lines: string[] = [];
  const w = employers.createEmployerWriter(transact, (line) =>
    lines.push(line),
  );
  rules = [
    [CHECKER, [{ ok: true }]],
    [LIVE_DEPTS, [{ id: "upd-1" }, { id: "upd-2" }]],
    [
      INSERT,
      () => {
        throw Object.assign(new Error("employers: 7 must be active staff"), {
          code: "23514",
          constraint: "employers_region_check",
        });
      },
    ],
  ];
  assert.equal(await w.create({ values, userId: 5 }), "INVALID");
  // The adapter shape: the constraint sits on the cause.
  rules[2] = [
    INSERT,
    () => {
      throw {
        code: "P2010",
        message: "Hanil Machinery secret",
        meta: { driverAdapterError: { cause: { originalCode: "P0001" } } },
      };
    },
  ];
  assert.equal(await w.create({ values, userId: 5 }), "INVALID");
  assert.deepEqual(lines, [
    "employers.refused code=23514 constraint=employers_region_check",
    "employers.refused code=P0001 constraint=-",
  ]);
});

// ---- 37.1 Show on website ----

test("reads return showOnWebsite and websiteLine", async () => {
  rules = [
    [/count\(\*\)/, [{ all: 1, e7m: 1, root: 0, caregiver: 0, total: 1 }]],
    [/ORDER BY lower\(e\.company_name\)/, [row]],
  ];
  const list = await employers.listEmployers(
    { page: 1, pageSize: 5, q: "", route: "all", retired: false },
    run,
  );
  assert.equal(list.rows[0].showOnWebsite, true);
  assert.equal(list.rows[0].websiteLine, "Hires our welders");
  assert.match(
    ran(/ORDER BY lower/)[0].text,
    /e\.show_on_website AS "showOnWebsite", e\.website_line AS "websiteLine"/,
  );
});

test("create and update write the tick and the line as bound values", async () => {
  const site = {
    ...values,
    showOnWebsite: true,
    websiteLine: "Hires our welders",
  };
  rules = [
    [CHECKER, [{ ok: true }]],
    [LIVE_DEPTS, [{ id: "upd-1" }, { id: "upd-2" }]],
    [INSERT, [{ id: "31", version: 1 }]],
  ];
  await writer().create({ values: site, userId: 5 });
  const insert = ran(INSERT)[0];
  assert.match(insert.text, /show_on_website, website_line/);
  assert.ok(insert.values.includes(true));
  assert.ok(insert.values.includes("Hires our welders"));

  statements = [];
  rules = [
    [LOCK, current()],
    [LIVE_DEPTS, [{ id: "upd-2" }]],
    [UPDATE, [{ id: "4", version: 3 }]],
  ];
  await writer().update({ id: BigInt(4), version: 2, values: site, userId: 5 });
  const update = ran(UPDATE)[0];
  assert.match(update.text, /show_on_website = [\s\S]*website_line = /);
  assert.ok(update.values.includes("Hires our welders"));
});

test("update: a stale version still refuses a tick change, nothing written", async () => {
  rules = [[LOCK, current({ version: 3 })]];
  assert.equal(
    await writer().update({
      id: BigInt(4),
      version: 2,
      values: { ...values, showOnWebsite: true, websiteLine: "x" },
      userId: 5,
    }),
    "STALE_VERSION",
  );
  assert.equal(ran(UPDATE).length, 0);
});

test("retire unticks in the same UPDATE and keeps the line; restore leaves it unticked", async () => {
  for (const retired of [true, false]) {
    statements = [];
    rules = [
      [LOCK, current({ retired: !retired })],
      [UPDATE, [{ id: "4", version: 3 }]],
    ];
    await writer().setRetired({
      id: BigInt(4),
      version: 2,
      retired,
      userId: 5,
    });
    const text = ran(UPDATE)[0].text;
    assert.match(text, /show_on_website = false/);
    assert.doesNotMatch(text, /website_line/);
  }
});

test("the website CHECKs map to field codes; a retired-and-ticked refusal is RETIRED", async () => {
  for (const [constraint, expected] of [
    ["employers_website_ready", "WEBSITE_LINE_REQUIRED"],
    ["employers_website_line_chars", "WEBSITE_LINE_CHARACTERS"],
    ["employers_website_active", "RETIRED"],
    ["employers_region_check", "INVALID"],
  ] as const) {
    statements = [];
    rules = [
      [CHECKER, [{ ok: true }]],
      [LIVE_DEPTS, [{ id: "upd-1" }, { id: "upd-2" }]],
      [
        INSERT,
        () => {
          throw {
            code: "P2010",
            meta: {
              driverAdapterError: {
                cause: { originalCode: "23514", constraint },
              },
            },
          };
        },
      ],
    ];
    assert.equal(
      await employers
        .createEmployerWriter(transact, () => {})
        .create({ values, userId: 5 }),
      expected,
      constraint,
    );
  }
});

test("the Neon adapter's CHECK shape: the name comes from the fixed message, never the detail", async () => {
  const lines: string[] = [];
  const adapterCheck = (message: string) => () => {
    throw {
      code: "P2010",
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: "23514",
            kind: "postgres",
            message,
            detail: "Failing row contains (Hanil secret line)",
          },
        },
      },
    };
  };
  for (const [message, expected] of [
    [
      'new row for relation "employers" violates check constraint "employers_website_ready"',
      "WEBSITE_LINE_REQUIRED",
    ],
    [
      'new row for relation "employers" violates check constraint "constructor"',
      "INVALID",
    ],
    ["something else employers_website_ready", "INVALID"],
  ] as const) {
    rules = [
      [CHECKER, [{ ok: true }]],
      [LIVE_DEPTS, [{ id: "upd-1" }, { id: "upd-2" }]],
      [INSERT, adapterCheck(message)],
    ];
    assert.equal(
      await employers
        .createEmployerWriter(transact, (l) => lines.push(l))
        .create({ values, userId: 5 }),
      expected,
      message,
    );
  }
  assert.deepEqual(lines, [
    "employers.refused code=23514 constraint=employers_website_ready",
    "employers.refused code=23514 constraint=constructor",
    "employers.refused code=23514 constraint=-",
  ]);
});
