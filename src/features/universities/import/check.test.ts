import assert from "node:assert/strict";
import { test } from "node:test";
import { IMPORT_COLUMNS, guessMapping, type ImportMapping } from "./columns";
import { checkImport, type ImportLookups } from "./check";
import { exampleUniversities, exportRecords, sheetRows } from "./export-rows";
import type { ImportCell, ImportSheet } from "./types";

const lookups: ImportLookups = {
  existingNames: ["Yonsei University"],
  routes: ["care", "e7m", "d4"],
  visas: [{ id: "D-2-1", code: "D-2-1" }],
  fields: ["auto", "care", "elec", "nurse", "ship"],
  departments: ["Elderly Care", "Automotive Engineering"],
};

/** The example file as the reader would give it back. */
function exampleSheet(visa: string): ImportSheet {
  const [head, ...rows] = sheetRows(exportRecords(exampleUniversities(visa)), {
    escape: true,
  });
  return {
    headers: head.map(String),
    rows: rows.map((cells, i) => ({ row: i + 2, cells: cells.map(String) })),
  };
}

const headers = IMPORT_COLUMNS.map((column) => column.header);
const full = guessMapping(headers);

/** A sheet in our own column order; each row lists only the cells it sets. */
function sheet(
  rows: Partial<Record<string, ImportCell>>[],
  first = 2,
): ImportSheet {
  return {
    headers,
    rows: rows.map((cells, i) => ({
      row: first + i,
      cells: IMPORT_COLUMNS.map((column) => cells[column.header] ?? ""),
    })),
  };
}
const base = {
  "University name": "Hanbit University",
  Region: "regional",
  Program: "Caregiver",
  Route: "care",
};

const codes = (sheetData: ImportSheet, mapping: ImportMapping = full) =>
  checkImport(sheetData, mapping, lookups).preview.lines.flatMap((line) =>
    line.errors.map((e) => [
      e.row,
      e.column,
      e.code,
      e.value ?? null,
      e.hint ?? null,
    ]),
  );

test("the example rows preview cleanly and plan two universities, each with one unconfirmed program", () => {
  const { preview, plan } = checkImport(exampleSheet("D-2-1"), full, {
    ...lookups,
    fields: ["auto", "care", "elec", "nurse", "ship"],
  });
  assert.deepEqual(preview.counts, {
    universities: 2,
    programs: 2,
    errors: 0,
    warnings: 3,
  });
  assert.equal(preview.lines[0].university, "Hanbit University");
  assert.deepEqual(preview.lines[0].departments, [
    { name: "Elderly Care", isNew: false },
    { name: "Social Welfare", isNew: true },
  ]);
  assert.deepEqual(preview.lines[0].fields, ["care", "nurse"]);
  assert.deepEqual(preview.lines[0].warnings, [
    {
      row: 2,
      column: "departments",
      code: "NEW_DEPARTMENT",
      value: "Social Welfare",
    },
  ]);
  assert.equal(plan.length, 2);
  assert.deepEqual(plan[0].fields, {
    name: "Hanbit University",
    nameKo: "한빛대학교",
    city: "Gwangju",
    region: "regional",
    ownership: "private",
    regionalVisa: true,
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
  });
  assert.deepEqual(plan[0].programs, [
    {
      name: "Caregiver Associate Degree",
      routeId: "care",
      visaId: "D-2-1",
      degree: "associate",
      departments: ["Elderly Care", "Social Welfare"],
      fields: ["care", "nurse"],
      topikRequirement: "TOPIK 2 or school test",
      minTopik: 2,
      bankProofKrw: 10000000,
      tuitionKrw: 3200000,
      applicationFeeKrw: 100000,
      deadline: "2027-01-15",
      rounds: "1st, 2nd",
      selection: "Document + interview",
      source: "2027 guideline p.4",
      note: "Dorm required 1st year",
      confirmed: false,
      checkedAt: null,
      length: "2 yrs",
      seats: 30,
    },
  ]);
});

