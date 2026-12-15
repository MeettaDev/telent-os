import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { CatalogReader, SettingsReader } from "./catalog";

let catalog: typeof import("./catalog");

before(async () => {
  Object.assign(process.env, testEnv);
  catalog = await import("./catalog");
});

// Rows shaped the way the reader's SQL returns them: bigint, numeric and date columns as text.
const routes = [
  {
    id: "d4",
    programType: "root",
    program: { id: "root", nameEn: "Root industry", nameMm: null },
    active: true,
    educationLevels: ["highSchool"],
    minTopik: null,
    bankProofRegionalKrw: null,
    bankProofCapitalKrw: null,
    sortOrder: 1,
  },
  {
    id: "bachelor",
    programType: "general",
    program: { id: "general", nameEn: "General", nameMm: null },
    active: true,
    educationLevels: ["highSchool", "university"],
    minTopik: "3.0",
    bankProofRegionalKrw: "16000000",
    bankProofCapitalKrw: "20000000",
    sortOrder: 2,
  },
  {
    id: "gks",
    programType: "GKS",
    program: { id: "GKS", nameEn: "GKS scholarship", nameMm: "ဂျီကေအက်စ်" },
    active: false,
    educationLevels: [],
    minTopik: null,
    bankProofRegionalKrw: "0",
    bankProofCapitalKrw: null,
    sortOrder: null,
  },
];
const universities = [
  {
    id: "2",
    name: "busan University",
    nameKo: "부산대학교",
    city: "Busan",
    region: "regional",
    ownership: "public",
    regionalVisa: true,
    version: 3,
    updatedAt: new Date("2026-11-30T06:38:12.788Z"),
    updatedByName: "Aye Chan",
    ...busanPageData(),
  },
  {
    id: "1",
    name: "Ajou University",
    nameKo: null,
    city: null,
    region: null,
    ownership: null,
    regionalVisa: null,
    version: 1,
    updatedAt: null,
    updatedByName: null,
    ...emptyPageData(),
  },
];

// 17.4 page data as the reader's SQL returns it (dates cast to text).
function busanPageData() {
  return {
    intakeLabel: "Spring 2027",
    applicationOpens: "2026-11-01",
    applicationCloses: "2027-01-15",
    interviewNote: "Early February",
    resultNote: "Late February",
    tuitionDeadlineNote: "Mid March",
    admissionCertificateNote: "After tuition",
    orientationNote: "Late August",
    documents: "Passport",
    legalization: "Apostille",
    contactOffice: "International Office",
    contactChannel: "intl@example.test",
    contactLast: "2026-11-20",
    guidelineUrl: "https://example.test/guide.pdf",
  };
}
function emptyPageData() {
  return Object.fromEntries(
    Object.keys(busanPageData()).map((key) => [key, null]),
  ) as Record<keyof ReturnType<typeof busanPageData>, null>;
}
const program = {
  name: "Program",
  visaId: null,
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
  retiredAt: null as Date | null,
  version: 1,
  updatedAt: null as Date | null,
  updatedByName: null as string | null,
  length: null as string | null,
  seats: null as number | null,
  studentCount: 0,
};
const programs = [
  {
    ...program,
    id: "p-busan-gks",
    universityId: "2",
    routeId: "gks",
    degree: "bachelor",
    departments: [],
    departmentsInUse: [],
    fields: [],
    confirmed: false,
    checkedAt: null,
  },
  {
    ...program,
    id: "p-busan-ba",
    universityId: "2",
    name: "Business Administration",
    routeId: "bachelor",
    visaId: "D-2-2",
    degree: "bachelor",
    departments: ["Business", "Korean"],
    departmentsInUse: ["Korean"],
    fields: ["business"],
    topikRequirement: "TOPIK 3 or KLI level 3",
    minTopik: "3.0",
    bankProofKrw: "18000000",
    tuitionKrw: "4500000",
    applicationFeeKrw: "0",
    deadline: "2026-12-01",
    rounds: "Spring, Fall",
    selection: "Interview",
    length: "2 yrs",
    seats: 20,
    studentCount: 4,
    version: 4,
    updatedAt: new Date("2026-11-30T06:38:12.788Z"),
    updatedByName: "Aye Chan",
    confirmed: true,
    checkedAt: "2026-09-25",
    source: "https://example.test/guide",
    note: "Fall only",
  },
  {
    ...program,
    id: "p-busan-ma",
    universityId: "2",
    routeId: "bachelor",
    degree: "master",
    departments: ["Law"],
    departmentsInUse: [],
    fields: ["law"],
    confirmed: null,
    checkedAt: null,
  },
  {
    ...program,
    id: "p-ajou-none",
    universityId: "1",
    routeId: null,
    degree: null,
    departments: [],
    departmentsInUse: [],
    fields: ["it"],
    confirmed: true,
    checkedAt: null,
  },
];

// What the list SQL returns for two universities (counts are int, routes a text array).
const universityRows = [
  {
    id: "1",
    name: "Ajou University",
    nameKo: null,
    city: null,
    region: null,
    regionalVisa: null,
    routes: [],
    programCount: 1,
    needsCheckCount: 0,
    noFieldsCount: 0,
  },
  {
    id: "2",
    name: "busan University",
    nameKo: "부산대학교",
    city: "Busan",
    region: "regional",
    regionalVisa: true,
    routes: ["bachelor", "gks"],
    programCount: 3,
    needsCheckCount: 2,
    noFieldsCount: 1,
  },
];
const universityCounts = [{ all: 80, needsCheck: 30, noFields: 2, total: 2 }];

const visas = [
  { id: "D-2-2", code: "D-2-2" },
  { id: "D-4-1", code: "D-4-1" },
];

// Saved-university rows: one per student and route, savedAt as the reader returns it.
const savedStudents = [
  {
    userId: 11,
    name: "Older Saver",
    routeId: "bachelor",
    savedAt: new Date("2026-10-01T00:00:00.000Z"),
  },
  {
    userId: 12,
    name: "Newest Saver",
    routeId: null,
    savedAt: new Date("2026-11-20T00:00:00.000Z"),
  },
  {
    userId: 11,
    name: "Older Saver",
    routeId: "gks",
    savedAt: new Date("2026-11-01T00:00:00.000Z"),
  },
];

type Sql = { text: string; values: unknown[] };

function fakeReader(calls: string[] = [], sqls: Sql[] = []): CatalogReader {
  return {
    async students(universityId, limit) {
      calls.push(`students:${universityId}:${limit}`);
      return universityId === BigInt(2) ? savedStudents : [];
    },
    async universityRows(query) {
      calls.push("universityRows");
      sqls.push(query);
      return universityRows;
    },
    async universityCounts(query) {
      calls.push("universityCounts");
      sqls.push(query);
      return universityCounts;
    },
    async universities(id) {
      calls.push("universities");
      return id === undefined
        ? universities
        : universities.filter((row) => row.id === String(id));
    },
    async programs(universityId) {
      calls.push("programs");
      return universityId === undefined
        ? programs
        : programs.filter((row) => row.universityId === String(universityId));
    },
    async routes() {
      calls.push("routes");
      return routes;
    },
    async visas() {
      calls.push("visas");
      return visas;
    },
  };
}

const defaults = { page: 1, pageSize: 10, q: "", filter: "all" } as const;

test("listUniversities returns one page with the total and the chip counts", async () => {
  const page = await catalog.listUniversities(defaults, fakeReader());

  assert.deepEqual(page, {
    rows: [
      {
        id: "1",
        name: "Ajou University",
        nameKo: null,
        city: null,
        region: null,
        regionalVisa: false,
        routes: [],
        programCount: 1,
        needsCheckCount: 0,
        noFieldsCount: 0,
      },
      {
        id: "2",
        name: "busan University",
        nameKo: "부산대학교",
        city: "Busan",
        region: "regional",
        regionalVisa: true,
        routes: ["bachelor", "gks"],
        programCount: 3,
        needsCheckCount: 2,
        noFieldsCount: 1,
      },
    ],
    total: 2,
    page: 1,
    pageSize: 10,
    counts: { all: 80, needsCheck: 30, noFields: 2 },
  });
});

