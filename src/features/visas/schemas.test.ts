import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createVisaInputSchema,
  defaultLabelKey,
  updateVisaInputSchema,
} from "./schemas";

test("a code is trimmed and limited to 20 letters, digits and dashes", () => {
  const ok = createVisaInputSchema.parse({
    code: " D-2-1 ",
    labelKey: "catalog.visas.d_2_1",
    active: true,
  });
  assert.equal(ok.code, "D-2-1");
  for (const code of ["", "-D", "D 2", "D".repeat(21), "D_2"])
    assert.equal(
      createVisaInputSchema.safeParse({ code, labelKey: "k", active: true })
        .success,
      false,
      code,
    );
});

test("a label key needs letters, digits, dots, dashes or underscores", () => {
  assert.equal(
    updateVisaInputSchema.safeParse({
      id: "D-2-1",
      labelKey: "a b",
      active: true,
    }).success,
    false,
  );
  assert.equal(
    updateVisaInputSchema.safeParse({ id: "D-2-1", labelKey: "", active: true })
      .success,
    false,
  );
});

test("the default label key follows the existing convention", () => {
  assert.equal(defaultLabelKey("D-2-1"), "catalog.visas.d_2_1");
});
