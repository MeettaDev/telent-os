import assert from "node:assert/strict";
import { test } from "node:test";
import {
  catalogProgramListRowSchema,
  catalogProgramSchema,
  catalogUniversityHistoryPageSchema,
  createProgramTypeInputSchema,
  createRouteInputSchema,
  deleteProgramTypeInputSchema,
  historyQuerySchema,
  programListQuerySchema,
  routeSettingsSchema,
  saveProgramInputSchema,
  saveProgramTypeInputSchema,
  saveRouteSettingsInputSchema,
  setRouteProgramInputSchema,
  saveUniversityInputSchema,
  universityFieldsSchema,
  removeUniversityPhotoInputSchema,
  setUniversityPhotoFieldsSchema,
} from "./catalog-schemas";

// 17.4: the university page data in saveUniversity's fields.

const facts = {
  name: "Sogang University",
  nameKo: null,
  city: "Seoul",
  region: "capital",
  ownership: "private",
  regionalVisa: false,
};
const pageData = {
  intakeLabel: "Spring 2027",
  applicationOpens: "2026-11-01",
  applicationCloses: "2027-01-15",
  interviewNote: "Early February",
  resultNote: "Late February",
  tuitionDeadlineNote: "Mid March",
  admissionCertificateNote: "After tuition",
  orientationNote: "Late August, classes Sept 1",
  documents: "Passport\nTranscript",
  legalization: "Apostille or consular",
  contactOffice: "International Office",
  contactChannel: "intl@example.test",
  contactLast: "2026-11-20 by email",
  guidelineUrl: "https://example.test/guide.pdf",
};
const fields = (patch: Record<string, unknown> = {}) =>
  universityFieldsSchema.safeParse({ ...facts, ...pageData, ...patch });

test("the 14 page fields are accepted as typed and trimmed", () => {
  const parsed = fields({ interviewNote: "  Early February  " });
  assert.ok(parsed.success);
  assert.deepEqual(parsed.data, {
    ...facts,
    ...pageData,
  });
});

test("blank or spaces-only text becomes null; every page field may be null", () => {
  const blank = fields({
    intakeLabel: "",
    documents: "   \n ",
    guidelineUrl: "  ",
  });
  assert.ok(blank.success);
  assert.deepEqual(
    [blank.data.intakeLabel, blank.data.documents, blank.data.guidelineUrl],
    [null, null, null],
  );
  const empty = fields(
    Object.fromEntries(Object.keys(pageData).map((key) => [key, null])),
  );
  assert.ok(empty.success);
});

test("every page field is required (an old client cannot clear them by leaving them out)", () => {
  for (const key of Object.keys(pageData)) {
    const input: Record<string, unknown> = { ...facts, ...pageData };
    delete input[key];
    assert.equal(universityFieldsSchema.safeParse(input).success, false, key);
  }
});

test("length limits: label 60, notes and contacts 200, documents and legalization 2000", () => {
  const limits: Record<string, number> = {
    intakeLabel: 60,
    interviewNote: 200,
    resultNote: 200,
    tuitionDeadlineNote: 200,
    admissionCertificateNote: 200,
    orientationNote: 200,
    contactOffice: 200,
    contactChannel: 200,
    contactLast: 200,
    documents: 2000,
    legalization: 2000,
  };
  for (const [key, max] of Object.entries(limits)) {
    assert.equal(fields({ [key]: "a".repeat(max) }).success, true, key);
    assert.equal(fields({ [key]: "a".repeat(max + 1) }).success, false, key);
  }
});

