import assert from "node:assert/strict";
import { test } from "node:test";
import { testEnv } from "./auth-test-utils";

// GET /api/topik-sessions. The actions are tested in src/features/topik-calendar/actions.test.ts,
// the SQL store in topik-sessions.db.test.ts.

Object.assign(process.env, testEnv);

test("GET response: 401 without staff, no-store, ?retired=1 includes retired rows", async () => {
  const { topikSessionsResponse } = await import("./topik-sessions");
  let asked: boolean | null = null;
  const list = async (includeRetired: boolean) => {
    asked = includeRetired;
    return [];
  };
  const denied = await topikSessionsResponse(new URLSearchParams(), { getStaff: async () => null, list });
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("Cache-Control"), "no-store");
  assert.equal(asked, null);

  const ok = await topikSessionsResponse(new URLSearchParams(), { getStaff: async () => ({ userId: 1 }), list });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await ok.json(), { rows: [] });
  assert.equal(asked, false);

  await topikSessionsResponse(new URLSearchParams("retired=1"), { getStaff: async () => ({ userId: 1 }), list });
  assert.equal(asked, true);
});

// --- update on the transact seam ------------------------------------------------------------------

type Sql = { sql: string };
/** A fake transaction recording each statement; `answer` gives each statement's rows. */
async function updateWith(answer: (text: string) => unknown[]) {
  const { sqlTopikSessionStore } = await import("./topik-sessions");
  const seen: string[] = [];
  const run = async (query: Sql) => {
    seen.push(query.sql);
    return answer(query.sql);
  };
  const store = sqlTopikSessionStore(run, (fn) => fn(run));
  const code = await store.update({
    id: "3f0c9a52-6a51-4c3e-9b1e-2a8d0f7c1e44",
    expectedVersion: 1,
    fields: { label: null, registrationClosesOn: null, testDate: "2099-01-10", scoreReleaseOn: "2099-02-10" },
    userId: 1,
  });
  return { code, seen };
}

test("update locks the row in a statement that reads no step_records, then checks ever-chosen in a later one", async () => {
  const { code, seen } = await updateWith((text) =>
    /FOR UPDATE/.test(text) ? [{ version: 1 }] : /step_records/.test(text) ? [{ chosen: true }] : [],
  );
  assert.equal(code, "DATES_LOCKED");
  const lock = seen.findIndex((text) => /FOR UPDATE/.test(text));
  const chosen = seen.findIndex((text) => /step_records/.test(text));
  assert.ok(lock >= 0 && chosen > lock, "ever-chosen is read after the lock");
  assert.doesNotMatch(seen[lock], /step_records/);
  assert.equal(seen.some((text) => /UPDATE topik_sessions/.test(text)), false);
});

test("update order: NOT_FOUND, then DATES_LOCKED before STALE_VERSION", async () => {
  assert.equal((await updateWith((text) => (/step_records/.test(text) ? [{ chosen: true }] : []))).code, "NOT_FOUND");
  const stale = (chosen: boolean) => (text: string) =>
    /FOR UPDATE/.test(text) ? [{ version: 5 }] : /step_records/.test(text) ? [{ chosen }] : [];
  assert.equal((await updateWith(stale(true))).code, "DATES_LOCKED");
  assert.equal((await updateWith(stale(false))).code, "STALE_VERSION");
});

test("a lock timeout (55P03, plain or through the Prisma adapter) → STALE_VERSION", async () => {
  for (const error of [
    { code: "55P03" },
    { code: "P2010", meta: { driverAdapterError: { cause: { originalCode: "55P03" } } } },
  ]) {
    const { code } = await updateWith((text) => {
      if (/FOR UPDATE/.test(text)) throw error;
      return [];
    });
    assert.equal(code, "STALE_VERSION");
  }
});
