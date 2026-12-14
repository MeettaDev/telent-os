import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  createTestAuth,
  insertUser,
  signIn,
} from "@/lib/server/auth-test-utils";
import type { CatalogReader, SettingsReader } from "@/lib/server/catalog";
import type { HistoryReader } from "@/lib/server/catalog-history";
import {
  catalogProgramPageSchema,
  catalogRoutePageSchema,
  catalogUniversityPageSchema,
  catalogUniversityHistoryPageSchema,
  catalogUniversitySchema,
  currencyRateSchema,
  departmentListSchema,
  routeNamesSchema,
  routeSettingsSchema,
  type ProgramListQuery,
  type RouteListQuery,
  type UniversityListQuery,
} from "./catalog-schemas";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let routes: typeof import("./catalog-routes");
let getStaff: () => Promise<{ userId: number } | null>;
let catalog: typeof import("@/lib/server/catalog");
let history: typeof import("@/lib/server/catalog-history");

// One university with one program on one route, as the reader's SQL returns them.
const reader: CatalogReader = {
  async universityRows() {
    return [
      {
        id: "7",
        name: "Busan University",
        nameKo: null,
        city: "Busan",
        region: "regional",
        regionalVisa: true,
        routes: ["root"],
        programCount: 1,
        needsCheckCount: 1,
        noFieldsCount: 1,
      },
    ];
  },
  async universityCounts() {
    return [{ all: 1, needsCheck: 1, noFields: 1, total: 1 }];
  },
  async universities(id) {
    const row = {
      id: "7",
      name: "Busan University",
      nameKo: null,
      city: "Busan",
      region: "regional",
      ownership: "public",
      regionalVisa: true,
      version: 1,
      updatedAt: null,
      updatedByName: null,
      intakeLabel: "Spring 2027",
      applicationOpens: "2026-11-01",
      applicationCloses: "2027-01-15",
      interviewNote: null,
      resultNote: null,
      tuitionDeadlineNote: null,
      admissionCertificateNote: null,
      orientationNote: null,
      documents: "Passport",
      legalization: null,
      contactOffice: "International Office",
      contactChannel: null,
      contactLast: null,
      guidelineUrl: "https://example.test/guide.pdf",
    };
    return id === undefined || id === BigInt(7) ? [row] : [];
  },
  async programs(universityId) {
    const row = {
      id: "p1",
      universityId: "7",
      name: "Korean",
      routeId: "root",
      visaId: null,
      degree: "bachelor",
      departments: ["Korean"],
      departmentsInUse: [],
      fields: [],
      topikRequirement: null,
      minTopik: "3.0",
      bankProofKrw: null,
      tuitionKrw: null,
      applicationFeeKrw: null,
      deadline: null,
      rounds: null,
      selection: null,
      confirmed: false,
      checkedAt: "2026-09-25",
      source: null,
      note: null,
      retiredAt: null,
      version: 1,
      updatedAt: null,
      updatedByName: null,
      length: "2 yrs",
      seats: 20,
      studentCount: 0,
    };
    return universityId === undefined || universityId === BigInt(7)
      ? [row]
      : [];
  },
  async routes() {
    return [
      {
        id: "root",
        programType: "root",
        program: { id: "root", nameEn: "Root industry", nameMm: null },
        active: true,
        educationLevels: ["highSchool"],
        minTopik: "3.0",
        bankProofRegionalKrw: "16000000",
        bankProofCapitalKrw: null,
        sortOrder: 1,
      },
    ];
  },
  async visas() {
    return [{ id: "D-2-2", code: "D-2-2" }];
  },
  async students(universityId) {
    return universityId === BigInt(7)
      ? [
          {
            userId: 42,
            name: "May Zin",
            routeId: "root",
            savedAt: new Date("2026-11-01T00:00:00.000Z"),
          },
        ]
      : [];
  },
};

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  universityQueries = [];
  routeQueries = [];
  programQueries = [];
  const { createStaffGuards } = await import("@/lib/server/staff");
  catalog = await import("@/lib/server/catalog");
  history = await import("@/lib/server/catalog-history");
  routes = await import("./catalog-routes");
  ({ getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers: requestHeaders }),
  ));
  await insertUser(t.auth, {
    email: "admin@meetta.test",
    role: "admin",
    password: "correct-horse",
  });
  await insertUser(t.auth, {
    email: "boss@meetta.test",
    role: "super_admin",
    password: "correct-horse",
  });
});

