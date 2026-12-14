import assert from "node:assert/strict";
import { test } from "node:test";
import {
  catalogProgramListRowSchema,
  catalogProgramSchema,
  catalogUniversityHistoryPageSchema,
  createRouteInputSchema,
  historyQuerySchema,
  programListQuerySchema,
  routeProgramTypes,
  saveRouteSettingsInputSchema,
  saveUniversityInputSchema,
  universityFieldsSchema,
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

// 24.2: the list row carries the route's program type; the university page row does not.

test("catalogProgramListRowSchema: programType is a string or null and required", () => {
  const programType = catalogProgramListRowSchema.shape.programType;
  assert.equal(programType.parse("caregiver"), "caregiver");
  assert.equal(programType.parse(null), null);
  assert.equal(programType.safeParse(undefined).success, false);
  assert.equal("programType" in catalogProgramSchema.shape, false);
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
  programType: "caregiver",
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

test("program type is one of the six in use; degrees are 1 to 5 known codes, deduplicated", () => {
  for (const programType of routeProgramTypes)
    assert.ok(newRoute({ programType }).success, programType);
  for (const programType of ["", "Caregiver", "e7m", null])
    assert.equal(newRoute({ programType }).success, false, String(programType));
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
