import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppliesFilter } from "./schemas";
import { usedInText } from "./used-in";

const s = {
  usedAll: "All students",
  usedNone: "No items",
  usedMore: "+{count}",
};
const none: AppliesFilter = {
  route: null,
  visa: null,
  university: null,
  program: null,
};
const route = (id: string): AppliesFilter => ({
  ...none,
  route: { id, found: true },
});
const visa = (code: string): AppliesFilter => ({
  ...none,
  visa: { id: code, code, found: true },
});
const routes = { a: "Route A", b: "Route B" };

test("no items reads No items", () => {
  assert.equal(usedInText([], routes, s), "No items");
});

test("an item for everyone reads All students", () => {
  assert.equal(
    usedInText([{ applies: [] }, { applies: [route("a")] }], routes, s),
    "All students",
  );
});

test("two names have no +N; routes come before visas", () => {
  assert.equal(
    usedInText([{ applies: [visa("D-4"), route("a")] }], routes, s),
    "Route A · D-4",
  );
});

test("more than two names show +N", () => {
  const items = [
    { applies: [route("a"), route("b"), visa("D-4"), visa("D-2")] },
  ];
  assert.equal(usedInText(items, routes, s), "Route A · Route B +2");
});