test("listUniversities binds limit and offset from page and page size", async () => {
  const sqls: Sql[] = [];
  await catalog.listUniversities(
    { ...defaults, page: 3, pageSize: 25 },
    fakeReader([], sqls),
  );
  const [rows] = sqls;
  assert.ok(rows);
  assert.match(
    rows.text,
    /ORDER BY lower\(name\), id::bigint LIMIT \$\d+ OFFSET \$\d+$/,
  );
  assert.deepEqual(rows.values.slice(-2), [25, 50]);
});

test("a page past the end returns no rows and the real total", async () => {
  const reader = { ...fakeReader(), universityRows: async () => [] };
  const page = await catalog.listUniversities(
    { ...defaults, page: 99 },
    reader,
  );
  assert.deepEqual([page.rows, page.total, page.page], [[], 2, 99]);
});

test("the search is trimmed, NFC-normalised, escaped and bound, never spliced into the SQL", async () => {
  const sqls: Sql[] = [];
  // "부산" typed as decomposed jamo (NFD) must match the stored NFC text.
  const q = "  " + "부산".normalize("NFD") + "_50%\\ ";
  await catalog.listUniversities({ ...defaults, q }, fakeReader([], sqls));
  const pattern = "%" + "부산" + "\\_50\\%\\\\" + "%";
  for (const query of sqls) {
    assert.ok(query.values.includes(pattern), query.text);
    assert.match(
      query.text,
      /name ILIKE \$\d+ OR "nameKo" ILIKE \$\d+ OR city ILIKE \$\d+/,
    );
    assert.doesNotMatch(query.text, /부산/);
  }
});

test("an empty or blank search adds no search condition", async () => {
  const sqls: Sql[] = [];
  await catalog.listUniversities(
    { ...defaults, q: "   " },
    fakeReader([], sqls),
  );
  for (const query of sqls) assert.doesNotMatch(query.text, /ILIKE/);
});

test("the filter goes into the SQL; the chip counts ignore the search and the filter", async () => {
  for (const [filter, condition] of [
    ["needsCheck", '"needsCheckCount" > 0'],
    ["noFields", '"noFieldsCount" > 0'],
  ] as const) {
    const sqls: Sql[] = [];
    await catalog.listUniversities(
      { ...defaults, filter, q: "busan" },
      fakeReader([], sqls),
    );
    const [rows, counts] = sqls;
    assert.ok(rows && counts);
    assert.ok(rows.text.includes(`WHERE (${condition}) AND (`), rows.text);
    // The total follows the search and filter; all, needsCheck and noFields never do.
    assert.ok(
      counts.text.includes(`FILTER (WHERE (${condition}) AND (`),
      counts.text,
    );
    assert.ok(
      counts.text.includes(
        'count(*)::int AS "all", count(*) FILTER (WHERE "needsCheckCount" > 0)::int AS "needsCheck", count(*) FILTER (WHERE "noFieldsCount" > 0)::int AS "noFields"',
      ),
      counts.text,
    );
  }
});

test("getUniversity returns facts and programs ordered by route sort order, then degree", async () => {
  const university = await catalog.getUniversity("2", fakeReader());

  assert.ok(university);
  assert.equal(university.ownership, "public");
  assert.deepEqual(
    university.programs.map((row) => row.id),
    ["p-busan-ba", "p-busan-ma", "p-busan-gks"],
  );
  assert.deepEqual(
    [university.version, university.updatedAt, university.updatedByName],
    [3, "2026-11-30T06:38:12.788Z", "Aye Chan"],
  );
  assert.deepEqual(university.visas, visas);
  const { name, nameKo, guidelineUrl, applicationOpens } = university;
  assert.deepEqual(
    { name, nameKo, guidelineUrl, applicationOpens },
    {
      name: "busan University",
      nameKo: "부산대학교",
      guidelineUrl: "https://example.test/guide.pdf",
      applicationOpens: "2026-11-01",
    },
  );
  assert.deepEqual(university.programs[0], {
    id: "p-busan-ba",
    name: "Business Administration",
    routeId: "bachelor",
    programType: { id: "general", nameEn: "General", nameMm: null },
    visaId: "D-2-2",
    degree: "bachelor",
    departments: ["Business", "Korean"],
    departmentsInUse: ["Korean"],
    fields: ["business"],
    topikRequirement: "TOPIK 3 or KLI level 3",
    minTopik: 3,
    bankProofKrw: 18000000,
    routeBankProofKrw: 16000000,
    tuitionKrw: 4500000,
    applicationFeeKrw: 0,
    deadline: "2026-12-01",
    rounds: "Spring, Fall",
    selection: "Interview",
    confirmed: true,
    checkedAt: "2026-09-25",
    source: "https://example.test/guide",
    note: "Fall only",
    retiredAt: null,
    version: 4,
    updatedAt: "2026-11-30T06:38:12.788Z",
    updatedByName: "Aye Chan",
    length: "2 yrs",
    seats: 20,
    studentCount: 4,
  });
});

// Area 17 UAT: the university page's verified badge and students card.

const verifiedOf = async (rows: unknown[]) =>
  (
    await catalog.getUniversity("2", {
      ...fakeReader(),
      programs: async () => rows,
    })
  )?.verified;
const busan = { ...programs[1], universityId: "2" };

test("verified: every live program confirmed is verified at the latest check", async () => {
  assert.deepEqual(
    await verifiedOf([
      { ...busan, id: "a", confirmed: true, checkedAt: "2026-09-25" },
      { ...busan, id: "b", confirmed: true, checkedAt: "2026-10-02" },
      { ...busan, id: "c", confirmed: true, checkedAt: null },
    ]),
    { status: "verified", checkedAt: "2026-10-02" },
  );
});

test("verified: any unconfirmed live program needs a check, dated by the oldest unconfirmed check", async () => {
  assert.deepEqual(
    await verifiedOf([
      { ...busan, id: "a", confirmed: true, checkedAt: "2026-01-01" },
      { ...busan, id: "b", confirmed: false, checkedAt: "2026-10-02" },
      { ...busan, id: "c", confirmed: null, checkedAt: "2026-08-15" },
      { ...busan, id: "d", confirmed: false, checkedAt: null },
    ]),
    { status: "needsCheck", checkedAt: "2026-08-15" },
  );
  assert.deepEqual(
    await verifiedOf([
      { ...busan, id: "b", confirmed: false, checkedAt: null },
    ]),
    { status: "needsCheck", checkedAt: null },
  );
});

test("verified: retired programs do not count; none live is noPrograms", async () => {
  const retiredAt = new Date("2026-11-30T07:00:00.000Z");
  assert.deepEqual(
    await verifiedOf([
      { ...busan, id: "a", confirmed: true, checkedAt: "2026-09-25" },
      {
        ...busan,
        id: "r",
        confirmed: false,
        checkedAt: "2025-01-01",
        retiredAt,
      },
      {
        ...busan,
        id: "s",
        confirmed: true,
        checkedAt: "2026-12-01",
        retiredAt,
      },
    ]),
    { status: "verified", checkedAt: "2026-09-25" },
  );
  assert.deepEqual(
    await verifiedOf([{ ...busan, id: "r", confirmed: true, retiredAt }]),
    { status: "noPrograms", checkedAt: null },
  );
  assert.deepEqual(await verifiedOf([]), {
    status: "noPrograms",
    checkedAt: null,
  });
});

test("students: saved students newest first, one per student and route, name, id and route only", async () => {
  const calls: string[] = [];
  const university = await catalog.getUniversity("2", fakeReader(calls));
  assert.deepEqual(university?.students, [
    { userId: 12, name: "Newest Saver", routeId: null, source: "saved" },
    { userId: 11, name: "Older Saver", routeId: "gks", source: "saved" },
    { userId: 11, name: "Older Saver", routeId: "bachelor", source: "saved" },
  ]);
  assert.ok(calls.includes("students:2:50"), calls.join());
  const ajou = await catalog.getUniversity("1", fakeReader());
  assert.deepEqual(ajou?.students, []);
});

test("students: at most 50, the newest kept", async () => {
  const many = Array.from({ length: 60 }, (_, index) => ({
    userId: 100 + index,
    name: `Student ${index}`,
    routeId: "bachelor",
    savedAt: new Date(Date.UTC(2026, 0, 1 + index)),
  }));
  const university = await catalog.getUniversity("2", {
    ...fakeReader(),
    students: async () => many,
  });
  assert.equal(university?.students.length, 50);
  assert.equal(university?.students[0]?.userId, 159);
  assert.equal(university?.students[49]?.userId, 110);
});