test("the guideline must be an https URL of at most 2000 characters", () => {
  const long = `https://example.test/${"a".repeat(2000 - 21)}`;
  assert.equal(long.length, 2000);
  assert.equal(fields({ guidelineUrl: long }).success, true);
  assert.equal(fields({ guidelineUrl: `${long}a` }).success, false);
  for (const url of [
    "http://example.test/guide.pdf",
    "javascript:alert(1)",
    "ftp://example.test/guide.pdf",
    "example.test/guide.pdf",
    "https://",
    "https:example",
    "data:text/html,hi",
    // The CHECK is a case-sensitive ^https:// match; zod must refuse what it refuses.
    "HTTPS://example.test/guide.pdf",
    "Https://example.test/guide.pdf",
    "https:/example.test/guide.pdf",
    "https:example.test/guide.pdf",
  ])
    assert.equal(fields({ guidelineUrl: url }).success, false, url);
  const trimmed = fields({ guidelineUrl: " https://example.test/a.pdf " });
  assert.ok(trimmed.success);
  assert.equal(trimmed.data.guidelineUrl, "https://example.test/a.pdf");
});

test("application dates are YYYY-MM-DD; closes on or after opens when both are set", () => {
  assert.equal(fields({ applicationOpens: "2026-13-01" }).success, false);
  assert.equal(fields({ applicationCloses: "15/01/2027" }).success, false);
  assert.equal(
    fields({ applicationOpens: "2027-01-16", applicationCloses: "2027-01-15" })
      .success,
    false,
  );
  for (const [opens, closes] of [
    ["2027-01-15", "2027-01-15"],
    [null, "2027-01-15"],
    ["2027-01-15", null],
    [null, null],
  ])
    assert.equal(
      fields({ applicationOpens: opens, applicationCloses: closes }).success,
      true,
      `${opens} ${closes}`,
    );
});

test("saveUniversity input carries the page fields for add and edit", () => {
  const add = saveUniversityInputSchema.safeParse({
    fields: { ...facts, ...pageData },
  });
  const edit = saveUniversityInputSchema.safeParse({
    id: "7",
    expectedVersion: 2,
    fields: { ...facts, ...pageData },
  });
  assert.ok(add.success && edit.success);
  assert.equal(add.data.fields.guidelineUrl, pageData.guidelineUrl);
  assert.equal(
    saveUniversityInputSchema.safeParse({
      id: "7",
      expectedVersion: 2,
      fields: { ...facts, ...pageData, applicationOpens: "2027-02-01" },
    }).success,
    false,
  );
});

test("history query: a bad or missing page falls back to 1", () => {
  for (const page of [undefined, "", "0", "-1", "1.5", "abc"])
    assert.deepEqual(historyQuerySchema.parse({ page }), { page: 1 });
  assert.deepEqual(historyQuerySchema.parse({ page: "3" }), { page: 3 });
});

test("history page: before may be null, after is an object", () => {
  const row = {
    id: "1",
    programId: null,
    programName: null,
    before: null,
    after: { name: "Sogang University", version: 1 },
    changedByName: "Aye Chan",
    changedAt: "2026-11-30T06:38:12.788Z",
  };
  assert.ok(
    catalogUniversityHistoryPageSchema.safeParse({
      rows: [row],
      total: 1,
      page: 1,
      pageSize: 10,
    }).success,
  );
  assert.equal(
    catalogUniversityHistoryPageSchema.safeParse({
      rows: [{ ...row, after: null }],
      total: 1,
      page: 1,
      pageSize: 10,
    }).success,
    false,
  );
});

// 24.1 Programs page query.

test("programListQuerySchema: missing values are the defaults", () => {
  assert.deepEqual(programListQuerySchema.parse({}), {
    page: 1,
    pageSize: 5,
    q: "",
    routeId: null,
    visa: null,
    filter: "all",
  });
});

test("programListQuerySchema: valid values pass; route and visa are trimmed", () => {
  assert.deepEqual(
    programListQuerySchema.parse({
      page: "3",
      pageSize: "100",
      q: " busan ",
      routeId: " d4 ",
      visa: "D-2-2",
      filter: "noFields",
    }),
    {
      page: 3,
      pageSize: 100,
      q: " busan ",
      routeId: "d4",
      visa: "D-2-2",
      filter: "noFields",
    },
  );
  for (const filter of ["all", "needsCheck", "noFields", "retired"])
    assert.equal(programListQuerySchema.parse({ filter }).filter, filter);
});