test("one row per program, one department per row, and JSON arrays all give the same preview and plan", () => {
  const oneRow = sheet([
    {
      ...base,
      Departments: "Elderly Care; Social Welfare",
      Fields: "care; Nursing",
    },
  ]);
  const perDepartment = sheet([
    { ...base, Departments: "Elderly Care", Fields: "care" },
    { ...base, Departments: "Social Welfare", Fields: "nurse" },
  ]);
  const jsonArrays = sheet([
    {
      ...base,
      Departments: ["Elderly Care", "Social Welfare"],
      Fields: ["care", "nurse"],
    },
  ]);
  const strip = (s: ImportSheet) => {
    const { preview, plan } = checkImport(s, full, lookups);
    return {
      plan,
      counts: preview.counts,
      // Row numbers differ by design; everything else must match.
      lines: preview.lines.map((line) => ({
        ...line,
        rows: [],
        warnings: line.warnings.map((w) => ({ ...w, row: 0 })),
      })),
    };
  };
  assert.deepEqual(strip(perDepartment), strip(oneRow));
  assert.deepEqual(strip(jsonArrays), strip(oneRow));
  assert.deepEqual(
    checkImport(perDepartment, full, lookups).preview.lines[0].rows,
    [2, 3],
  );
});

test("Departments and Fields can come from several columns (Dept 1, Dept 2)", () => {
  const data: ImportSheet = {
    headers: ["Name", "Region", "Program", "Route", "Dept 1", "Dept 2"],
    rows: [
      {
        row: 2,
        cells: ["Hanbit", "regional", "X", "care", "Elderly Care", "Nursing"],
      },
    ],
  };
  const { preview } = checkImport(data, guessMapping(data.headers), lookups);
  assert.deepEqual(
    preview.lines[0].departments.map((d) => d.name),
    ["Elderly Care", "Nursing"],
  );
});

test("a row with blank program columns adds the university with no programs", () => {
  const { preview, plan } = checkImport(
    sheet([{ "University name": "Sogang University", Region: "capital" }]),
    full,
    lookups,
  );
  assert.deepEqual(preview.counts, {
    universities: 1,
    programs: 0,
    errors: 0,
    warnings: 0,
  });
  assert.equal(preview.lines[0].program, null);
  assert.deepEqual(plan[0].programs, []);
});

test("an existing university name (any case) blocks", () => {
  assert.deepEqual(
    codes(sheet([{ ...base, "University name": "YONSEI university" }])),
    [[2, "universityName", "NAME_EXISTS", "YONSEI university", null]],
  );
});

test("the same university + route + program + department twice blocks; a repeated program row is DUPLICATE_PROGRAM", () => {
  assert.deepEqual(
    codes(
      sheet([
        { ...base, Departments: "Elderly Care; Nursing" },
        { ...base, Departments: "nursing" },
      ]),
    ),
    [[3, "departments", "DUPLICATE_ROW", "nursing", null]],
  );
  assert.deepEqual(
    codes(sheet([base, { ...base, "University name": "hanbit university" }])),
    [
      [3, "universityName", "CONFLICTING_FACTS", "hanbit university", null],
      [3, "program", "DUPLICATE_PROGRAM", "Caregiver", null],
    ],
  );
});

test("26: two programs of one university on the same route and degree block as DUPLICATE_OFFERING", () => {
  assert.deepEqual(
    codes(
      sheet([
        { ...base, Degree: "associate" },
        { ...base, Program: "Care Plus", Route: "CARE", Degree: "associate" },
        { ...base, Program: "Care Bachelor", Degree: "bachelor" },
      ]),
    ),
    [[3, "degree", "DUPLICATE_OFFERING", "Care Plus", null]],
  );
  // No degree on both counts as the same degree, as in the offering dialog.
  assert.deepEqual(
    codes(sheet([base, { ...base, Program: "Care Plus" }])),
    [[3, "degree", "DUPLICATE_OFFERING", "Care Plus", null]],
  );
  // Another university or another route is fine.
  assert.deepEqual(
    codes(
      sheet([
        base,
        { ...base, "University name": "Dasol College", Program: "Care Plus" },
        { ...base, Program: "Care Plus", Route: "e7m" },
      ]),
    ),
    [],
  );
});

test("different university facts on two rows block; different program values block", () => {
  assert.deepEqual(
    codes(
      sheet([
        { ...base, City: "Gwangju" },
        { ...base, Program: "Other", City: "Busan", Degree: "bachelor" },
      ]),
    ),
    [[3, "city", "CONFLICTING_FACTS", "Busan", null]],
  );
  assert.deepEqual(
    codes(
      sheet([
        { ...base, Departments: "A", "Tuition (KRW)": "100" },
        { ...base, Departments: "B", "Tuition (KRW)": "200" },
      ]),
    ),
    [[3, "tuitionKrw", "CONFLICTING_PROGRAM", "200", null]],
  );
});

