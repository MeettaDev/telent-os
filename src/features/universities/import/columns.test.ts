import assert from "node:assert/strict";
import { test } from "node:test";
import {
  IMPORT_COLUMNS,
  checkMapping,
  guessColumn,
  guessMapping,
  normalizeHeader,
} from "./columns";

test("the column list has the doc's 24 headers in order, with unique keys", () => {
  assert.deepEqual(
    IMPORT_COLUMNS.map((column) => column.header),
    [
      "University name",
      "Korean name",
      "City",
      "Region",
      "Ownership",
      "Regional visa",
      "Program",
      "Route",
      "Visa",
      "Degree",
      "Departments",
      "Fields",
      "TOPIK requirement",
      "Min TOPIK",
      "Bank proof (KRW)",
      "Tuition (KRW)",
      "Application fee (KRW)",
      "Deadline",
      "Rounds",
      "Selection",
      "Length",
      "Seats",
      "Source",
      "Note",
    ],
  );
  const keys = IMPORT_COLUMNS.map((column) => column.key);
  assert.equal(new Set(keys).size, keys.length);
});

test("normalizeHeader ignores case, spaces and punctuation, keeps Korean", () => {
  assert.equal(normalizeHeader("  Bank proof (KRW) "), "bankproofkrw");
  assert.equal(normalizeHeader("UNIVERSITY_NAME"), "universityname");
  assert.equal(normalizeHeader("대학명"), "대학명");
});

test("guessColumn matches headers and aliases; numbered list columns map to the list", () => {
  assert.equal(guessColumn("university name"), "universityName");
  assert.equal(guessColumn("University"), "universityName");
  assert.equal(guessColumn("Korean Name"), "nameKo");
  assert.equal(guessColumn("bank-proof"), "bankProofKrw");
  assert.equal(guessColumn("Dept 1"), "departments");
  assert.equal(guessColumn("Department 2"), "departments");
  assert.equal(guessColumn("Field2"), "fields");
  assert.equal(guessColumn("Min TOPIK"), "minTopik");
  assert.equal(guessColumn("Notes"), "note");
  assert.equal(guessColumn("Something else"), null);
  // A number only strips for list columns: "Route 2" is not a route column.
  assert.equal(guessColumn("Route 2"), null);
});

test("guessMapping maps each single column once; repeats become Ignore", () => {
  assert.deepEqual(guessMapping(["Name", "University", "Dept 1", "Dept 2"]), [
    "universityName",
    null,
    "departments",
    "departments",
  ]);
});

test("checkMapping: University name and Region must be mapped, singles once, length must match", () => {
  assert.deepEqual(checkMapping(["universityName", "region", null], 3), {
    ok: true,
    mapping: ["universityName", "region", null],
  });
  assert.deepEqual(checkMapping(["universityName", null], 2), {
    ok: false,
    error: "MAPPING_MISSING_REQUIRED",
    missing: ["region"],
  });
  assert.deepEqual(
    checkMapping(["universityName", "region", "city", "city"], 4),
    {
      ok: false,
      error: "MAPPING_INVALID",
    },
  );
  assert.deepEqual(checkMapping(["universityName", "region"], 3), {
    ok: false,
    error: "MAPPING_INVALID",
  });
  assert.deepEqual(checkMapping(["universityName", "region", "nope"], 3), {
    ok: false,
    error: "MAPPING_INVALID",
  });
  assert.deepEqual(
    checkMapping(["universityName", "region", "fields", "fields"], 4).ok,
    true,
  );
});