test("programListQuerySchema: bad values fall back instead of failing", () => {
  assert.deepEqual(
    programListQuerySchema.parse({
      page: "-2",
      pageSize: "50",
      q: "x".repeat(101),
      routeId: "r".repeat(101),
      visa: "   ",
      filter: "Retired",
    }),
    {
      page: 1,
      pageSize: 5,
      q: "",
      routeId: null,
      visa: null,
      filter: "all",
    },
  );
});

// 26.4: every offering row (university page and Programs list) carries the route's program type.

test("catalogProgramSchema: programType is the route's program { id, nameEn, nameMm } or null, and required", () => {
  const programType = catalogProgramSchema.shape.programType;
  const caregiver = { id: "caregiver", nameEn: "Caregiver", nameMm: null };
  assert.deepEqual(programType.parse(caregiver), caregiver);
  assert.equal(programType.parse(null), null);
  assert.equal(programType.safeParse(undefined).success, false);
  assert.equal(programType.safeParse("caregiver").success, false);
  assert.equal(catalogProgramListRowSchema.shape.programType, programType);
});

test("saveProgramInputSchema: no name; an old client's name is stripped, whatever it holds", () => {
  const program = {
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
  };
  for (const name of [undefined, "Typed", "", null, "x".repeat(500)]) {
    const parsed = saveProgramInputSchema.safeParse({
      universityId: "7",
      program: { ...program, name },
    });
    assert.ok(parsed.success, String(name));
    assert.equal(Object.hasOwn(parsed.data.program, "name"), false);
  }
});

// 25.1: route identity (names, program type, degrees) on add and on the 17.2 save.

const routeSettings = {
  active: true,
  educationLevels: ["hs_grad"],
  minTopik: null,
  boostGoals: [],
  boostFields: [],
  minGradeHs: null,
  minGradeUni: null,
  sortOrder: null,
};
const identity = {
  nameEn: "Caregiver training college",
  nameMm: "စောင့်ရှောက်သူ သင်တန်းကောလိပ်",
  degrees: ["associate"],
};
const newRoute = (patch: Record<string, unknown> = {}) =>
  createRouteInputSchema.safeParse({
    code: "care_2",
    ...identity,
    settings: routeSettings,
    tags: [],
    ...patch,
  });
const savedRoute = (patch: Record<string, unknown> = {}) =>
  saveRouteSettingsInputSchema.safeParse({
    routeId: "care",
    expectedVersion: 1,
    ...identity,
    settings: routeSettings,
    tags: [],
    ...patch,
  });

test("route names are trimmed; an empty Myanmar name is null; English is required", () => {
  for (const parse of [newRoute, savedRoute]) {
    const padded = parse({ nameEn: "  Care  ", nameMm: "\tမြန်မာ " });
    assert.ok(padded.success);
    assert.deepEqual(
      [padded.data.nameEn, padded.data.nameMm],
      ["Care", "မြန်မာ"],
    );
    for (const nameMm of ["", "   ", null]) {
      const blank = parse({ nameMm });
      assert.ok(blank.success, JSON.stringify(nameMm));
      assert.equal(blank.data.nameMm, null);
    }
    const max = parse({ nameEn: "x".repeat(120), nameMm: "မ".repeat(120) });
    assert.ok(max.success);
  }
});

test("route names: empty, too long, a line break, or Myanmar only without English are refused", () => {
  const bad: Record<string, unknown>[] = [
    { nameEn: "" },
    { nameEn: "   " },
    { nameEn: null },
    { nameEn: undefined },
    { nameEn: "x".repeat(121) },
    { nameEn: "two\nlines" },
    { nameEn: "two\rlines" },
    { nameMm: "မ".repeat(121) },
    { nameMm: "two\nlines" },
    { nameEn: "", nameMm: "မြန်မာ" },
    { nameEn: null, nameMm: "မြန်မာ" },
  ];
  for (const patch of bad) {
    assert.equal(
      newRoute(patch).success,
      false,
      `add ${JSON.stringify(patch)}`,
    );
    assert.equal(
      savedRoute(patch).success,
      false,
      `save ${JSON.stringify(patch)}`,
    );
  }
});

