import assert from "node:assert/strict";
import { describe, it } from "node:test";
import en from "@/common/i18n/dictionaries/en.json";
import my from "@/common/i18n/dictionaries/my.json";
import { closeCodes, codeMessage, profileCodes } from "./profile-codes";

describe("profile codes", () => {
  it("has plain copy for every code in both languages", () => {
    for (const dictionary of [en, my])
      for (const code of profileCodes)
        assert.notEqual(codeMessage(dictionary.profileForStudent.errors, code), dictionary.profileForStudent.errors.failed, code);
  });
  it("falls back to the generic failure for an unknown code", () => {
    assert.equal(codeMessage(en.profileForStudent.errors, "constructor"), en.profileForStudent.errors.failed);
  });
  it("closes only on the student-state codes", () => {
    assert.deepEqual([...closeCodes].sort(), ["NOT_FOUND", "NOT_SIGNED_UP", "STUDENT_DEACTIVATED"]);
    for (const code of ["BUSY", "ANSWERS_CHANGED", "INVALID", "REQUEST_REUSED", "SAVED_INVALID"])
      assert.equal(closeCodes.has(code), false, code);
  });
});
