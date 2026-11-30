import assert from "node:assert/strict";
import test from "node:test";
import { safeNextPath } from "./safe-next-path";

test("keeps same-origin paths with their query and hash", () => {
  assert.equal(safeNextPath("/students"), "/students");
  assert.equal(safeNextPath("/students/42?tab=plan#notes"), "/students/42?tab=plan#notes");
});

test("falls back to / for missing, external, or protocol-relative values", () => {
  for (const value of [
    null,
    "",
    "students",
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "javascript:alert(1)",
    // Dot segments collapse to a protocol-relative path after parsing.
    "/.//evil.example",
    "/..//evil.example",
    "/a/..//evil.example",
    "/%2e//evil.example",
    "/./\\evil.example",
  ]) {
    assert.equal(safeNextPath(value), "/", String(value));
  }
});