test("26.1: a route save or add carries no program type; one an old client sends is dropped", () => {
  for (const parse of [newRoute, savedRoute]) {
    for (const programType of ["caregiver", "anything", null]) {
      const parsed = parse({ programType });
      assert.ok(parsed.success, String(programType));
      assert.equal("programType" in parsed.data, false);
    }
  }
});

test("degrees are 1 to 5 known codes, deduplicated", () => {
  const deduped = newRoute({ degrees: ["master", "phd", "master"] });
  assert.ok(deduped.success);
  assert.deepEqual(deduped.data.degrees, ["master", "phd"]);
  for (const degrees of [[], ["diploma"], "associate", null])
    assert.equal(newRoute({ degrees }).success, false, JSON.stringify(degrees));
});

test("route code: a lowercase letter, then lowercase letters, digits or _, at most 30", () => {
  for (const code of ["a", "care_2", "e7m", "x".repeat(30)])
    assert.ok(newRoute({ code }).success, code);
  for (const code of [
    "",
    "Care",
    "CARE",
    "2care",
    "_care",
    "care-2",
    " care",
    "care ",
    "x".repeat(31),
    "ca re",
    null,
  ])
    assert.equal(newRoute({ code }).success, false, String(code));
});

test("a new route ignores any active value the client sends", () => {
  const parsed = newRoute({ settings: { ...routeSettings, active: true } });
  assert.ok(parsed.success);
  assert.equal("active" in parsed.data.settings, false);
});

test("route names refuse tabs and other control, bidi and zero-width characters", () => {
  for (const value of [
    "a\u202Eb",
    "a\tb",
    "a\u200Bb",
    "a\u2066b",
    "a\u0000b",
  ]) {
    assert.equal(
      newRoute({ nameEn: value }).success,
      false,
      JSON.stringify(value),
    );
    assert.equal(
      savedRoute({ nameMm: value }).success,
      false,
      JSON.stringify(value),
    );
  }
});

// 26.1 program types: the rules of meetta-v3/docs/sql/26.1-program-types.sql.

const newProgram = (patch: Record<string, unknown> = {}) =>
  createProgramTypeInputSchema.safeParse({
    code: "uat_prog_1",
    nameEn: "Caregiver",
    nameMm: null,
    sortOrder: null,
    ...patch,
  });
const savedProgram = (patch: Record<string, unknown> = {}) =>
  saveProgramTypeInputSchema.safeParse({
    id: "caregiver",
    version: 1,
    nameEn: "Caregiver",
    nameMm: null,
    sortOrder: 1,
    active: true,
    ...patch,
  });

test("program code: letters, digits, - or _, 1 to 30 (program_types_code_format)", () => {
  for (const code of [
    "a",
    "E-7-M",
    "GKS",
    "uat_prog_1",
    "9",
    "A-b_9" + "z".repeat(25),
  ])
    assert.ok(newProgram({ code }).success, code);
  for (const code of [
    "",
    "a b",
    "a.b",
    "ab\n",
    " ab",
    "x".repeat(31),
    "မြန်",
    null,
    undefined,
  ])
    assert.equal(newProgram({ code }).success, false, JSON.stringify(code));
});

test("program names: trimmed, 1 to 120, no line break or control characters; blank Myanmar is null", () => {
  for (const parse of [newProgram, savedProgram]) {
    const padded = parse({ nameEn: "  Care  ", nameMm: "\tမြန်မာ " });
    assert.ok(padded.success);
    assert.deepEqual(
      [padded.data.nameEn, padded.data.nameMm],
      ["Care", "မြန်မာ"],
    );
    for (const nameMm of ["", "  ", null, undefined]) {
      const blank = parse({ nameMm });
      assert.ok(blank.success, JSON.stringify(nameMm));
      assert.equal(blank.data.nameMm, null);
    }
    assert.ok(
      parse({ nameEn: "x".repeat(120), nameMm: "မ".repeat(120) }).success,
    );
    for (const patch of [
      { nameEn: "" },
      { nameEn: "   " },
      { nameEn: null },
      { nameEn: "x".repeat(121) },
      { nameEn: "A\nB" },
      { nameEn: "A\tB" },
      { nameEn: "a\u202Eb" },
      { nameMm: "မ".repeat(121) },
      { nameMm: "A\rB" },
    ])
      assert.equal(parse(patch).success, false, JSON.stringify(patch));
  }
});

