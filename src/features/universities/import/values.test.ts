import assert from "node:assert/strict";
import { test } from "node:test";
import {
  escapeFormula,
  listItems,
  matchField,
  normalizeName,
  unescapeFormula,
} from "./values";

test("listItems splits text on new line and ; only; JSON array items are kept whole", () => {
  assert.deepEqual(listItems("Elderly Care; Social Welfare"), [
    "Elderly Care",
    "Social Welfare",
  ]);
  assert.deepEqual(listItems("a\nb\r\nc;;"), ["a", "b", "c"]);
  assert.deepEqual(listItems("Department of Smart CAD/CAM; Trade, Logistics"), [
    "Department of Smart CAD/CAM",
    "Trade, Logistics",
  ]);
  assert.deepEqual(listItems(["x; y", " z "]), ["x; y", "z"]);
  assert.deepEqual(listItems(""), []);
});

test("normalizeName trims and collapses inner whitespace", () => {
  assert.equal(normalizeName("  Hanbit   University\t "), "Hanbit University");
});

test("matchField takes a code or an English label (or part of one), any case", () => {
  assert.deepEqual(matchField("nurse"), { code: "nurse" });
  assert.deepEqual(matchField("NURSE"), { code: "nurse" });
  assert.deepEqual(matchField("Nursing"), { code: "nurse" });
  assert.deepEqual(matchField("nursing · health"), { code: "nurse" });
  assert.deepEqual(matchField("Caregiving"), { code: "care" });
  assert.deepEqual(matchField("Tourism"), { code: "tour" });
});

test("matchField: unknown values get a did-you-mean hint when one is close; 'any' is not a program field", () => {
  assert.deepEqual(matchField("nursng"), { code: null, hint: "nurse" });
  assert.deepEqual(matchField("Shipbuildng"), { code: null, hint: "ship" });
  assert.deepEqual(matchField("astronomy"), { code: null });
  assert.deepEqual(matchField("any"), { code: null });
});

test("escapeFormula prefixes text a spreadsheet would run", () => {
  for (const text of ["=1+1", "+82", "-x", "@sum", "\tx", "\rx"])
    assert.equal(escapeFormula(text), `'${text}`);
  assert.equal(escapeFormula("Hanbit"), "Hanbit");
  assert.equal(escapeFormula(""), "");
});

test("unescapeFormula undoes escapeFormula and leaves other text alone", () => {
  for (const text of [
    "=1+1",
    "+82",
    "-x",
    "@sum",
    "\tx",
    "\rx",
    "-",
    "'x",
    "it's",
    "'",
  ])
    assert.equal(unescapeFormula(escapeFormula(text)), text);
  assert.equal(unescapeFormula("'hello"), "'hello");
});