test("getUniversity keeps missing amounts null and a zero amount zero", async () => {
  const university = await catalog.getUniversity("2", fakeReader());
  const gks = university?.programs.find((row) => row.id === "p-busan-gks");

  assert.equal(gks?.bankProofKrw, null);
  assert.equal(gks?.minTopik, null);
  assert.equal(gks?.routeBankProofKrw, 0);
  assert.equal(gks?.confirmed, false);
  // A program with no route has no route amount.
  const ajou = await catalog.getUniversity("1", fakeReader());
  assert.equal(ajou?.programs[0]?.routeBankProofKrw, null);
});

test("getUniversity treats an unset confirmed flag as needs check", async () => {
  const university = await catalog.getUniversity("2", fakeReader());
  assert.equal(
    university?.programs.find((row) => row.id === "p-busan-ma")?.confirmed,
    false,
  );
});

test("getUniversity returns null for bad ids without querying, and for unknown ids", async () => {
  for (const id of [
    "abc",
    "-1",
    "0",
    "1.5",
    " 1",
    "01",
    "",
    "99999999999999999999",
  ]) {
    const calls: string[] = [];
    assert.equal(await catalog.getUniversity(id, fakeReader(calls)), null, id);
    assert.deepEqual(calls, [], id);
  }
  assert.equal(await catalog.getUniversity("999999", fakeReader()), null);
});

test("listRoutes orders by sort order with nulls last and counts programs and universities", async () => {
  const page = await catalog.listRoutes(
    { page: 1, pageSize: 10 },
    fakeReader(),
  );

  assert.deepEqual([page.total, page.page, page.pageSize], [3, 1, 10]);
  assert.deepEqual(page.rows, [
    {
      id: "d4",
      active: true,
      program: { id: "root", nameEn: "Root industry", nameMm: null },
      educationLevels: ["highSchool"],
      minTopik: null,
      bankProofRegionalKrw: null,
      bankProofCapitalKrw: null,
      programCount: 0,
      universityCount: 0,
      needsCheckCount: 0,
    },
    {
      id: "bachelor",
      active: true,
      program: { id: "general", nameEn: "General", nameMm: null },
      educationLevels: ["highSchool", "university"],
      minTopik: 3,
      bankProofRegionalKrw: 16000000,
      bankProofCapitalKrw: 20000000,
      programCount: 2,
      universityCount: 1,
      needsCheckCount: 1,
    },
    {
      id: "gks",
      active: false,
      program: { id: "GKS", nameEn: "GKS scholarship", nameMm: "ဂျီကေအက်စ်" },
      educationLevels: [],
      minTopik: null,
      bankProofRegionalKrw: 0,
      bankProofCapitalKrw: null,
      programCount: 1,
      universityCount: 1,
      needsCheckCount: 1,
    },
  ]);
});

test("listRoutes pages the sorted routes; a page past the end is empty with the real total", async () => {
  const second = await catalog.listRoutes(
    { page: 2, pageSize: 5 },
    fakeReader(),
  );
  assert.deepEqual([second.rows, second.total], [[], 3]);
  const first = await catalog.listRoutes(
    { page: 1, pageSize: 5 },
    fakeReader(),
  );
  assert.deepEqual(
    first.rows.map((row) => row.id),
    ["d4", "bachelor", "gks"],
  );
});

test("results are plain JSON", async () => {
  const reader = fakeReader();
  const all = [
    await catalog.listUniversities(defaults, reader),
    await catalog.getUniversity("2", reader),
    await catalog.listRoutes({ page: 1, pageSize: 10 }, reader),
  ];
  assert.deepEqual(JSON.parse(JSON.stringify(all)), all);
});

test("a row the reader returns in an unexpected shape fails loudly", async () => {
  const reader = {
    ...fakeReader(),
    routes: async () => [{ ...routes[0], minTopik: 3 }],
  };
  await assert.rejects(catalog.listRoutes({ page: 1, pageSize: 10 }, reader));
});

test("results match the client response schemas", async () => {
  const schemas = await import("@/features/universities/catalog-schemas");
  const reader = fakeReader();
  const list = await catalog.listUniversities(defaults, reader);
  const university = await catalog.getUniversity("2", reader);
  const routeList = await catalog.listRoutes({ page: 1, pageSize: 10 }, reader);
  assert.deepEqual(schemas.catalogUniversityPageSchema.parse(list), list);
  assert.deepEqual(
    schemas.catalogUniversitySchema.parse(university),
    university,
  );
  assert.deepEqual(schemas.catalogRoutePageSchema.parse(routeList), routeList);
});

test("degrees sort by level (26.4): language, associate, bachelor, master, phd, then unknown codes, then none", async () => {
  const reader = {
    ...fakeReader(),
    programs: async () =>
      [
        "phd",
        null,
        "zzz",
        "master",
        "bachelor",
        "associate",
        "aaa",
        "language",
      ].map((degree) => ({ ...programs[1], id: `d-${degree}`, degree })),
  };
  const university = await catalog.getUniversity("2", reader);
  assert.deepEqual(
    university?.programs.map((row) => row.id),
    [
      "d-language",
      "d-associate",
      "d-bachelor",
      "d-master",
      "d-phd",
      "d-aaa",
      "d-zzz",
      "d-null",
    ],
  );
});

// 17.2: route settings, MMK rate and the matching catalog, rows as the settings reader's SQL returns them.
const settingsRow = {
  id: "care",
  nameEn: "Caregiver training college",
  nameMm: null,
  programType: "caregiver",
  program: { id: "caregiver", nameEn: "Caregiver", nameMm: null },
  degrees: ["associate"],
  active: true,
  educationLevels: ["hs_lower", "hs_grad"],
  minTopik: "2.5",
  boostGoals: ["job"],
  boostFields: ["care"],
  minGradeHs: "hs_400_449",
  minGradeUni: null,
  sortOrder: 1,
  // Already ordered by position in SQL.
  tags: [
    {
      labelEn: "Work while studying",
      labelMm: "အလုပ်",
      tone: "green",
      position: 0,
    },
    { labelEn: "Popular", labelMm: "လူကြိုက်များ", tone: "amber", position: 1 },
  ],
  version: 3,
  updatedAt: new Date("2026-11-30T06:38:12.788Z"),
  updatedByName: "Aye Chan",
};

function settingsReader(
  overrides: Partial<SettingsReader> = {},
): SettingsReader {
  return {
    async routeSettings(routeId) {
      return routeId === "care" ? [settingsRow] : [];
    },
    async currencyRate() {
      return [
        {
          perKrw: "3.0000",
          updatedAt: new Date("2026-11-30T06:38:12.788Z"),
          updatedByName: null,
        },
      ];
    },
    async matchingCatalog() {
      return {
        routes: [
          {
            id: "d4",
            labelKey: "route.d4",
            active: true,
            educationLevels: ["hs_lower"],
            minGradeHs: null,
            minGradeUni: null,
            minTopik: "0.0",
            boostGoals: ["fast"],
            boostFields: [],
            sortOrder: 6,
            bankProofRegionalKrw: null,
            tags: [],
          },
        ],
        offerings: [
          {
            routeId: "d4",
            universityId: "7",
            fields: [],
            departments: ["Korean"],
          },
        ],
        universities: [
          {
            id: "7",
            name: "Busan University",
            nameKo: null,
            city: "Busan",
            ownership: null,
            region: "regional",
          },
        ],
        rates: [{ rate: "3.0000" }],
      };
    },
    ...overrides,
  };
}

test("getRouteSettings returns the route's settings, ordered tags, version and the updater", async () => {
  assert.deepEqual(await catalog.getRouteSettings("care", settingsReader()), {
    id: "care",
    nameEn: "Caregiver training college",
    nameMm: null,
    programType: "caregiver",
    program: { id: "caregiver", nameEn: "Caregiver", nameMm: null },
    degrees: ["associate"],
    active: true,
    educationLevels: ["hs_lower", "hs_grad"],
    minTopik: 2.5,
    boostGoals: ["job"],
    boostFields: ["care"],
    minGradeHs: "hs_400_449",
    minGradeUni: null,
    sortOrder: 1,
    tags: settingsRow.tags,
    version: 3,
    updatedAt: "2026-11-30T06:38:12.788Z",
    updatedByName: "Aye Chan",
  });
});

