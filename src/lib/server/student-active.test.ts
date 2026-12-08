import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { RunSql } from "./sql";

let mod: typeof import("./student-active");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./student-active");
});

const fakeRun = (answers: unknown[][]) => {
  const seen: string[] = [];
  const run: RunSql = async (query) => {
    seen.push(query.sql);
    return answers.shift() ?? [];
  };
  return { run, seen };
};

test("assertStudentActive: an active student passes, reading the row FOR SHARE", async () => {
  const { run, seen } = fakeRun([[{ deactivated: false }]]);
  await mod.assertStudentActive(run, 5);
  assert.match(seen[0], /FROM users/);
  assert.match(seen[0], /FOR SHARE/);
});

test("assertStudentActive: a missing row passes (each write keeps its own not-found answer)", async () => {
  const { run } = fakeRun([[]]);
  await mod.assertStudentActive(run, 5);
});

test("assertStudentActive: a deactivated student throws StudentDeactivatedError", async () => {
  const { run } = fakeRun([[{ deactivated: true }]]);
  await assert.rejects(mod.assertStudentActive(run, 5), mod.StudentDeactivatedError);
});

test("lockStudentThenCheck: the active journeys are locked before the users row (the delete's order)", async () => {
  const { run, seen } = fakeRun([[{ id: "j" }], [{ deactivated: false }]]);
  await mod.lockStudentThenCheck(run, 5);
  assert.match(seen[0], /FROM student_journeys/);
  // The delete's own strength (FOR UPDATE), so a later FOR UPDATE in the same write isn't an upgrade.
  assert.match(seen[0], /ORDER BY id FOR UPDATE/);
  assert.match(seen[1], /FROM users/);
  assert.match(seen[1], /FOR SHARE/);
});

test("lockStudentThenCheck with usersLock 'update': the users row is locked FOR NO KEY UPDATE", async () => {
  const { run, seen } = fakeRun([[], [{ deactivated: false }]]);
  await mod.lockStudentThenCheck(run, 5, { usersLock: "update" });
  assert.match(seen[1], /FROM users/);
  assert.match(seen[1], /FOR NO KEY UPDATE/);
});

test("refusingDeactivated maps the error to STUDENT_DEACTIVATED and rethrows anything else", async () => {
  const refused = mod.refusingDeactivated(async () => {
    throw new mod.StudentDeactivatedError();
  });
  assert.deepEqual(await refused(), { ok: false, code: "STUDENT_DEACTIVATED" });
  const failing = mod.refusingDeactivated(async () => {
    throw new Error("boom");
  });
  await assert.rejects(failing(), { message: "boom" });
  assert.equal(mod.isStudentDeactivated(new mod.StudentDeactivatedError()), true);
  assert.equal(mod.isStudentDeactivated(new Error("x")), false);
});

test("assertJourneyStudentActive: reads the journey's student FOR SHARE OF u and throws when deactivated", async () => {
  const ok = fakeRun([[{ deactivated: false }]]);
  await mod.assertJourneyStudentActive(ok.run, "j-1");
  assert.match(ok.seen[0], /JOIN users u ON u\.id = j\.student_id/);
  assert.match(ok.seen[0], /FOR SHARE OF u/);
  const closed = fakeRun([[{ deactivated: true }]]);
  await assert.rejects(mod.assertJourneyStudentActive(closed.run, "j-1"), mod.StudentDeactivatedError);
});

test("retryOnceOnDeadlock: a 40P01 victim reruns once; a second deadlock or any other error throws", async () => {
  const deadlock = { meta: { driverAdapterError: { cause: { originalCode: "40P01" } } } };
  let calls = 0;
  assert.equal(
    await mod.retryOnceOnDeadlock(async () => {
      calls += 1;
      if (calls === 1) throw deadlock;
      return "ok";
    }),
    "ok",
  );
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(
    mod.retryOnceOnDeadlock(async () => {
      calls += 1;
      throw deadlock;
    }),
  );
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(
    mod.retryOnceOnDeadlock(async () => {
      calls += 1;
      throw new Error("boom");
    }),
    { message: "boom" },
  );
  assert.equal(calls, 1);
});
