import assert from "node:assert/strict";
import test from "node:test";
import { isExistingDepartment, matchDepartments } from "./department-match";

const names = [
  "Computer Science",
  "Nursing",
  "Social Welfare",
  "Computer Engineering",
];

test("matches case-insensitively and splits around the match", () => {
  assert.deepEqual(matchDepartments(names, "PUTER", [], 8)[0], {
    name: "Computer Science",
    before: "Com",
    match: "puter",
    after: " Science",
  });
});

test("leaves out chosen names and caps the list", () => {
  assert.deepEqual(
    matchDepartments(names, "comp", ["computer science"]).map((m) => m.name),
    ["Computer Engineering"],
  );
  assert.equal(matchDepartments(names, "e", [], 2).length, 2);
  assert.deepEqual(matchDepartments(names, "  ", []), []);
});

test("isExistingDepartment ignores case and outer spaces", () => {
  assert.equal(isExistingDepartment(names, " nursing "), true);
  assert.equal(isExistingDepartment(names, "Nurs"), false);
});