// The parsed query each list handler passed to the catalog, for the validation tests.
let universityQueries: UniversityListQuery[] = [];
let routeQueries: RouteListQuery[] = [];
let programQueries: ProgramListQuery[] = [];

const listUniversities = (search = "") =>
  routes.universitiesResponse(new URLSearchParams(search), {
    getStaff,
    listUniversities: (query) => {
      universityQueries.push(query);
      return catalog.listUniversities(query, reader);
    },
  });
const getUniversity = (id: string) =>
  routes.universityResponse(id, {
    getStaff,
    getUniversity: (value) => catalog.getUniversity(value, reader),
  });
const listRoutes = (search = "") =>
  routes.routesResponse(new URLSearchParams(search), {
    getStaff,
    listRoutes: (query) => {
      routeQueries.push(query);
      return catalog.listRoutes(query, reader);
    },
  });
const listPrograms = (search = "") =>
  routes.programsResponse(new URLSearchParams(search), {
    getStaff,
    listPrograms: (query) => {
      programQueries.push(query);
      return catalog.listPrograms(query, reader);
    },
  });
const all = () => [
  listUniversities(),
  getUniversity("7"),
  getUniversity("abc"),
  listRoutes(),
  listPrograms(),
];

async function signInAs(email: string) {
  requestHeaders = await signIn(t.auth, email, "correct-horse");
}

test("signed out: every catalog route answers 401 JSON, never cached", async () => {
  for (const response of await Promise.all(all())) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "unauthorized" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  // 401 comes first: nothing was read or parsed.
  assert.deepEqual(
    [universityQueries, routeQueries, programQueries],
    [[], [], []],
  );
});

// Students cannot sign in to the admin at all; a session whose user is now a student is the case left.
test("a session whose user is a student gets 401 on every catalog route", async () => {
  await signInAs("admin@meetta.test");
  const row = t.store.user.find(
    (candidate) => candidate.email === "admin@meetta.test",
  );
  assert.ok(row);
  row.role = "student";
  for (const response of await Promise.all(all()))
    assert.equal(response.status, 401);
});

