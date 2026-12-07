import assert from "node:assert/strict";
import { test } from "node:test";
import en from "@/common/i18n/dictionaries/en.json";
import my from "@/common/i18n/dictionaries/my.json";
import { areaDictionaries, dictionaries } from "@/common/i18n/dictionaries";

type Json = string | number | boolean | null | readonly Json[] | Tree;
type Tree = { [key: string]: Json };
const isTree = (value: Json): value is Tree =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function shape(tree: Tree, path = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    isTree(value) ? shape(value, `${path}${key}.`) : [`${path}${key}`],
  );
}

test("each area file has the same keys in English and Myanmar", () => {
  areaDictionaries.en.forEach((area, index) =>
    assert.deepEqual(shape(area).sort(), shape(areaDictionaries.my[index]).sort()),
  );
});

test("no key is defined in two files, and the merge keeps all of them", () => {
  for (const [lang, base] of [["en", en], ["my", my]] as const) {
    const seen = new Set(shape(base));
    for (const area of areaDictionaries[lang])
      for (const key of shape(area)) {
        assert.ok(!seen.has(key), `${lang}: ${key} is defined twice`);
        seen.add(key);
      }
    assert.equal(shape(dictionaries[lang]).length, seen.size);
  }
});