test("getRouteSettings returns null for an unknown route; never-edited routes have no updater", async () => {
  assert.equal(await catalog.getRouteSettings("nope", settingsReader()), null);
  const fresh = await catalog.getRouteSettings(
    "care",
    settingsReader({
      async routeSettings() {
        return [
          {
            ...settingsRow,
            minTopik: null,
            educationLevels: null,
            boostGoals: null,
            boostFields: null,
            updatedAt: null,
            updatedByName: null,
          },
        ];
      },
    }),
  );
  assert.deepEqual(
    [
      fresh?.minTopik,
      fresh?.educationLevels,
      fresh?.boostGoals,
      fresh?.boostFields,
      fresh?.updatedAt,
      fresh?.updatedByName,
    ],
    [null, [], [], [], null, null],
  );
});

test("getCurrencyRate returns the MMK rate with its date and author, or null when none is set", async () => {
  assert.deepEqual(await catalog.getCurrencyRate(settingsReader()), {
    perKrw: 3,
    updatedAt: "2026-11-30T06:38:12.788Z",
    updatedByName: null,
  });
  assert.equal(
    await catalog.getCurrencyRate(
      settingsReader({ currencyRate: async () => [] }),
    ),
    null,
  );
});

test("loadMatchingCatalog returns the mobile Catalog shape", async () => {
  assert.deepEqual(await catalog.loadMatchingCatalog(settingsReader()), {
    routes: [
      {
        id: "d4",
        labelKey: "route.d4",
        active: true,
        educationLevels: ["hs_lower"],
        minGradeHs: null,
        minGradeUni: null,
        minTopik: 0,
        boostGoals: ["fast"],
        boostFields: [],
        sortOrder: 6,
        bankProofRegionalKrw: null,
        tags: [],
      },
    ],
    offerings: [
      { routeId: "d4", universityId: "7", fields: [], departments: ["Korean"] },
    ],
    universities: [
      {
        id: "7",
        name: "Busan University",
        nameKo: null,
        city: "Busan",
        ownership: null,
        region: "regional",
      },
    ],
    mmkPerKrw: 3,
  });
});

// 17.3: retired programs, edit reads, new program ids.

const retired = {
  ...programs[1],
  id: "p-busan-retired",
  confirmed: false,
  retiredAt: new Date("2026-11-30T07:00:00.000Z"),
};

test("a retired program stays on the university page with retiredAt", async () => {
  const reader = {
    ...fakeReader(),
    programs: async () => [...programs, retired],
  };
  const university = await catalog.getUniversity("2", reader);
  const row = university?.programs.find((p) => p.id === "p-busan-retired");
  assert.equal(row?.retiredAt, "2026-11-30T07:00:00.000Z");
  assert.equal(
    university?.programs.find((p) => p.id === "p-busan-ba")?.retiredAt,
    null,
  );
});

test("listRoutes leaves retired programs out of every count", async () => {
  const reader = {
    ...fakeReader(),
    programs: async () => [...programs, retired],
  };
  const page = await catalog.listRoutes({ page: 1, pageSize: 10 }, reader);
  const bachelor = page.rows.find((row) => row.id === "bachelor");
  assert.deepEqual(
    [
      bachelor?.programCount,
      bachelor?.universityCount,
      bachelor?.needsCheckCount,
    ],
    [2, 1, 1],
  );
});

test("the university list SQL counts, filters and lists routes from live programs only", async () => {
  const sqls: Sql[] = [];
  await catalog.listUniversities(defaults, fakeReader([], sqls));
  for (const query of sqls) {
    const programReads =
      query.text.match(/FROM university_programs \w+/g) ?? [];
    assert.equal(programReads.length, 4, query.text);
    assert.equal(
      query.text.match(/\w+\.retired_at IS NULL/g)?.length,
      4,
      query.text,
    );
  }
});

test("program ids: a slug of university, route and degree (26.4), with a suffix when taken", () => {
  assert.equal(
    catalog.programIdBase("Yonsei University", "d4", "language"),
    "yonsei-university-d4-language",
  );
  assert.equal(
    catalog.programIdBase("Ewha Womans Univ.", "gks_u", "bachelor"),
    "ewha-womans-univ-gks-u-bachelor",
  );
  assert.equal(catalog.programIdBase("Café Univ.", "d4", null), "cafe-univ-d4");
  // Korean-only names drop out; nothing left falls back to "program".
  assert.equal(catalog.programIdBase("연세대학교", "d4", null), "d4");
  assert.equal(catalog.programIdBase("연세", "", null), "program");
  const long = catalog.programIdBase("a".repeat(90), "d4", "bachelor");
  assert.ok(long.length <= 80 && !long.endsWith("-"), long);

  assert.equal(catalog.freeProgramId("x-d4", []), "x-d4");
  assert.equal(catalog.freeProgramId("x-d4", ["x-d4"]), "x-d4-2");
  assert.equal(
    catalog.freeProgramId("x-d4", ["x-d4", "x-d4-2", "x-d4-3"]),
    "x-d4-4",
  );
});

test("listDepartments returns the names in the order SQL gives (A to Z ignoring case)", async () => {
  const names = ["IT", "korean", "Nursing"];
  assert.deepEqual(
    await catalog.listDepartments(async () => names.map((name) => ({ name }))),
    names,
  );
  await assert.rejects(catalog.listDepartments(async () => [{ name: null }]));
});

// ---- 17.4: university page data and history ----

test("getUniversity returns the 14 page fields under their detail names", async () => {
  const busan = await catalog.getUniversity("2", fakeReader());
  const ajou = await catalog.getUniversity("1", fakeReader());
  assert.ok(busan && ajou);
  for (const [key, value] of Object.entries(busanPageData()))
    assert.equal(busan[key as keyof typeof busan], value, key);
  for (const key of Object.keys(busanPageData()))
    assert.equal(ajou[key as keyof typeof ajou], null, key);
});

test("getUniversity fails loudly on a page date that is not YYYY-MM-DD", async () => {
  await assert.rejects(
    catalog.getUniversity("2", {
      ...fakeReader(),
      universities: async () => [
        { ...universities[0], applicationOpens: "Nov 1" },
      ],
    }),
  );
});

test("every save, retire and restore statement writes its history row in the same SQL, from explicit columns", async () => {
  const statements: string[] = [];
  const replies: unknown[][] = [
    [{ id: "7", version: 2, duplicate: false, current: 1 }],
    [{ id: "7", version: 1, duplicate: false, current: null }],
    lockRow,
    [
      {
        id: "p1",
        version: 2,
        valid: true,
        current: 1,
        duplicate: false,
        inUse: [],
      },
    ],
    [{ version: 3, found: true }],
  ];
  const writer = catalog.createEditWriter(async (query) => {
    statements.push(query.text);
    return replies[statements.length - 1] ?? [];
  });
  const fields = {
    ...busanPageData(),
    name: "Busan University",
    nameKo: null,
    city: null,
    region: null,
    ownership: null,
    regionalVisa: false,
  };
  await writer.saveUniversity({
    id: BigInt(7),
    expectedVersion: 1,
    fields,
    userId: 5,
  });
  await writer.saveUniversity({
    id: null,
    expectedVersion: null,
    fields,
    userId: 5,
  });
  await writer.saveProgram({
    id: "p1",
    universityId: BigInt(7),
    expectedVersion: 1,
    program: {
      routeId: "d4",
      visaId: null,
      degree: null,
      departments: [],
      fields: [],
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
    },
    userId: 5,
  });
  await writer.setProgramRetired({
    id: "p1",
    expectedVersion: 2,
    retired: true,
    userId: 5,
  });
  // 26.4: the program save first takes the offering lock and reads names (no write).
  assert.equal(statements.length, 5);
  assert.match(statements[2], /pg_advisory_xact_lock/);
  assert.doesNotMatch(statements[2], /INSERT|UPDATE|DELETE/);
  statements.splice(2, 1);
  // 26.5: a renamed department keeps its id, so a new department's id never derives from its name.
  assert.match(
    statements[2],
    /INSERT INTO departments \(id, name\)\s+SELECT 'dep-' \|\| left\(md5\(gen_random_uuid\(\)::text\), 16\), name/,
  );
  // 26.5: link ids are random too, and only the real (offering, department) pair is a conflict, so
  // a renamed department's old-name link id can never swallow a new link to another department.
  assert.match(
    statements[2],
    /INSERT INTO university_program_departments \(id, university_program_id, department_id\)\s+SELECT 'upd-' \|\| left\(md5\(gen_random_uuid\(\)::text\), 16\), s\.id, d\.id/,
  );
  assert.match(
    statements[2],
    /ON CONFLICT \(university_program_id, department_id\) DO NOTHING/,
  );
  assert.doesNotMatch(statements[2], /sha256/);
  for (const text of statements) {
    assert.equal(
      text.match(/INSERT INTO university_histories/g)?.length,
      1,
      text,
    );
    assert.doesNotMatch(text, /to_jsonb|row_to_json|\.\*/);
  }
  // A university row snapshots the guideline under its detail name; a new one has no before.
  assert.match(statements[0], /'guidelineUrl', s\.guideline_url/);
  assert.match(statements[1], /SELECT s\.id, NULL::jsonb,/);
  // Program rows take university_id from the program row the statement saved, not from input.
  for (const text of [statements[2], statements[3]])
    assert.match(text, /SELECT s\.university_id, s\.id,/);
});

