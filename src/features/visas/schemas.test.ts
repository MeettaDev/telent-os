import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createVisaInputSchema,
  defaultLabelKey,
  updateVisaInputSchema,
} from "./schemas";

const base = { nameEn: "Bachelor's degree", nameMm: "", active: true };

test("a code is trimmed and limited to 20 letters, digits and dashes", () => {
  const ok = createVisaInputSchema.parse({ ...base, code: " D-2-1 " });
  assert.equal(ok.code, "D-2-1");
  for (const code of ["", "-D", "D 2", "D".repeat(21), "D_2"])
    assert.equal(
      createVisaInputSchema.safeParse({ ...base, code }).success,
      false,
      code,
    );
});

test("English name is required, one line and 120 characters at most; Myanmar is optional", () => {
  const ok = createVisaInputSchema.parse({
    ...base,
    code: "F-1",
    nameMm: "  ",
  });
  assert.equal(ok.nameMm, null);
  for (const nameEn of ["", "  ", "a\nb", "a".repeat(121)])
    assert.equal(
      updateVisaInputSchema.safeParse({ id: "D-2-1", ...base, nameEn }).success,
      false,
      nameEn,
    );
  assert.equal(
    updateVisaInputSchema.safeParse({ id: "D-2-1", ...base, nameMm: "a\nb" })
      .success,
    false,
  );
});

test("the default label key follows the existing convention", () => {
  assert.equal(defaultLabelKey("D-2-1"), "catalog.visas.d_2_1");
});
