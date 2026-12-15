import assert from "node:assert/strict";
import { test } from "node:test";
import { errorCodeToken, isCheckViolation, isDeadlock, isLockTimeout, isUniqueViolation } from "./pg-errors";

test("isUniqueViolation recognises the Prisma adapter and driver shapes only", () => {
  const known = Object.assign(new Error("dup"), { code: "P2002" });
  const raw = Object.assign(new Error("Raw query failed"), {
    code: "P2010",
    meta: {
      driverAdapterError: { cause: { kind: "UniqueConstraintViolation" } },
    },
  });
  const rawCode = Object.assign(new Error("Raw query failed"), {
    code: "P2010",
    meta: { driverAdapterError: { cause: { originalCode: "23505" } } },
  });
  const pg = Object.assign(new Error("duplicate key"), { code: "23505" });
  for (const error of [known, raw, rawCode, pg])
    assert.equal(isUniqueViolation(error), true);
  const fk = Object.assign(new Error("fk"), {
    code: "P2010",
    meta: { driverAdapterError: { cause: { originalCode: "23503" } } },
  });
  for (const error of [fk, new Error("x"), null, "23505"])
    assert.equal(isUniqueViolation(error), false);
});

test("isCheckViolation recognises a CHECK failure from the adapter or driver only", () => {
  const adapter = Object.assign(new Error("Raw query failed"), {
    code: "P2010",
    meta: {
      driverAdapterError: {
        cause: { kind: "postgres", originalCode: "23514" },
      },
    },
  });
  const pg = Object.assign(new Error("check"), { code: "23514" });
  for (const error of [adapter, pg])
    assert.equal(isCheckViolation(error), true);
  const unique = Object.assign(new Error("dup"), { code: "23505" });
  for (const error of [unique, new Error("x"), null, "23514"])
    assert.equal(isCheckViolation(error), false);
});

test("isDeadlock recognises 40P01 from the adapter or driver only", () => {
  const adapter = Object.assign(new Error("Raw query failed"), {
    code: "P2010",
    meta: { driverAdapterError: { cause: { originalCode: "40P01" } } },
  });
  const pg = Object.assign(new Error("deadlock detected"), { code: "40P01" });
  for (const error of [adapter, pg]) assert.equal(isDeadlock(error), true);
  const timeout = Object.assign(new Error("lock timeout"), { code: "55P03" });
  for (const error of [timeout, new Error("x"), null, "40P01"]) assert.equal(isDeadlock(error), false);
});

test("isLockTimeout recognises 55P03 from the adapter or driver only", () => {
  const adapter = Object.assign(new Error("Raw query failed"), {
    code: "P2010",
    meta: { driverAdapterError: { cause: { originalCode: "55P03" } } },
  });
  const pg = Object.assign(new Error("lock timeout"), { code: "55P03" });
  for (const error of [adapter, pg]) assert.equal(isLockTimeout(error), true);
  const deadlock = Object.assign(new Error("deadlock detected"), { code: "40P01" });
  for (const error of [deadlock, new Error("x"), null, "55P03"]) assert.equal(isLockTimeout(error), false);
});

test("errorCodeToken: the error's code as a log token, never its message; '-' without a usable code", () => {
  assert.equal(errorCodeToken(Object.assign(new Error("secret value"), { code: "P2010" })), "P2010");
  assert.equal(errorCodeToken(Object.assign(new Error("x"), { code: "has space" })), "-");
  assert.equal(errorCodeToken(Object.assign(new Error("x"), { code: 4 })), "-");
  assert.equal(errorCodeToken(null), "-");
});

test("txConflict: deactivated → READ_ONLY; lock timeout, deadlock, raised → STALE; unique → REQUEST_REUSED; else null", async () => {
  const { txConflict } = await import("./pg-errors");
  const { StudentDeactivatedError } = await import("./student-deactivated");
  const cause = (originalCode: string) => ({ meta: { driverAdapterError: { cause: { originalCode } } } });
  assert.equal(txConflict(new StudentDeactivatedError()), "READ_ONLY");
  for (const code of ["55P03", "40P01", "P0001"]) {
    assert.equal(txConflict({ code }), "STALE", code);
    assert.equal(txConflict(cause(code)), "STALE", code);
  }
  assert.equal(txConflict({ code: "P2002" }), "REQUEST_REUSED");
  assert.equal(txConflict(new Error("other")), null);
});