// 26.3: removing a department whose link a plan or an employer uses refuses the whole save.

/** 26.4: the first statement of every program save: the offering lock plus the names. */
const lockRow = [{ name: "Yonsei University", routeName: "Root industry" }];
/** A writer whose save statement answers `save` (after the lock row). */
const replying = (save: unknown[]) =>
  catalog.createEditWriter(async (query) =>
    /pg_advisory_xact_lock/.test(query.text) ? lockRow : save,
  );

const editedProgram = (departments: string[]) => ({
  id: "p1",
  universityId: BigInt(7),
  expectedVersion: 1,
  program: {
    routeId: "d4",
    visaId: null,
    degree: null,
    departments,
    fields: [],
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
  },
  userId: 5,
});

test("a program save that would unlink an in-use department is DEPARTMENT_IN_USE with the names, in one statement", async () => {
  const statements: string[] = [];
  const writer = catalog.createEditWriter(async (query) => {
    statements.push(query.text);
    return statements.length === 1
      ? lockRow
      : [
          {
            id: null,
            version: null,
            valid: true,
            current: 1,
            duplicate: false,
            inUse: ["Global Care", "Law"],
          },
        ];
  });
  assert.deepEqual(await writer.saveProgram(editedProgram(["Korean"])), {
    departmentsInUse: ["Global Care", "Law"],
  });
  assert.equal(statements.length, 2);
  const text = statements[1];
  // The check runs in the same statement and gates the row update, so nothing is written.
  assert.match(text, /in_use AS \(/);
  assert.match(
    text,
    /UPDATE university_programs[\s\S]*AND NOT EXISTS \(SELECT 1 FROM in_use\)/,
  );
  // The silent keep is gone: the unlink deletes every link no longer listed.
  const unlink = text.match(/unlinked AS \(([\s\S]*?)RETURNING/)?.[1] ?? "";
  assert.doesNotMatch(unlink, /university_assignments|employer_departments/);
});

test("a stale save that would also unlink an in-use department is STALE_VERSION (the dialog refetches)", async () => {
  const writer = replying([
    {
      id: null,
      version: null,
      valid: true,
      current: 3,
      duplicate: false,
      inUse: ["Law"],
    },
  ]);
  assert.equal(await writer.saveProgram(editedProgram([])), "STALE_VERSION");
});

test("a program save with nothing in use returns the saved row", async () => {
  const writer = replying([
    {
      id: "p1",
      version: 2,
      valid: true,
      current: 1,
      duplicate: false,
      inUse: [],
    },
  ]);
  assert.deepEqual(await writer.saveProgram(editedProgram([])), {
    id: "p1",
    version: 2,
  });
});

test("a plan or employer link added after the statement's snapshot: the FK refusal is DEPARTMENT_IN_USE too", async () => {
  const statements: string[] = [];
  const inTransaction: boolean[] = [];
  let open = false;
  const writer = catalog.createEditWriter(
    async (query) => {
      statements.push(query.text);
      inTransaction.push(open);
      if (statements.length === 1) return lockRow;
      if (statements.length === 2)
        throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
      return [{ inUse: ["Global Care"] }];
    },
    async (fn) => {
      open = true;
      try {
        return await fn(async (query) => {
          statements.push(query.text);
          inTransaction.push(open);
          if (statements.length === 1) return lockRow;
          throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
        });
      } finally {
        open = false;
      }
    },
  );
  assert.deepEqual(await writer.saveProgram(editedProgram(["Korean"])), {
    departmentsInUse: ["Global Care"],
  });
  // The third statement only reads which removed links are in use, after the rollback.
  assert.deepEqual(inTransaction, [true, true, false]);
  assert.match(statements[2] ?? "", /in_use AS \(/);
  assert.doesNotMatch(statements[2] ?? "", /INSERT|UPDATE|DELETE/);
});

test("an FK refusal with no in-use link removed is thrown, not hidden", async () => {
  let calls = 0;
  const writer = catalog.createEditWriter(async () => {
    calls++;
    if (calls === 1) return lockRow;
    if (calls === 2)
      throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
    return [{ inUse: [] }];
  });
  await assert.rejects(writer.saveProgram(editedProgram(["Korean"])), /db/);
});

// 24.1 Programs page: every program across universities.

const programQuery = {
  page: 1,
  pageSize: 10,
  q: "",
  routeId: null,
  visa: null,
  filter: "all",
} as const;
const withRetired = (): CatalogReader => ({
  ...fakeReader(),
  programs: async () => [...programs, retired],
});
const ids = (page: { rows: { id: string }[] }) => page.rows.map((r) => r.id);

// 26.4: an offering row carries its route's program type (program_types), or null.
const general = { id: "general", nameEn: "General", nameMm: null };
const gks = { id: "GKS", nameEn: "GKS scholarship", nameMm: "ဂျီကေအက်စ်" };
const root = { id: "root", nameEn: "Root industry", nameMm: null };

test("listPrograms: live programs by route order (no route last), then university and degree, with program type and university names", async () => {
  const page = await catalog.listPrograms(programQuery, withRetired());
  assert.deepEqual(ids(page), [
    "p-busan-ba",
    "p-busan-ma",
    "p-busan-gks",
    "p-ajou-none",
  ]);
  assert.deepEqual(
    page.rows.map((row) => [
      row.programType,
      row.universityId,
      row.universityName,
      row.universityNameKo,
    ]),
    [
      [general, "2", "busan University", "부산대학교"],
      [general, "2", "busan University", "부산대학교"],
      [gks, "2", "busan University", "부산대학교"],
      [null, "1", "Ajou University", null],
    ],
  );
  assert.deepEqual(
    [page.total, page.page, page.pageSize, page.counts],
    [4, 1, 10, { all: 4, needsCheck: 2, noFields: 1, retired: 1 }],
  );
  const ba = page.rows[0];
  assert.deepEqual(
    [
      ba?.minTopik,
      ba?.bankProofKrw,
      ba?.routeBankProofKrw,
      ba?.applicationFeeKrw,
      ba?.confirmed,
      ba?.updatedAt,
      ba?.studentCount,
    ],
    [3, 18000000, 16000000, 0, true, "2026-11-30T06:38:12.788Z", 4],
  );
  // 26.3: the dialog locks the departments a plan or an employer uses.
  assert.deepEqual(
    page.rows.map((row) => row.departmentsInUse),
    [["Korean"], [], [], []],
  );
  // An unset confirmed flag is false (needs check).
  assert.equal(page.rows[1]?.confirmed, false);
});

test("listPrograms: same route sorts by university English name (any case), then degree (none last), then id; unknown route has no type", async () => {
  const row = (
    id: string,
    universityId: string,
    degree: string | null,
    routeId: string | null,
  ) => ({
    ...programs[3],
    id,
    universityId,
    // 26.4: the hidden program name no longer orders rows.
    name: id === "p-s" ? "zzz" : "aaa",
    degree,
    routeId,
  });
  const reader: CatalogReader = {
    ...fakeReader(),
    programs: async () => [
      row("p-z", "2", "bachelor", "bachelor"),
      row("p-y", "2", null, "bachelor"),
      row("p-x", "2", "associate", "bachelor"),
      row("p-w", "1", "master", "bachelor"),
      row("p-s", "1", "master", "bachelor"),
      row("p-v", "2", null, "d4"),
      row("p-u", "1", null, "gone"),
      row("p-t", "1", null, null),
    ],
  };
  const page = await catalog.listPrograms(programQuery, reader);
  // "Ajou University" (1) before "busan University" (2): any case.
  assert.deepEqual(ids(page), [
    "p-v",
    "p-s",
    "p-w",
    "p-x",
    "p-z",
    "p-y",
    "p-t",
    "p-u",
  ]);
  assert.deepEqual(
    page.rows.map((r) => r.programType),
    [root, general, general, general, general, general, null, null],
  );
});

test("getUniversity: each offering row carries its route's program type, null without one", async () => {
  const university = await catalog.getUniversity("2", fakeReader());
  assert.deepEqual(
    university?.programs.map((p) => [p.id, p.programType]),
    [
      ["p-busan-ba", general],
      ["p-busan-ma", general],
      ["p-busan-gks", gks],
    ],
  );
  const noProgram = await catalog.getUniversity("2", {
    ...fakeReader(),
    routes: async () =>
      routes.map((route) => ({ ...route, programType: null, program: null })),
  });
  assert.ok(noProgram?.programs.every((p) => p.programType === null));
});

test("listPrograms: each chip filters the rows; counts stay the same", async () => {
  const cases = {
    needsCheck: ["p-busan-ma", "p-busan-gks"],
    noFields: ["p-busan-gks"],
    retired: ["p-busan-retired"],
  } as const;
  for (const [filter, expected] of Object.entries(cases)) {
    const page = await catalog.listPrograms(
      { ...programQuery, filter: filter as keyof typeof cases },
      withRetired(),
    );
    assert.deepEqual(ids(page), expected, filter);
    assert.equal(page.total, expected.length, filter);
    assert.deepEqual(
      page.counts,
      { all: 4, needsCheck: 2, noFields: 1, retired: 1 },
      filter,
    );
  }
});

test("listPrograms: route and visa narrow the rows and the chip counts", async () => {
  const route = await catalog.listPrograms(
    { ...programQuery, routeId: "bachelor" },
    withRetired(),
  );
  assert.deepEqual(ids(route), ["p-busan-ba", "p-busan-ma"]);
  assert.deepEqual(route.counts, {
    all: 2,
    needsCheck: 1,
    noFields: 0,
    retired: 1,
  });
  const visa = await catalog.listPrograms(
    { ...programQuery, visa: "D-2-2" },
    withRetired(),
  );
  assert.deepEqual(ids(visa), ["p-busan-ba"]);
  assert.deepEqual(visa.counts, {
    all: 1,
    needsCheck: 0,
    noFields: 0,
    retired: 1,
  });
  const both = await catalog.listPrograms(
    { ...programQuery, routeId: "gks", visa: "D-2-2" },
    withRetired(),
  );
  assert.deepEqual([ids(both), both.total], [[], 0]);
  const unknown = await catalog.listPrograms(
    { ...programQuery, routeId: "nope" },
    withRetired(),
  );
  assert.deepEqual(unknown.counts, {
    all: 0,
    needsCheck: 0,
    noFields: 0,
    retired: 0,
  });
});

test("listPrograms: search matches university English or Korean name or a department, any case, not the program name (26.4); counts ignore it", async () => {
  const search = async (q: string, filter: "all" | "retired" = "all") =>
    catalog.listPrograms({ ...programQuery, q, filter }, withRetired());
  assert.deepEqual(ids(await search("  AJOU ")), ["p-ajou-none"]);
  assert.deepEqual(ids(await search("부산")), [
    "p-busan-ba",
    "p-busan-ma",
    "p-busan-gks",
  ]);
  assert.deepEqual(ids(await search("korean")), ["p-busan-ba"]);
  assert.deepEqual(ids(await search("law")), ["p-busan-ma"]);
  assert.deepEqual(ids(await search("korean", "retired")), ["p-busan-retired"]);
  // Decomposed Hangul matches the stored composed form.
  assert.deepEqual(ids(await search("부산".normalize("NFD"))).length, 3);
  // Not the offering's hidden name (26.4): staff no longer see it.
  assert.deepEqual(ids(await search("business ADMIN")), []);
  assert.deepEqual(ids(await search("program")), []);
  assert.deepEqual(ids(await search("BUSINESS")), ["p-busan-ba"]);
  // Not the city or note.
  assert.deepEqual(ids(await search("Fall only")), []);
  const none = await search("%");
  assert.deepEqual([ids(none), none.total], [[], 0]);
  assert.deepEqual(none.counts, {
    all: 4,
    needsCheck: 2,
    noFields: 1,
    retired: 1,
  });
});

test("listPrograms: pages the sorted rows; a page past the end is empty with the real total", async () => {
  const second = await catalog.listPrograms(
    { ...programQuery, page: 2, pageSize: 5 },
    withRetired(),
  );
  assert.deepEqual([ids(second), second.total], [[], 4]);
  const reader: CatalogReader = {
    ...fakeReader(),
    programs: async () =>
      Array.from({ length: 7 }, (_, i) => ({
        ...programs[3],
        id: `p-ajou-${i}`,
        degree: null,
      })),
  };
  const page2 = await catalog.listPrograms(
    { ...programQuery, page: 2, pageSize: 5 },
    reader,
  );
  assert.deepEqual(ids(page2), ["p-ajou-5", "p-ajou-6"]);
  assert.deepEqual([page2.total, page2.page, page2.pageSize], [7, 2, 5]);
});

test("listPrograms: results are plain JSON matching the client schema", async () => {
  const { catalogProgramPageSchema } =
    await import("@/features/universities/catalog-schemas");
  const page = await catalog.listPrograms(programQuery, withRetired());
  assert.deepEqual(JSON.parse(JSON.stringify(page)), page);
  assert.deepEqual(catalogProgramPageSchema.parse(page), page);
  const retiredPage = await catalog.listPrograms(
    { ...programQuery, filter: "retired" },
    withRetired(),
  );
  assert.equal(retiredPage.rows[0]?.retiredAt, "2026-11-30T07:00:00.000Z");
});

test("listPrograms reads no visas and returns none (ux reads them from the catalog options)", async () => {
  const calls: string[] = [];
  const page = await catalog.listPrograms(programQuery, fakeReader(calls));
  assert.equal(calls.includes("visas"), false);
  assert.equal("visas" in page, false);
});

// 25.1: route names, the identity fields on the 17.2 save, and Add route.

test("listRouteNames returns every route's id and stored names from explicit columns, inactive ones too", async () => {
  const statements: string[] = [];
  const names = await catalog.listRouteNames(async (query) => {
    statements.push(query.text);
    return [
      {
        id: "care",
        nameEn: "Caregiver training college",
        nameMm: "မြန်မာ",
        active: true,
      },
      { id: "draft_route", nameEn: null, nameMm: null, active: false },
    ];
  });
  assert.deepEqual(names, {
    routes: [
      {
        id: "care",
        nameEn: "Caregiver training college",
        nameMm: "မြန်မာ",
        active: true,
      },
      { id: "draft_route", nameEn: null, nameMm: null, active: false },
    ],
  });
  assert.equal(statements.length, 1);
  assert.match(
    statements[0],
    /SELECT r\.id, r\.name_en AS "nameEn", r\.name_mm AS "nameMm", r\.active/,
  );
  assert.match(statements[0], /ORDER BY r\.sort_order NULLS LAST, r\.id/);
  assert.doesNotMatch(statements[0], /\*|WHERE/);
});

const writerSettings = {
  active: true,
  educationLevels: ["hs_grad"],
  minTopik: null,
  boostGoals: [],
  boostFields: [],
  minGradeHs: null,
  minGradeUni: null,
  sortOrder: null,
} as const;
const writerIdentity = {
  nameEn: "Care",
  nameMm: null,
  degrees: ["associate"],
} as const;

test("the 17.2 save writes the names and degrees in the same versioned UPDATE; never code, id or the program (26.1)", async () => {
  const queries: { text: string; values: unknown[] }[] = [];
  const writer = catalog.createSettingsWriter(async (query) => {
    queries.push({ text: query.text, values: query.values });
    return [{ version: 2, found: true }];
  });
  const saved = await writer.saveRouteSettings({
    routeId: "care",
    expectedVersion: 1,
    ...writerIdentity,
    degrees: ["associate", "bachelor"],
    settings: {
      ...writerSettings,
      educationLevels: [...writerSettings.educationLevels],
      boostGoals: [],
      boostFields: [],
    },
    tags: [],
    userId: 5,
  });
  assert.deepEqual(saved, { version: 2 });
  const [{ text, values }] = queries;
  assert.match(
    text,
    /UPDATE routes SET name_en = \$\d+::text, name_mm = \$\d+::text,\s+degrees = \$\d+::text::jsonb/,
  );
  // 26.1: the program is set only by setRouteProgram, so a settings save never races a move.
  assert.doesNotMatch(text, /program_type/);
  assert.match(text, /WHERE id = \$\d+ AND version = \$\d+::int/);
  assert.doesNotMatch(text, /\bcode =|\bid =.*SET|matching_rule|label_key/);
  assert.ok(values.includes("Care"));
  assert.ok(values.includes('["associate","bachelor"]'));
});

test("createRoute inserts route and tags in one statement: id = code, label key, empty matching rule, inactive, version 1", async () => {
  const queries: { text: string; values: unknown[] }[] = [];
  const writer = catalog.createSettingsWriter(async (query) => {
    queries.push({ text: query.text, values: query.values });
    return [{ id: "care_2", version: 1 }];
  });
  const created = await writer.createRoute({
    code: "care_2",
    ...writerIdentity,
    degrees: ["associate"],
    settings: {
      ...writerSettings,
      educationLevels: ["hs_grad"],
      boostGoals: [],
      boostFields: [],
    },
    tags: [{ labelEn: "New", labelMm: "အသစ်", tone: "green" }],
    userId: 7,
  });
  assert.deepEqual(created, { id: "care_2", version: 1 });
  assert.equal(queries.length, 1);
  const [{ text, values }] = queries;
  assert.match(
    text,
    /INSERT INTO routes \(id, code, label_key, name_en, name_mm, program_type, program_type_id, degrees,\s+matching_rule, active,/,
  );
  // 26.1: a new route has no program; both columns NULL (routes_program_type_sync).
  assert.match(text, /\$\d+::text,\s+NULL, NULL, \$\d+::text::jsonb/);
  assert.match(text, /'\{\}'::jsonb, false,/);
  assert.match(
    text,
    /INSERT INTO route_tags \(route_id, label_en, label_mm, tone, position\)/,
  );
  // sortOrder null: after the last route.
  assert.match(
    text,
    /COALESCE\(\$\d+::int, \(SELECT COALESCE\(max\(sort_order\), 0\) \+ 1 FROM routes\)\)/,
  );
  assert.ok(values.includes("care_2"));
  assert.ok(values.includes("catalog.routes.care_2"));
  assert.ok(values.includes(7));
  assert.ok(!values.includes(true), "active is never a parameter");
  assert.ok(
    values.includes(
      JSON.stringify([
        { label_en: "New", label_mm: "အသစ်", tone: "green", position: 0 },
      ]),
    ),
  );
});

test("createRoute: a unique violation on id or code is DUPLICATE_CODE; other errors are thrown", async () => {
  const input = {
    code: "care",
    ...writerIdentity,
    degrees: ["associate" as const],
    settings: {
      ...writerSettings,
      educationLevels: ["hs_grad" as const],
      boostGoals: [],
      boostFields: [],
    },
    tags: [],
    userId: 7,
  };
  for (const error of [
    Object.assign(new Error("dup"), { code: "P2002" }),
    Object.assign(new Error("dup"), { code: "23505" }),
    Object.assign(new Error("raw"), {
      code: "P2010",
      meta: {
        driverAdapterError: {
          cause: { originalCode: "23505", kind: "UniqueConstraintViolation" },
        },
      },
    }),
  ]) {
    const writer = catalog.createSettingsWriter(async () => {
      throw error;
    });
    assert.equal(await writer.createRoute(input), "DUPLICATE_CODE");
  }
  const broken = catalog.createSettingsWriter(async () => {
    throw new Error("connection lost");
  });
  await assert.rejects(() => broken.createRoute(input), /connection lost/);
});

// ---- 26.1: program types and the route's program ----

test("route reads accept a route with no program: programType and program are null", async () => {
  const reader: CatalogReader = {
    ...fakeReader(),
    routes: async () => [{ ...routes[1], programType: null, program: null }],
  };
  const page = await catalog.listRoutes({ page: 1, pageSize: 10 }, reader);
  assert.equal(page.rows[0]?.program, null);
  const programsPage = await catalog.listPrograms(programQuery, reader);
  assert.ok(programsPage.rows.every((row) => row.programType === null));
  const settings = await catalog.getRouteSettings(
    "care",
    settingsReader({
      async routeSettings() {
        return [{ ...settingsRow, programType: null, program: null }];
      },
    }),
  );
  assert.deepEqual([settings?.programType, settings?.program], [null, null]);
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
  const list = await catalog.listProgramTypes(run);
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
  const detail = await catalog.getProgramType("caregiver", run);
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
  assert.equal(await catalog.getProgramType("nope", missing.run), null);
  // A code that cannot exist is not looked up.
  const bad = recorder([]);
  assert.equal(await catalog.getProgramType("a b", bad.run), null);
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
  const writer = catalog.createProgramTypeWriter(run);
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
    const writer = catalog.createProgramTypeWriter(async () => {
      throw error;
    });
    assert.equal(await writer.create(input), expected, JSON.stringify(error));
  }
  const broken = catalog.createProgramTypeWriter(async () => {
    throw new Error("connection lost");
  });
  await assert.rejects(() => broken.create(input), /connection lost/);
});

test("saveProgramType: one versioned UPDATE that bumps the version and sets editor and time; never the code", async () => {
  const { queries, run } = recorder([[{ version: 3, found: true }]]);
  const writer = catalog.createProgramTypeWriter(run);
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
    const writer = catalog.createProgramTypeWriter(async () => [...rows]);
    assert.equal(await writer.save(input), expected);
  }
  for (const [error, expected] of [
    [uniqueOn(["lower(name_en)"]), "DUPLICATE_NAME"],
    [pgError("23514"), "INVALID"],
  ] as const) {
    const writer = catalog.createProgramTypeWriter(async () => {
      throw error;
    });
    assert.equal(await writer.save(input), expected);
  }
});

test("deleteProgramType: one statement, only at version and with no routes; HAS_ROUTES before STALE_VERSION", async () => {
  const { queries, run } = recorder([
    [{ deleted: true, current: 4, hasRoutes: false }],
  ]);
  const writer = catalog.createProgramTypeWriter(run);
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
    const w = catalog.createProgramTypeWriter(async () => [row]);
    assert.equal(
      await w.remove({ id: "uat_prog_1", version: 4 }),
      expected,
      JSON.stringify(row),
    );
  }
  // A route connected between the check and the delete: the FK refuses it.
  const raced = catalog.createProgramTypeWriter(async () => {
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
  const writer = catalog.createProgramTypeWriter(run);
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
  const writer = catalog.createProgramTypeWriter(run);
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
    const writer = catalog.createProgramTypeWriter(run);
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
  const raced = catalog.createProgramTypeWriter(async () => {
    throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
  });
  assert.equal(await raced.setRouteProgram(input), "NOT_FOUND");
});

// ---- 26.4: the server names an offering; one live offering per university, route and degree ----

const newProgram = (degree: "associate" | "language" | null) => ({
  ...editedProgram([]),
  id: null,
  expectedVersion: null,
  program: { ...editedProgram([]).program, degree },
});
const movedProgram = (degree: "bachelor" | null) => ({
  ...editedProgram([]),
  program: { ...editedProgram([]).program, degree },
});
const saveRow = (row: Record<string, unknown>) => [
  {
    id: null,
    version: null,
    valid: true,
    current: null,
    duplicate: false,
    inUse: [],
    ...row,
  },
];

function recordingWriter(replies: unknown[][]) {
  const queries: { text: string; values: unknown[]; inTx: boolean }[] = [];
  let inTx = false;
  const run = async (query: { text: string; values: unknown[] }) => {
    queries.push({ text: query.text, values: query.values, inTx });
    return replies[queries.length - 1] ?? [];
  };
  const writer = catalog.createEditWriter(run, async (fn) => {
    inTx = true;
    try {
      return await fn(run);
    } finally {
      inTx = false;
    }
  });
  return { writer, queries };
}

test('programDisplayName: the route name, then " · " and the degree word; an unknown code as is', () => {
  const name = catalog.programDisplayName;
  assert.equal(
    name("D-4 Language Program", "bachelor"),
    "D-4 Language Program · Bachelor",
  );
  assert.equal(name("R", "language"), "R · Language");
  assert.equal(name("R", "associate"), "R · Associate");
  assert.equal(name("R", "master"), "R · Master");
  assert.equal(name("R", "phd"), "R · PhD");
  assert.equal(name("R", "diploma"), "R · diploma");
  assert.equal(name("Root industry", null), "Root industry");
});

test("programDisplayName fits programs.name (120 characters): the route part is shortened, the degree kept", () => {
  const long = "x".repeat(113) + " " + "y".repeat(6);
  const built = catalog.programDisplayName("r".repeat(120), "bachelor");
  assert.equal([...built].length, 120);
  assert.ok(built.endsWith("r · Bachelor"), built);
  // Trailing spaces left by the cut go.
  const spaced = catalog.programDisplayName(long, "phd");
  assert.ok([...spaced].length <= 120 && !spaced.includes("  "), spaced);
  assert.ok(spaced.endsWith("x · PhD"), spaced);
  // Characters, not UTF-16 units: a cut never splits an emoji.
  const emoji = catalog.programDisplayName("😀".repeat(120), "master");
  assert.equal([...emoji].length, 120);
  assert.ok(!emoji.includes("\uFFFD") && emoji.endsWith("😀 · Master"));
  assert.equal(
    catalog.programDisplayName("r".repeat(120), null),
    "r".repeat(120),
  );
});

test("a new offering: lock, names, ids and the save all run in one transaction; name = route · degree word; id suffixed when taken", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    [{ id: "yonsei-university-d4-associate" }],
    saveRow({ id: "yonsei-university-d4-associate-2", version: 1 }),
  ]);
  assert.deepEqual(await writer.saveProgram(newProgram("associate")), {
    id: "yonsei-university-d4-associate-2",
    version: 1,
  });
  assert.ok(queries.every((q) => q.inTx));
  // The lock is keyed on university, route and degree; the route's English name, else its id.
  assert.match(queries[0].text, /pg_advisory_xact_lock\(hashtextextended\(/);
  assert.ok(queries[0].values.includes("offering:7:d4:associate"));
  assert.match(
    queries[0].text,
    /COALESCE\(NULLIF\(btrim\(r\.name_en\), ''\), r\.id\)/,
  );
  assert.ok(queries[1].values.includes("yonsei-university-d4-associate%"));
  const save = queries[2];
  assert.match(save.text, /INSERT INTO programs \(id, name\)/);
  assert.ok(save.values.includes("Root industry · Associate"));
  assert.ok(save.values.includes("yonsei-university-d4-associate-2"));
  assert.match(save.text, /'name', \$\d+::text/);
});

test("a new offering without a degree is named after the route alone and locks on an empty degree", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    [],
    saveRow({ id: "yonsei-university-d4", version: 1 }),
  ]);
  assert.deepEqual(await writer.saveProgram(newProgram(null)), {
    id: "yonsei-university-d4",
    version: 1,
  });
  assert.ok(queries[0].values.includes("offering:7:d4:"));
  assert.ok(queries[2].values.includes("Root industry"));
  assert.ok(
    !queries[2].values.some((v) => typeof v === "string" && v.includes(" · ")),
  );
});

