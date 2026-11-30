import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { CatalogReader } from "./catalog";

let catalog: typeof import("./catalog");

before(async () => {
  Object.assign(process.env, testEnv);
  catalog = await import("./catalog");
});

// Rows shaped the way the reader's SQL returns them: bigint, numeric and date columns as text.
const routes = [
  {
    id: "d4",
    active: true,
    educationLevels: ["highSchool"],
    minTopik: null,
    bankProofRegionalKrw: null,
    bankProofCapitalKrw: null,
    sortOrder: 1,
  },
  {
    id: "bachelor",
    active: true,
    educationLevels: ["highSchool", "university"],
    minTopik: "3.0",
    bankProofRegionalKrw: "16000000",
    bankProofCapitalKrw: "20000000",
    sortOrder: 2,
  },
  {
    id: "gks",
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
  },
  {
    id: "1",
    name: "Ajou University",
    nameKo: null,
    city: null,
    region: null,
    ownership: null,
    regionalVisa: null,
  },
];
const program = {
  topikRequirement: null,
  minTopik: null,
  bankProofKrw: null,
  deadline: null,
  rounds: null,
  source: null,
  note: null,
};
const programs = [
  {
    ...program,
    id: "p-busan-gks",
    universityId: "2",
    routeId: "gks",
    degree: "bachelor",
    departments: [],
    fields: [],
    confirmed: false,
    checkedAt: null,
  },
  {
    ...program,
    id: "p-busan-ba",
    universityId: "2",
    routeId: "bachelor",
    degree: "bachelor",
    departments: ["Business", "Korean"],
    fields: ["business"],
    topikRequirement: "TOPIK 3 or KLI level 3",
    minTopik: "3.0",
    bankProofKrw: "18000000",
    deadline: "2026-12-01",
    rounds: "Spring, Fall",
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
    fields: ["it"],
    confirmed: true,
    checkedAt: null,
  },
];

function fakeReader(calls: string[] = []): CatalogReader {
  return {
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
  };
}

test("listUniversities orders by name and counts programs, needs check and no fields", async () => {
  const rows = await catalog.listUniversities(fakeReader());

  assert.deepEqual(rows, [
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
  ]);
});

test("getUniversity returns facts and programs ordered by route sort order, then degree", async () => {
  const university = await catalog.getUniversity("2", fakeReader());

  assert.ok(university);
  assert.equal(university.ownership, "public");
  assert.deepEqual(
    university.programs.map((row) => row.id),
    ["p-busan-ba", "p-busan-ma", "p-busan-gks"],
  );
  assert.deepEqual(university.programs[0], {
    id: "p-busan-ba",
    routeId: "bachelor",
    degree: "bachelor",
    departments: ["Business", "Korean"],
    fields: ["business"],
    topikRequirement: "TOPIK 3 or KLI level 3",
    minTopik: 3,
    bankProofKrw: 18000000,
    routeBankProofKrw: 16000000,
    deadline: "2026-12-01",
    rounds: "Spring, Fall",
    confirmed: true,
    checkedAt: "2026-09-25",
    source: "https://example.test/guide",
    note: "Fall only",
  });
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
  const rows = await catalog.listRoutes(fakeReader());

  assert.deepEqual(rows, [
    {
      id: "d4",
      active: true,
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

test("results are plain JSON", async () => {
  const reader = fakeReader();
  const all = [
    await catalog.listUniversities(reader),
    await catalog.getUniversity("2", reader),
    await catalog.listRoutes(reader),
  ];
  assert.deepEqual(JSON.parse(JSON.stringify(all)), all);
});

test("a row the reader returns in an unexpected shape fails loudly", async () => {
  const reader = {
    ...fakeReader(),
    routes: async () => [{ ...routes[0], minTopik: 3 }],
  };
  await assert.rejects(catalog.listRoutes(reader));
});

test("results match the client response schemas", async () => {
  const schemas = await import("@/features/universities/catalog-schemas");
  const reader = fakeReader();
  const list = await catalog.listUniversities(reader);
  const university = await catalog.getUniversity("2", reader);
  const routeList = await catalog.listRoutes(reader);
  assert.deepEqual(schemas.catalogUniversityListSchema.parse(list), list);
  assert.deepEqual(
    schemas.catalogUniversitySchema.parse(university),
    university,
  );
  assert.deepEqual(schemas.catalogRouteListSchema.parse(routeList), routeList);
});

test("programs with no degree sort after those with one", async () => {
  const reader = {
    ...fakeReader(),
    programs: async () => [
      { ...programs[1], id: "no-degree", degree: null },
      { ...programs[1], id: "master", degree: "master" },
    ],
  };
  const university = await catalog.getUniversity("2", reader);
  assert.deepEqual(
    university?.programs.map((row) => row.id),
    ["master", "no-degree"],
  );
});