test("program sort order: null or 0 to 2147483647; a new one defaults to null (server picks max + 1)", () => {
  const omitted = createProgramTypeInputSchema.safeParse({
    code: "x",
    nameEn: "X",
  });
  assert.ok(omitted.success);
  assert.deepEqual([omitted.data.sortOrder, omitted.data.nameMm], [null, null]);
  for (const sortOrder of [0, 7, 2147483647, null]) {
    assert.ok(newProgram({ sortOrder }).success, String(sortOrder));
    assert.ok(savedProgram({ sortOrder }).success, String(sortOrder));
  }
  for (const sortOrder of [-1, 1.5, 2147483648, "1"]) {
    assert.equal(newProgram({ sortOrder }).success, false, String(sortOrder));
    assert.equal(savedProgram({ sortOrder }).success, false, String(sortOrder));
  }
});

test("a new program is always active; a client cannot set its id, version or editor", () => {
  const parsed = newProgram({
    active: false,
    id: "other",
    version: 9,
    updatedBy: 1,
  });
  assert.ok(parsed.success);
  assert.deepEqual(Object.keys(parsed.data).sort(), [
    "code",
    "nameEn",
    "nameMm",
    "sortOrder",
  ]);
});

test("save program: id is a code, version a positive int32, active a boolean; the code is not editable", () => {
  for (const patch of [
    { id: "" },
    { id: "a b" },
    { version: 0 },
    { version: 1.5 },
    { version: 2147483648 },
    { version: "1" },
    { active: "true" },
    { active: null },
  ])
    assert.equal(savedProgram(patch).success, false, JSON.stringify(patch));
  const parsed = savedProgram({ code: "renamed" });
  assert.ok(parsed.success);
  assert.equal("code" in parsed.data, false);
});

test("delete program: id and version", () => {
  assert.ok(
    deleteProgramTypeInputSchema.safeParse({ id: "GKS", version: 3 }).success,
  );
  for (const input of [
    { id: "GKS" },
    { id: "", version: 1 },
    { id: "GKS", version: 0 },
    null,
  ])
    assert.equal(
      deleteProgramTypeInputSchema.safeParse(input).success,
      false,
      JSON.stringify(input),
    );
});

test("set route program: route id, expected and target program ids, null = no program", () => {
  for (const input of [
    { routeId: "care", expectedFrom: null, to: "caregiver" },
    { routeId: "care", expectedFrom: "caregiver", to: null },
    { routeId: "care", expectedFrom: "caregiver", to: "GKS" },
  ])
    assert.ok(
      setRouteProgramInputSchema.safeParse(input).success,
      JSON.stringify(input),
    );
  for (const input of [
    { routeId: "care", to: "GKS" },
    { routeId: "care", expectedFrom: null },
    { routeId: "", expectedFrom: null, to: "GKS" },
    { routeId: "care", expectedFrom: "a b", to: "GKS" },
    { routeId: "care", expectedFrom: null, to: "x".repeat(31) },
  ])
    assert.equal(
      setRouteProgramInputSchema.safeParse(input).success,
      false,
      JSON.stringify(input),
    );
});

test("route detail: programType text may be null and program is an object or null", () => {
  const shape = routeSettingsSchema.shape;
  assert.equal(shape.programType.parse(null), null);
  assert.deepEqual(
    shape.program.parse({ id: "GKS", nameEn: "GKS scholarship", nameMm: null }),
    { id: "GKS", nameEn: "GKS scholarship", nameMm: null },
  );
  assert.equal(shape.program.parse(null), null);
  assert.equal(shape.program.safeParse(undefined).success, false);
});