test("a new offering that duplicates a live one (same university, route, degree) is DUPLICATE_OFFERING; the insert is gated in the statement", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    [],
    saveRow({ duplicate: true }),
  ]);
  assert.equal(
    await writer.saveProgram(newProgram("language")),
    "DUPLICATE_OFFERING",
  );
  const text = queries[2].text;
  const dup = text.match(/dup AS \(([\s\S]*?)\), ok AS/)?.[1] ?? "";
  assert.match(dup, /x\.retired_at IS NULL/);
  assert.match(dup, /x\.degree IS NOT DISTINCT FROM \$\d+::text/);
  assert.match(dup, /x\.university_id = \$\d+::bigint/);
  assert.match(dup, /x\.id <> \$\d+/);
  // Nothing is written: the programs insert and so the offering insert need it false.
  assert.match(
    text,
    /INSERT INTO programs \(id, name\) SELECT [\s\S]*? FROM ok WHERE valid AND NOT \(SELECT taken FROM dup\)/,
  );
});

test("a new offering on an unknown route: the name falls back to the route id and the save is INVALID", async () => {
  const { writer, queries } = recordingWriter([
    [{ name: "Yonsei University", routeName: null }],
    [],
    saveRow({ valid: false }),
  ]);
  assert.equal(await writer.saveProgram(newProgram(null)), "INVALID");
  assert.ok(queries[2].values.includes("d4"));
});