test("staff get 200 with the catalog shapes, no-store", async () => {
  for (const email of ["admin@meetta.test", "boss@meetta.test"]) {
    await signInAs(email);
    const [list, detail, routeList] = await Promise.all([
      listUniversities(),
      getUniversity("7"),
      listRoutes(),
    ]);
    for (const response of [list, detail, routeList]) {
      assert.equal(response.status, 200, email);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
    const universityPage = catalogUniversityPageSchema.parse(await list.json());
    assert.deepEqual(
      universityPage.rows.map((row) => [
        row.id,
        row.needsCheckCount,
        row.noFieldsCount,
      ]),
      [["7", 1, 1]],
    );
    assert.deepEqual(
      [
        universityPage.total,
        universityPage.page,
        universityPage.pageSize,
        universityPage.counts,
      ],
      [1, 1, 5, { all: 1, needsCheck: 1, noFields: 1 }],
    );
    const university = catalogUniversitySchema.parse(await detail.json());
    assert.deepEqual(
      [
        university.intakeLabel,
        university.applicationCloses,
        university.guidelineUrl,
      ],
      ["Spring 2027", "2027-01-15", "https://example.test/guide.pdf"],
    );
    assert.equal(university.programs[0]?.checkedAt, "2026-09-25");
    assert.equal(university.programs[0]?.routeBankProofKrw, 16000000);
    assert.deepEqual(
      [
        university.programs[0]?.length,
        university.programs[0]?.seats,
        university.programs[0]?.studentCount,
      ],
      ["2 yrs", 20, 0],
    );
    assert.deepEqual(university.verified, {
      status: "needsCheck",
      checkedAt: "2026-09-25",
    });
    assert.deepEqual(university.students, [
      { userId: 42, name: "May Zin", routeId: "root", source: "saved" },
    ]);
    const routePage = catalogRoutePageSchema.parse(await routeList.json());
    assert.deepEqual(
      routePage.rows.map((row) => [row.id, row.programCount]),
      [["root", 1]],
    );
    assert.deepEqual(
      [routePage.total, routePage.page, routePage.pageSize],
      [1, 1, 5],
    );
  }
});

test("staff get 404 for a bad or unknown university id", async () => {
  await signInAs("admin@meetta.test");
  for (const id of ["abc", "-1", "99999999999999999999", "999999"]) {
    const response = await getUniversity(id);
    assert.equal(response.status, 404, id);
    assert.deepEqual(await response.json(), { error: "not_found" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

test("valid page, page size, search and filter pass through to the catalog", async () => {
  await signInAs("admin@meetta.test");
  await listUniversities("page=3&pageSize=25&q=%20busan%20&filter=needsCheck");
  await listRoutes("page=2&pageSize=5");
  assert.deepEqual(universityQueries, [
    { page: 3, pageSize: 25, q: " busan ", filter: "needsCheck" },
  ]);
  assert.deepEqual(routeQueries, [{ page: 2, pageSize: 5 }]);
});

test("missing or invalid query values fall back to page 1, 5 rows, no search, all", async () => {
  await signInAs("admin@meetta.test");
  for (const search of [
    "",
    "page=0&pageSize=7&filter=bogus",
    "page=-2&pageSize=abc",
    "page=1.5&pageSize=1000",
    "page=abc&pageSize=",
    "page=99999999999999999999",
  ]) {
    await listUniversities(search);
    await listRoutes(search);
  }
  for (const query of universityQueries)
    assert.deepEqual(query, { page: 1, pageSize: 5, q: "", filter: "all" });
  for (const query of routeQueries)
    assert.deepEqual(query, { page: 1, pageSize: 5 });
});

test("every allowed page size is accepted", async () => {
  await signInAs("admin@meetta.test");
  for (const size of [5, 10, 25, 100]) await listRoutes(`pageSize=${size}`);
  assert.deepEqual(
    routeQueries.map((query) => query.pageSize),
    [5, 10, 25, 100],
  );
});

test("a page past the end answers 200 with no rows and the real total", async () => {
  await signInAs("admin@meetta.test");
  const response = await listRoutes("page=5");
  assert.equal(response.status, 200);
  const page = catalogRoutePageSchema.parse(await response.json());
  assert.deepEqual([page.rows, page.total, page.page], [[], 1, 5]);
});

test("a search over 100 characters falls back to no search", async () => {
  await signInAs("admin@meetta.test");
  await listUniversities(`q=${"a".repeat(100)}`);
  await listUniversities(`q=${"a".repeat(101)}`);
  assert.deepEqual(
    universityQueries.map((query) => query.q.length),
    [100, 0],
  );
});

// 17.2: one route's settings and the MMK rate.
const settingsReader: SettingsReader = {
  async routeSettings(routeId) {
    if (routeId !== "care") return [];
    return [
      {
        id: "care",
        nameEn: "Caregiver training college",
        nameMm: null,
        programType: "caregiver",
        program: { id: "caregiver", nameEn: "Caregiver", nameMm: null },
        degrees: ["associate"],
        active: true,
        educationLevels: ["hs_grad"],
        minTopik: "2.0",
        boostGoals: [],
        boostFields: ["care"],
        minGradeHs: null,
        minGradeUni: null,
        sortOrder: 1,
        tags: [
          {
            labelEn: "Popular",
            labelMm: "လူကြိုက်များ",
            tone: "amber",
            position: 0,
          },
        ],
        version: 2,
        updatedAt: new Date("2026-11-30T06:38:12.788Z"),
        updatedByName: "Aye Chan",
      },
    ];
  },
  async currencyRate() {
    return [
      {
        perKrw: "3.0000",
        updatedAt: new Date("2026-11-30T06:38:12.788Z"),
        updatedByName: "Aye Chan",
      },
    ];
  },
  async matchingCatalog() {
    throw new Error("not used");
  },
};
let settingsReads: string[] = [];
const getRouteSettings = (id: string) =>
  routes.routeSettingsResponse(id, {
    getStaff,
    getRouteSettings: (value) => {
      settingsReads.push(value);
      return catalog.getRouteSettings(value, settingsReader);
    },
  });
const getRate = () =>
  routes.currencyRateResponse({
    getStaff,
    getCurrencyRate: () => {
      settingsReads.push("rate");
      return catalog.getCurrencyRate(settingsReader);
    },
  });

test("route settings and rate: 401 for signed-out and student sessions before any read, no-store", async () => {
  settingsReads = [];
  for (const response of await Promise.all([
    getRouteSettings("care"),
    getRate(),
  ])) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "unauthorized" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  await signInAs("admin@meetta.test");
  const row = t.store.user.find(
    (candidate) => candidate.email === "admin@meetta.test",
  );
  assert.ok(row);
  row.role = "student";
  for (const response of await Promise.all([
    getRouteSettings("care"),
    getRate(),
  ]))
    assert.equal(response.status, 401);
  assert.deepEqual(settingsReads, []);
});

test("staff get the route settings and the rate in their response shapes", async () => {
  for (const email of ["admin@meetta.test", "boss@meetta.test"]) {
    await signInAs(email);
    const settings = await getRouteSettings("care");
    assert.equal(settings.status, 200);
    assert.equal(settings.headers.get("cache-control"), "no-store");
    const body = routeSettingsSchema.parse(await settings.json());
    assert.deepEqual(
      [body.version, body.minTopik, body.updatedByName, body.tags[0]?.tone],
      [2, 2, "Aye Chan", "amber"],
    );
    assert.deepEqual(
      [body.nameEn, body.nameMm, body.programType, body.degrees],
      ["Caregiver training college", null, "caregiver", ["associate"]],
    );
    assert.deepEqual(body.program, {
      id: "caregiver",
      nameEn: "Caregiver",
      nameMm: null,
    });
    const rate = await getRate();
    assert.equal(rate.headers.get("cache-control"), "no-store");
    assert.deepEqual(currencyRateSchema.parse(await rate.json()), {
      perKrw: 3,
      updatedAt: "2026-11-30T06:38:12.788Z",
      updatedByName: "Aye Chan",
    });
  }
});

test("staff get 200 with null when no MMK rate is set", async () => {
  await signInAs("admin@meetta.test");
  const response = await routes.currencyRateResponse({
    getStaff,
    getCurrencyRate: () =>
      catalog.getCurrencyRate({
        ...settingsReader,
        currencyRate: async () => [],
      }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(currencyRateSchema.parse(await response.json()), null);
});

test("staff get 404 for an unknown route", async () => {
  await signInAs("admin@meetta.test");
  const response = await getRouteSettings("nope");
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found" });
});

test("departments: 401 before any read for signed-out and student sessions; staff get the names, no-store", async () => {
  const reads: string[] = [];
  const get = () =>
    routes.departmentsResponse({
      getStaff,
      listDepartments: () => {
        reads.push("departments");
        return catalog.listDepartments(async () => [
          { name: "IT" },
          { name: "korean" },
        ]);
      },
    });
  const signedOut = await get();
  assert.equal(signedOut.status, 401);
  assert.equal(signedOut.headers.get("cache-control"), "no-store");
  await signInAs("admin@meetta.test");
  const row = t.store.user.find((u) => u.email === "admin@meetta.test");
  assert.ok(row);
  row.role = "student";
  assert.equal((await get()).status, 401);
  assert.deepEqual(reads, []);
  row.role = "admin";
  const ok = await get();
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.deepEqual(departmentListSchema.parse(await ok.json()), [
    "IT",
    "korean",
  ]);
});

// 17.4: GET /api/universities/[universityId]/history?page=
const historyReads: string[] = [];
const historyReader: HistoryReader = {
  async summary(universityId) {
    historyReads.push(`summary:${universityId}`);
    return [{ found: universityId === BigInt(7), total: 11 }];
  },
  async rows(universityId, limit, offset) {
    historyReads.push(`rows:${universityId}:${limit}:${offset}`);
    return universityId === BigInt(7)
      ? [
          {
            id: "5",
            programId: "p1",
            programName: "Korean",
            before: { name: "Korea", version: 1 },
            after: { name: "Korean", version: 2 },
            changedByName: "Aye Chan",
            changedAt: new Date("2026-11-30T08:00:00.000Z"),
          },
        ]
      : [];
  },
};
const getHistory = (id: string, search = "") =>
  routes.universityHistoryResponse(id, new URLSearchParams(search), {
    getStaff,
    listUniversityHistory: (value, query) =>
      history.listUniversityHistory(value, query, historyReader),
  });

test("history: 401 JSON for signed-out and student sessions before any read, no-store", async () => {
  historyReads.length = 0;
  const signedOut = await getHistory("7");
  assert.equal(signedOut.status, 401);
  assert.deepEqual(await signedOut.json(), { error: "unauthorized" });
  assert.equal(signedOut.headers.get("cache-control"), "no-store");
  await signInAs("admin@meetta.test");
  const row = t.store.user.find((u) => u.email === "admin@meetta.test");
  assert.ok(row);
  row.role = "student";
  const student = await getHistory("7");
  assert.equal(student.status, 401);
  assert.equal(student.headers.get("cache-control"), "no-store");
  assert.deepEqual(historyReads, []);
});

test("history: staff get one page of 10 with the total, no-store", async () => {
  for (const email of ["admin@meetta.test", "boss@meetta.test"]) {
    await signInAs(email);
    historyReads.length = 0;
    const response = await getHistory("7", "page=2");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = catalogUniversityHistoryPageSchema.parse(
      await response.json(),
    );
    assert.deepEqual([body.total, body.page, body.pageSize], [11, 2, 10]);
    assert.deepEqual(body.rows[0], {
      id: "5",
      programId: "p1",
      programName: "Korean",
      before: { name: "Korea", version: 1 },
      after: { name: "Korean", version: 2 },
      changedByName: "Aye Chan",
      changedAt: "2026-11-30T08:00:00.000Z",
    });
    assert.deepEqual(historyReads.sort(), ["rows:7:10:10", "summary:7"]);
  }
});

test("history: a bad or missing page falls back to 1", async () => {
  await signInAs("admin@meetta.test");
  for (const search of ["", "page=0", "page=-3", "page=abc", "page=1.5"]) {
    historyReads.length = 0;
    const body = catalogUniversityHistoryPageSchema.parse(
      await (await getHistory("7", search)).json(),
    );
    assert.equal(body.page, 1, search);
    assert.ok(historyReads.includes("rows:7:10:0"), search);
  }
});

test("history: 404 for a bad or unknown university id", async () => {
  await signInAs("admin@meetta.test");
  for (const id of ["abc", "-1", "99999999999999999999", "999999"]) {
    const response = await getHistory(id);
    assert.equal(response.status, 404, id);
    assert.deepEqual(await response.json(), { error: "not_found" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

// 24.1 Programs page.

test("staff get 200 with the programs page shape, no-store", async () => {
  for (const email of ["admin@meetta.test", "boss@meetta.test"]) {
    await signInAs(email);
    const response = await listPrograms();
    assert.equal(response.status, 200, email);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const page = catalogProgramPageSchema.parse(await response.json());
    assert.deepEqual(
      page.rows.map((row) => [
        row.id,
        row.universityId,
        row.universityName,
        row.universityNameKo,
        row.routeBankProofKrw,
        row.programType,
      ]),
      [
        [
          "p1",
          "7",
          "Busan University",
          null,
          16000000,
          { id: "root", nameEn: "Root industry", nameMm: null },
        ],
      ],
    );
    assert.deepEqual(
      [page.total, page.page, page.pageSize, page.counts],
      [1, 1, 5, { all: 1, needsCheck: 1, noFields: 1, retired: 0 }],
    );
  }
});

test("programs: the query is parsed from the URL; bad values fall back to the defaults", async () => {
  await signInAs("admin@meetta.test");
  await listPrograms(
    "page=2&pageSize=25&q=kim&routeId=root&visa=D-2-2&filter=retired",
  );
  await listPrograms(
    `page=0&pageSize=7&q=${"x".repeat(101)}&routeId=&visa=%20&filter=bogus`,
  );
  await listPrograms("page=abc&pageSize=&filter=");
  assert.deepEqual(programQueries, [
    {
      page: 2,
      pageSize: 25,
      q: "kim",
      routeId: "root",
      visa: "D-2-2",
      filter: "retired",
    },
    { page: 1, pageSize: 5, q: "", routeId: null, visa: null, filter: "all" },
    { page: 1, pageSize: 5, q: "", routeId: null, visa: null, filter: "all" },
  ]);
});

// 25.1: GET /api/universities/route-names.
let nameReads = 0;
const getRouteNames = () =>
  routes.routeNamesResponse({
    getStaff,
    listRouteNames: () => {
      nameReads += 1;
      return catalog.listRouteNames(async () => [
        {
          id: "care",
          nameEn: "Caregiver training college",
          nameMm: "မြန်မာ",
          active: true,
        },
        { id: "new_route", nameEn: "New route", nameMm: null, active: false },
      ]);
    },
  });

test("route names: 401 JSON for signed-out, student and deactivated staff sessions before any read, no-store", async () => {
  nameReads = 0;
  const signedOut = await getRouteNames();
  assert.equal(signedOut.status, 401);
  assert.deepEqual(await signedOut.json(), { error: "unauthorized" });
  assert.equal(signedOut.headers.get("cache-control"), "no-store");
  await signInAs("admin@meetta.test");
  const row = t.store.user.find(
    (candidate) => candidate.email === "admin@meetta.test",
  );
  assert.ok(row);
  row.role = "student";
  assert.equal((await getRouteNames()).status, 401);
  row.role = "admin";
  row.deactivatedAt = new Date();
  assert.equal((await getRouteNames()).status, 401);
  assert.equal(nameReads, 0);
});

test("route names: staff get every route's names, no-store", async () => {
  for (const email of ["admin@meetta.test", "boss@meetta.test"]) {
    await signInAs(email);
    const response = await getRouteNames();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(routeNamesSchema.parse(await response.json()), {
      routes: [
        {
          id: "care",
          nameEn: "Caregiver training college",
          nameMm: "မြန်မာ",
          active: true,
        },
        { id: "new_route", nameEn: "New route", nameMm: null, active: false },
      ],
    });
  }
});

// 26.1: GET /api/universities/program-types and /[programTypeId].
let typeReads: string[] = [];
const typeRow = {
  id: "caregiver",
  code: "caregiver",
  nameEn: "Caregiver",
  nameMm: null,
  active: true,
  sortOrder: 1,
  version: 2,
  routeCount: 1,
  updatedAt: new Date("2026-12-14T03:00:00.000Z"),
  updatedByName: "Aye Chan",
};
// Answers the reads in the order getProgramType sends them; "nope" is unknown.
const typeRun = (id: string) => {
  const answers: unknown[][] =
    id === "caregiver"
      ? [
          [typeRow],
          [
            {
              id: "care",
              code: "care",
              nameEn: "Care",
              nameMm: null,
              active: true,
            },
          ],
          [
            {
              id: "uat_route_26",
              code: "uat_route_26",
              nameEn: null,
              nameMm: null,
              active: false,
              programTypeId: null,
              programName: null,
            },
          ],
        ]
      : [[], [], []];
  let i = 0;
  return async () => answers[i++] ?? [];
};
const listTypes = () =>
  routes.programTypesResponse({
    getStaff,
    listProgramTypes: () => {
      typeReads.push("list");
      return catalog.listProgramTypes(async () => [typeRow]);
    },
  });
const getType = (id: string) =>
  routes.programTypeResponse(id, {
    getStaff,
    getProgramType: (value) => {
      typeReads.push(value);
      return catalog.getProgramType(value, typeRun(value));
    },
  });

test("program types: 401 JSON for signed-out, student and deactivated staff sessions before any read, no-store", async () => {
  typeReads = [];
  for (const response of await Promise.all([
    listTypes(),
    getType("caregiver"),
  ])) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "unauthorized" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  await signInAs("admin@meetta.test");
  const row = t.store.user.find(
    (candidate) => candidate.email === "admin@meetta.test",
  );
  assert.ok(row);
  row.role = "student";
  for (const response of await Promise.all([listTypes(), getType("caregiver")]))
    assert.equal(response.status, 401);
  row.role = "admin";
  row.deactivatedAt = new Date();
  for (const response of await Promise.all([listTypes(), getType("caregiver")]))
    assert.equal(response.status, 401);
  assert.deepEqual(typeReads, []);
});

test("program types: staff get the list and the detail in the doc's shapes with the editor's name only, no-store", async () => {
  const { programTypeListSchema, programTypeDetailSchema } =
    await import("./program-types");
  for (const email of ["admin@meetta.test", "boss@meetta.test"]) {
    await signInAs(email);
    const list = await listTypes();
    assert.equal(list.status, 200);
    assert.equal(list.headers.get("cache-control"), "no-store");
    const listBody = await list.json();
    assert.deepEqual(programTypeListSchema.parse(listBody), listBody);
    assert.deepEqual(listBody.rows[0], {
      ...typeRow,
      updatedAt: "2026-12-14T03:00:00.000Z",
    });
    const detail = await getType("caregiver");
    assert.equal(detail.status, 200);
    assert.equal(detail.headers.get("cache-control"), "no-store");
    const body = await detail.json();
    assert.deepEqual(programTypeDetailSchema.parse(body), body);
    assert.deepEqual(Object.keys(body).sort(), [
      "candidates",
      "program",
      "routes",
    ]);
    assert.doesNotMatch(
      JSON.stringify([listBody, body]),
      /updatedBy"|email|userId/,
    );
  }
});

test("program types: 404 for an unknown or impossible id", async () => {
  await signInAs("admin@meetta.test");
  for (const id of ["nope", "a b", ""]) {
    const response = await getType(id);
    assert.equal(response.status, 404, id);
    assert.deepEqual(await response.json(), { error: "not_found" });
  }
});