// 26.5: the Departments page's query and write inputs.

test("departmentPageQuerySchema: page, pageSize (5/10/25/100, default 5) and q; bad values fall back", async () => {
  const { departmentPageQuerySchema } = await import("./catalog-schemas");
  assert.deepEqual(departmentPageQuerySchema.parse({}), {
    page: 1,
    pageSize: 5,
    q: "",
  });
  assert.deepEqual(
    departmentPageQuerySchema.parse({ page: "3", pageSize: "25", q: "nurs" }),
    { page: 3, pageSize: 25, q: "nurs" },
  );
  assert.deepEqual(
    departmentPageQuerySchema.parse({
      page: "0",
      pageSize: "7",
      q: "x".repeat(101),
    }),
    { page: 1, pageSize: 5, q: "" },
  );
});

test("department names: trimmed and NFC, 1-160 characters, no line breaks or control characters", async () => {
  const {
    createDepartmentInputSchema,
    renameDepartmentInputSchema,
    deleteDepartmentInputSchema,
  } = await import("./catalog-schemas");
  assert.deepEqual(createDepartmentInputSchema.parse({ name: "  Nursing " }), {
    name: "Nursing",
  });
  // "e" + combining acute becomes one "é".
  assert.equal(
    createDepartmentInputSchema.parse({ name: "Café" }).name,
    "Café",
  );
  assert.equal(
    createDepartmentInputSchema.safeParse({ name: "x".repeat(160) }).success,
    true,
  );
  for (const name of [
    "",
    "   ",
    "x".repeat(161),
    "Line\nbreak",
    "Car\rriage",
    "Tab\there",
    "Nul\u0000",
    "Sep x",
    "Para x",
    "C1\u0085x",
    // Unicode format characters (\p{Cf}): bidi overrides and isolates, zero-width space, BOM.
    "A\u202Eb",
    "A\u202Ab",
    "A\u2066b",
    "A\u2069b",
    "A\u200Bb",
    "A\u200Eb",
    "A\uFEFFb",
    "A\u00ADb",
  ])
    assert.equal(
      createDepartmentInputSchema.safeParse({ name }).success,
      false,
      JSON.stringify(name),
    );
  // ZWNJ and ZWJ shape Myanmar text; they stay.
  for (const name of ["\u1000\u200C\u1001", "\u1000\u200D\u1001"])
    assert.equal(createDepartmentInputSchema.parse({ name }).name, name);
  assert.equal(createDepartmentInputSchema.safeParse({}).success, false);
  assert.equal(
    createDepartmentInputSchema.safeParse({ name: 42 }).success,
    false,
  );

  const rename = {
    id: "dep-00dadcfc63909bea",
    expectedName: "Nursing",
    name: " nursing ",
  };
  assert.deepEqual(renameDepartmentInputSchema.parse(rename), {
    ...rename,
    name: "nursing",
  });
  for (const bad of [
    { ...rename, id: "" },
    { ...rename, id: "dep 1" },
    { ...rename, id: "x".repeat(101) },
    { ...rename, expectedName: "" },
    { ...rename, name: "a\nb" },
  ])
    assert.equal(
      renameDepartmentInputSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad),
    );
  assert.deepEqual(
    deleteDepartmentInputSchema.parse({
      id: "dep-1",
      expectedName: "Nursing",
    }),
    { id: "dep-1", expectedName: "Nursing" },
  );
  assert.equal(
    deleteDepartmentInputSchema.safeParse({ id: "dep-1" }).success,
    false,
  );
});