test("a new offering at an unknown university is NOT_FOUND before anything is written", async () => {
  const { writer, queries } = recordingWriter([
    [{ name: null, routeName: "Root industry" }],
  ]);
  assert.equal(await writer.saveProgram(newProgram(null)), "NOT_FOUND");
  assert.equal(queries.length, 1);
});

test("an edit renames only when the route or degree changes; history records the name actually stored", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    saveRow({ id: "p1", version: 2, current: 1 }),
  ]);
  assert.deepEqual(await writer.saveProgram(movedProgram("bachelor")), {
    id: "p1",
    version: 2,
  });
  assert.ok(queries.every((q) => q.inTx));
  const { text, values } = queries[1];
  assert.doesNotMatch(text, /INSERT INTO programs/);
  // The rebuilt name, written only when the stored row's route or degree differs.
  assert.ok(values.includes("Root industry · Bachelor"));
  const named = text.match(/named AS \(([\s\S]*?)RETURNING/)?.[1] ?? "";
  assert.match(named, /UPDATE programs n SET name = \$\d+/);
  assert.match(named, /AND \(SELECT moved FROM moved\)/);
  assert.match(
    text,
    /moved[\s\S]*NOT EXISTS \(SELECT 1 FROM university_programs o WHERE o\.id = \$\d+\s+AND o\.route_id = \$\d+ AND o\.degree IS NOT DISTINCT FROM \$\d+::text\)/,
  );
  // After = the new name when renamed, else the stored one.
  assert.match(
    text,
    /'name', COALESCE\(\(SELECT name::text FROM named\), \(SELECT n\.name::text FROM programs n WHERE n\.id = s\.program_id\)\)/,
  );
});