test("unknown route, visa and field block; a field gets a did-you-mean hint", () => {
  assert.deepEqual(
    codes(
      sheet([
        { ...base, Route: "moon", Visa: "Z-9", Fields: "nursng; astronomy" },
      ]),
    ),
    [
      [2, "route", "UNKNOWN_ROUTE", "moon", null],
      [2, "visa", "UNKNOWN_VISA", "Z-9", null],
      [2, "fields", "UNKNOWN_FIELD", "nursng", "nurse"],
      [2, "fields", "UNKNOWN_FIELD", "astronomy", null],
    ],
  );
  // Route and visa match any case; a field missing from the database is unknown too.
  assert.deepEqual(
    codes(sheet([{ ...base, Route: "CARE", Visa: "d-2-1", Fields: "bio" }])),
    [[2, "fields", "UNKNOWN_FIELD", "bio", null]],
  );
});

test("missing required values block: university name, region, and program + route on a program row", () => {
  assert.deepEqual(
    codes(
      sheet([
        { Region: "regional", Program: "X", Route: "care" },
        { "University name": "A", Program: "X", Route: "care" },
        { "University name": "B", Region: "capital", Departments: "Nursing" },
      ]),
    ),
    [
      [2, "universityName", "REQUIRED", null, null],
      [3, "region", "REQUIRED", null, null],
      [4, "program", "REQUIRED", null, null],
      [4, "route", "REQUIRED", null, null],
    ],
  );
});

test("values the 17.3 rules reject block with INVALID_VALUE on their column", () => {
  assert.deepEqual(
    codes(
      sheet([
        {
          ...base,
          Region: "north",
          Ownership: "state",
          "Regional visa": "maybe",
          Degree: "diploma",
          "Min TOPIK": "7",
          "Bank proof (KRW)": "-5",
          "Tuition (KRW)": "lots",
          Deadline: "15/01/2027",
          Seats: "1.5",
          Length: "x".repeat(51),
        },
      ]),
    ),
    [
      [2, "region", "INVALID_VALUE", "north", null],
      [2, "ownership", "INVALID_VALUE", "state", null],
      [2, "regionalVisa", "INVALID_VALUE", "maybe", null],
      [2, "degree", "INVALID_VALUE", "diploma", null],
      [2, "minTopik", "INVALID_VALUE", "7", null],
      [2, "bankProofKrw", "INVALID_VALUE", "-5", null],
      [2, "tuitionKrw", "INVALID_VALUE", "lots", null],
      [2, "deadline", "INVALID_VALUE", "15/01/2027", null],
      [2, "length", "INVALID_VALUE", "x".repeat(51), null],
      [2, "seats", "INVALID_VALUE", "1.5", null],
    ],
  );
});

test("values are read leniently where the meaning is clear", () => {
  const { preview, plan } = checkImport(
    sheet([
      {
        ...base,
        Region: "Capital",
        Ownership: "PUBLIC",
        "Regional visa": "Y",
        Degree: "Bachelor",
        "Bank proof (KRW)": "10,000,000",
        "Min TOPIK": "3.5",
      },
    ]),
    full,
    lookups,
  );
  assert.equal(preview.counts.errors, 0);
  assert.equal(plan[0].fields.region, "capital");
  assert.equal(plan[0].fields.ownership, "public");
  assert.equal(plan[0].fields.regionalVisa, true);
  assert.equal(plan[0].programs[0].degree, "bachelor");
  assert.equal(plan[0].programs[0].bankProofKrw, 10000000);
  assert.equal(plan[0].programs[0].minTopik, 3.5);
});

test("error lines come first; counts add up", () => {
  const { preview } = checkImport(
    sheet([base, { ...base, "University name": "Bad", Route: "moon" }]),
    full,
    lookups,
  );
  assert.deepEqual(
    preview.lines.map((line) => line.university),
    ["Bad", "Hanbit University"],
  );
  assert.deepEqual(preview.counts, {
    universities: 2,
    programs: 2,
    errors: 1,
    warnings: 0,
  });
});