test("link and unlink inputs: department id, offering id, expected version (and the name seen, to link)", async () => {
  const {
    linkDepartmentInputSchema,
    unlinkDepartmentInputSchema,
    departmentOfferingsQuerySchema,
  } = await import("./catalog-schemas");
  const link = {
    departmentId: "dep-1",
    expectedName: "Nursing",
    offeringId: "a-care-caregiver-2",
    expectedVersion: 3,
  };
  assert.deepEqual(linkDepartmentInputSchema.parse(link), link);
  for (const bad of [
    { ...link, departmentId: "dep 1" },
    { ...link, expectedName: "" },
    { ...link, offeringId: "" },
    { ...link, offeringId: "x".repeat(101) },
    { ...link, expectedVersion: 0 },
    { ...link, expectedVersion: 1.5 },
    { ...link, expectedVersion: "3" },
  ])
    assert.equal(
      linkDepartmentInputSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad),
    );
  const unlink = {
    departmentId: "dep-1",
    offeringId: "a-care-caregiver-2",
    expectedVersion: 3,
  };
  assert.deepEqual(unlinkDepartmentInputSchema.parse(unlink), unlink);
  assert.equal(
    unlinkDepartmentInputSchema.safeParse({ ...unlink, expectedVersion: -1 })
      .success,
    false,
  );
  assert.deepEqual(
    departmentOfferingsQuerySchema.parse({ universityId: "7" }),
    {
      universityId: "7",
    },
  );
  for (const universityId of [
    undefined,
    "",
    "0",
    "7a",
    "-1",
    "99999999999999999999",
  ])
    assert.equal(
      departmentOfferingsQuerySchema.safeParse({ universityId }).success,
      false,
      String(universityId),
    );
});

test("saveProgramInputSchema departments: the Departments page's name rule (NFC, trim, 1-160, no control or format characters but ZWNJ/ZWJ), duplicates any case dropped", () => {
  const program = {
    routeId: "d4",
    visaId: null,
    degree: null,
    departments: [] as string[],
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
  };
  const parse = (departments: string[]) =>
    saveProgramInputSchema.safeParse({
      universityId: "7",
      program: { ...program, departments },
    });
  const ok = parse(["x".repeat(160), " Café ", "café", "က‌ခ"]);
  assert.ok(ok.success);
  assert.deepEqual(ok.data.program.departments, [
    "x".repeat(160),
    "Café",
    "က‌ခ",
  ]);
  for (const bad of ["x".repeat(161), "", "a\nb", "A‮b", "A​b"])
    assert.equal(parse([bad]).success, false, JSON.stringify(bad));
});

// 29.1 campus photo actions.

test("photo upload fields: id coerced from text, empty expectedKey is no photo, limits enforced", () => {
  const parse = (universityId: unknown, expectedKey: unknown) =>
    setUniversityPhotoFieldsSchema.safeParse({ universityId, expectedKey });
  assert.deepEqual(parse("140", "").data, {
    universityId: 140,
    expectedKey: null,
  });
  assert.deepEqual(parse("140", null).data, {
    universityId: 140,
    expectedKey: null,
  });
  assert.deepEqual(parse("140", "universities/140/a.jpg").data, {
    universityId: 140,
    expectedKey: "universities/140/a.jpg",
  });
  for (const bad of ["0", "-1", "1.5", "abc", "", null, "2147483648"])
    assert.equal(parse(bad, "").success, false, String(bad));
  assert.equal(parse("140", "k".repeat(201)).success, false);
  assert.equal(parse("140", "k".repeat(200)).success, true);
});

test("photo remove input: a key is required (an empty panel has nothing to remove)", () => {
  const parse = (input: unknown) =>
    removeUniversityPhotoInputSchema.safeParse(input);
  assert.deepEqual(
    parse({ universityId: "174", expectedKey: "universities/174/a.jpg" }).data,
    { universityId: 174, expectedKey: "universities/174/a.jpg" },
  );
  assert.equal(parse({ universityId: 174, expectedKey: "" }).success, false);
  assert.equal(parse({ universityId: 174, expectedKey: null }).success, false);
  assert.equal(
    parse({ universityId: 174, expectedKey: "k".repeat(201) }).success,
    false,
  );
  assert.equal(parse({ universityId: 0, expectedKey: "k" }).success, false);
});
