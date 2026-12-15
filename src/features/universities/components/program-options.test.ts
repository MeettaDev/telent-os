import assert from "node:assert/strict";
import test from "node:test";
import { programOptions } from "./program-options";

const nursing = { id: "n", nameEn: "Nursing", nameMm: null };
const type = (id: string, active = true) => ({
  id,
  nameEn: id.toUpperCase(),
  nameMm: id === "b" ? "ဘ" : null,
  active,
});
const route = (program: { id: string; nameEn: string; nameMm: string | null } | null) => ({ program });

test("offers active programs that a route has, and none when a route has no program", () => {
  const options = programOptions(
    [route(type("a")), route(null)],
    [type("a"), type("b"), type("c", false)],
    "",
    "en",
    "No program",
  );
  assert.deepEqual(options, [
    { value: "a", label: "A" },
    { value: "none", label: "No program" },
  ]);
});

test("keeps the current program when inactive, named from the routes", () => {
  const options = programOptions(
    [route(nursing)],
    [{ ...type("n", false), nameEn: "Nursing" }],
    "n",
    "en",
    "None",
  );
  assert.deepEqual(options, [{ value: "n", label: "Nursing" }]);
});

test("names a program in Myanmar when set", () => {
  const options = programOptions(
    [route(type("b"))],
    [type("b")],
    "b",
    "my",
    "-",
  );
  assert.deepEqual(options, [{ value: "b", label: "ဘ" }]);
});
