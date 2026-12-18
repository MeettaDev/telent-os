// 39.1 (L8): the one parser of a copied paper's own What we check (review read and decision).
import assert from "node:assert/strict";
import { test } from "node:test";
import { paperChecksOf } from "./review";

test("paperChecksOf: a valid list, string labels as English, empty Myanmar shown as English", () => {
  assert.deepEqual(
    paperChecksOf({
      preparationChecks: [
        { id: "check-1", label: { en: "Stamp", mm: "" } },
        { id: "check-2", label: "Dated" },
        { id: "check-3", label: { en: "Signed", mm: "လက်မှတ်" } },
      ],
    }),
    [
      { id: "check-1", label: { en: "Stamp", mm: "Stamp" } },
      { id: "check-2", label: { en: "Dated", mm: "Dated" } },
      { id: "check-3", label: { en: "Signed", mm: "လက်မှတ်" } },
    ],
  );
});

test("paperChecksOf: no list is []", () => {
  for (const config of [null, undefined, {}, { preparationChecks: null }, { preparationChecks: [] }])
    assert.deepEqual(paperChecksOf(config), [], JSON.stringify(config));
});

test("paperChecksOf: an unreadable list is null (fail closed)", () => {
  for (const preparationChecks of [[{ id: 5 }], "check-1", [{ label: "x" }], [{ id: "check-1" }], [{ id: "", label: "x" }]])
    assert.equal(paperChecksOf({ preparationChecks }), null, JSON.stringify(preparationChecks));
});