test("unmapped columns are ignored", () => {
  const mapping = full.map((key) => (key === "city" ? null : key));
  const { plan } = checkImport(
    sheet([{ ...base, City: "Busan" }]),
    mapping,
    lookups,
  );
  assert.equal(plan[0].fields.city, null);
});

test("a cell or list item over 5,000 characters is INVALID_VALUE, echoed cut to 200 characters", () => {
  const long = "y".repeat(6_000);
  const errors = checkImport(
    sheet([{ ...base, Note: long, Fields: `care; ${long}` }]),
    full,
    lookups,
  ).preview.lines[0].errors;
  assert.deepEqual(
    errors.map((e) => [e.column, e.code, e.value?.length]),
    [
      ["fields", "INVALID_VALUE", 201],
      ["note", "INVALID_VALUE", 201],
    ],
  );
  // An over-long name is not also reported as missing.
  const name = checkImport(
    sheet([{ ...base, "University name": long }]),
    full,
    lookups,
  ).preview.lines[0].errors;
  assert.deepEqual(
    name.map((e) => [e.column, e.code]),
    [["universityName", "INVALID_VALUE"]],
  );
  const route = checkImport(sheet([{ ...base, Route: long }]), full, lookups)
    .preview.lines[0].errors;
  assert.deepEqual(
    route.map((e) => [e.column, e.code]),
    [["route", "INVALID_VALUE"]],
  );
});

test("a long unknown field gets no hint and costs no edit-distance work", () => {
  const started = Date.now();
  const errors = codes(sheet([{ ...base, Fields: "z".repeat(4_900) }]));
  assert.ok(Date.now() - started < 200);
  assert.deepEqual(
    errors.map((e) => [e[1], e[2], e[4]]),
    [["fields", "UNKNOWN_FIELD", null]],
  );
});

test("names: spaces are collapsed; program names merge any case (first spelling wins); university case still conflicts", () => {
  const { preview, plan } = checkImport(
    sheet([
      {
        ...base,
        "University name": "  Hanbit   University ",
        Program: "Care  Giver",
        Departments: " Elderly   Care ",
      },
      { ...base, Program: "care giver", Departments: "Nursing" },
    ]),
    full,
    lookups,
  );
  assert.equal(preview.counts.errors, 0);
  assert.equal(preview.lines.length, 1);
  assert.deepEqual(preview.lines[0].departments, [
    { name: "Elderly Care", isNew: false },
    { name: "Nursing", isNew: true },
  ]);
  assert.equal(plan[0].fields.name, "Hanbit University");
  assert.equal(plan[0].programs[0].name, "Care Giver");
  assert.deepEqual(
    codes(
      sheet([
        base,
        {
          ...base,
          "University name": "HANBIT UNIVERSITY",
          Program: "Other",
          Degree: "bachelor",
        },
      ]),
    ),
    [[3, "universityName", "CONFLICTING_FACTS", "HANBIT UNIVERSITY", null]],
  );
});

test("a department with / or , in its name stays one department and links the existing one", () => {
  const { preview } = checkImport(
    sheet([
      { ...base, Departments: "Department of Smart CAD/CAM; Trade, Logistics" },
    ]),
    full,
    { ...lookups, departments: ["Department of Smart CAD/CAM"] },
  );
  assert.deepEqual(preview.lines[0].departments, [
    { name: "Department of Smart CAD/CAM", isNew: false },
    { name: "Trade, Logistics", isNew: true },
  ]);
});

test("schema errors carry the text or the limit: an over-long name, more than 20 departments", () => {
  const errors = checkImport(
    sheet([
      {
        ...base,
        Program: "p".repeat(121),
        Departments: Array.from({ length: 21 }, (_, i) => `D${i}`).join(";"),
      },
    ]),
    full,
    lookups,
  ).preview.lines[0].errors;
  assert.deepEqual(
    errors.map((e) => [
      e.column,
      e.code,
      e.value?.length ?? null,
      e.limit ?? null,
    ]),
    [
      ["program", "INVALID_VALUE", 121, null],
      ["departments", "INVALID_VALUE", null, 20],
    ],
  );
  const name = checkImport(
    sheet([{ ...base, "University name": "u".repeat(201) }]),
    full,
    lookups,
  ).preview.lines[0].errors;
  assert.deepEqual(
    name.map((e) => [e.column, e.value?.length]),
    [["universityName", 201]],
  );
});