test("an edit moving onto a live offering's university, route and degree is DUPLICATE_OFFERING; staying put is never refused", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    saveRow({ current: 1, duplicate: true }),
  ]);
  assert.equal(
    await writer.saveProgram(movedProgram(null)),
    "DUPLICATE_OFFERING",
  );
  const text = queries[1].text;
  // Only a move is checked, so legacy duplicates stay editable; the update is gated on it.
  assert.match(text, /dup AS \([\s\S]*AND \(SELECT moved FROM moved\)/);
  assert.match(
    text,
    /UPDATE university_programs[\s\S]*AND NOT \(SELECT taken FROM dup\)/,
  );
  // A stale or unknown edit reports that first.
  const stale = recordingWriter([
    lockRow,
    saveRow({ current: 3, duplicate: true }),
  ]);
  assert.equal(
    await stale.writer.saveProgram(movedProgram(null)),
    "STALE_VERSION",
  );
  const gone = recordingWriter([
    lockRow,
    saveRow({ current: null, duplicate: true }),
  ]);
  assert.equal(await gone.writer.saveProgram(movedProgram(null)), "NOT_FOUND");
});

test("a unique-key race on create retries the whole transaction, at most three times", async () => {
  let saves = 0;
  const writer = catalog.createEditWriter(async (query) => {
    if (/pg_advisory_xact_lock/.test(query.text)) return lockRow;
    if (/SELECT id FROM programs WHERE id LIKE/.test(query.text)) return [];
    saves++;
    throw pgError("23505", { kind: "UniqueConstraintViolation" });
  });
  await assert.rejects(writer.saveProgram(newProgram(null)));
  assert.equal(saves, 3);
});
