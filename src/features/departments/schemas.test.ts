import assert from "node:assert/strict";
import test from "node:test";
import {
  checkDepartmentName,
  departmentListHref,
  parseDepartmentParams,
} from "./schemas";

test("a name is trimmed and checked", () => {
  assert.deepEqual(checkDepartmentName("  Nursing "), {
    ok: true,
    name: "Nursing",
  });
  assert.deepEqual(checkDepartmentName("   "), {
    ok: false,
    error: "required",
  });
  assert.deepEqual(checkDepartmentName("a\nb"), {
    ok: false,
    error: "lineBreak",
  });
  assert.deepEqual(checkDepartmentName("a".repeat(161)), {
    ok: false,
    error: "tooLong",
  });
  assert.equal(checkDepartmentName("a".repeat(160)).ok, true);
  assert.equal(checkDepartmentName("a\u200Bb").ok, false); // zero-width space (Cf)
  assert.equal(checkDepartmentName("a\u200Cb").ok, true); // joiners are allowed
  assert.equal(checkDepartmentName("a\u2028b").ok, false);
});

test("table state falls back to defaults and round-trips through the URL", () => {
  assert.deepEqual(
    parseDepartmentParams([
      ["page", "0"],
      ["pageSize", "7"],
    ]),
    {
      page: 1,
      pageSize: 5,
      q: "",
    },
  );
  const state = { page: 2, pageSize: 25 as const, q: "nurs" };
  assert.equal(
    departmentListHref("/departments", state),
    "/departments?page=2&pageSize=25&q=nurs",
  );
  assert.equal(
    departmentListHref("/departments", { page: 1, pageSize: 5, q: "" }),
    "/departments",
  );
  assert.deepEqual(
    parseDepartmentParams(new URLSearchParams("page=2&pageSize=25&q=nurs")),
    state,
  );
});
