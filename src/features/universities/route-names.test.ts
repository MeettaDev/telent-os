import assert from "node:assert/strict";
import test from "node:test";
import { buildRouteNames } from "./route-names";

const dict = { care: "Caregiver college", root: "Root" };
const rows = [
  { id: "care", nameEn: "Care EN", nameMm: "Care MM", active: true },
  { id: "root", nameEn: "Root EN", nameMm: null },
  { id: "new_one", nameEn: "New one", nameMm: "  " },
  { id: "bare", nameEn: null, nameMm: null },
];

test("English shows the stored English name, else the dictionary", () => {
  const names = buildRouteNames(rows, dict, "en");
  assert.equal(names.care, "Care EN");
  assert.equal(names.new_one, "New one");
  assert.equal(names.bare, undefined);
});

test("Myanmar shows the stored Myanmar name, else the English one", () => {
  const names = buildRouteNames(rows, dict, "my");
  assert.equal(names.care, "Care MM");
  assert.equal(names.root, "Root EN");
  assert.equal(names.new_one, "New one");
});

test("a route with no stored name keeps its dictionary name", () => {
  const names = buildRouteNames([{ id: "care", nameEn: null, nameMm: null }], dict, "my");
  assert.equal(names.care, "Caregiver college");
  assert.equal(names.root, "Root");
});

test("before the names load the dictionary shows", () => {
  assert.deepEqual(buildRouteNames([], dict, "en"), dict);
});
