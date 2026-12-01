import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";
import type { BlockStore } from "./consultation-blocks";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let getStaff: () => Promise<{ userId: number } | null>;
let mod: typeof import("./consultation-blocks");
let calls: unknown[][];
let inserted: boolean;
let removed: boolean;
let insertError: unknown;

const ID = "6f1c2d3e-4a5b-4c6d-8e7f-8091a2b3c4d5";

const store: BlockStore = {
  async insert(range) {
    calls.push(["insert", range]);
    if (insertError) throw insertError;
    return inserted;
  },
  async remove(blockId, userId) {
    calls.push(["remove", blockId, userId]);
    return removed;
  },
};

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  calls = [];
  inserted = true;
  removed = true;
  insertError = undefined;
  mod = await import("./consultation-blocks");
  const { createStaffGuards } = await import("./staff");
  ({ getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers: requestHeaders }),
  ));
  await insertUser(t.auth, {
    email: "admin@meetta.test",
    role: "admin",
    password: "correct-horse",
  });
});

async function signInAs(email: string) {
  requestHeaders = await signIn(t.auth, email, "correct-horse");
}
const actions = () => mod.createBlockActions({ getStaff, store });
const staffId = async () => (await getStaff())?.userId;

test("signed out, or a student session: FORBIDDEN, before any read or write", async () => {
  for (const student of [false, true]) {
    if (student) {
      await signInAs("admin@meetta.test");
      const user = t.store.user.find((u) => u.email === "admin@meetta.test");
      assert.ok(user);
      user.role = "student";
    }
    const a = actions();
    assert.deepEqual(await a.createBlock({ kind: "day", date: "2026-12-12" }), {
      ok: false,
      code: "FORBIDDEN",
    });
    assert.deepEqual(await a.removeBlock({ blockId: ID }), {
      ok: false,
      code: "FORBIDDEN",
    });
  }
  assert.deepEqual(calls, []);
});

test("bad input: INVALID, no write", async () => {
  await signInAs("admin@meetta.test");
  const a = actions();
  for (const input of [
    undefined,
    {},
    { kind: "week", date: "2026-12-12" },
    { kind: "day", date: "2026-12-12", extra: 1 },
    { kind: "day", date: "2026-13-01" },
    { kind: "day", date: "1999-12-31" },
    { kind: "day", date: "2101-01-01" },
    { kind: "slot", date: "2026-12-12", hour: 8 },
    { kind: "slot", date: "2026-12-12", hour: 21 },
    { kind: "slot", date: "2026-12-12", hour: 9.5 },
    { kind: "slot", date: "2026-12-12" },
    { kind: "range", from: "2026-12-18", to: "2026-12-12" },
    // 367 whole days
    { kind: "range", from: "2027-01-01", to: "2028-01-02" },
    { kind: "day", date: "2026-12-12", note: "x".repeat(501) },
    { kind: "day", date: "2026-12-12", note: 5 },
  ])
    assert.deepEqual(await a.createBlock(input), {
      ok: false,
      code: "INVALID",
    });
  for (const input of [undefined, {}, { blockId: "b1" }, { blockId: ID, x: 1 }])
    assert.deepEqual(await a.removeBlock(input), {
      ok: false,
      code: "INVALID",
    });
  assert.deepEqual(calls, []);
});

test("createBlock: Yangon wall-clock bounds per kind, created_by from the session, note normalised", async () => {
  await signInAs("admin@meetta.test");
  const userId = await staffId();
  const a = actions();
  await a.createBlock({ kind: "slot", date: "2026-12-12", hour: 20 });
  await a.createBlock({ kind: "day", date: "2026-12-12", note: "  " });
  await a.createBlock({
    kind: "range",
    from: "2026-12-12",
    to: "2026-12-18",
    note: "  Office closed ",
  });
  // 366 whole days is the limit
  await a.createBlock({ kind: "range", from: "2028-01-01", to: "2028-12-31" });
  assert.deepEqual(calls, [
    [
      "insert",
      {
        from: "2026-12-12",
        fromHour: 20,
        to: "2026-12-12",
        toHour: 21,
        note: null,
        userId,
      },
    ],
    [
      "insert",
      {
        from: "2026-12-12",
        fromHour: 0,
        to: "2026-12-12",
        toHour: 24,
        note: null,
        userId,
      },
    ],
    [
      "insert",
      {
        from: "2026-12-12",
        fromHour: 0,
        to: "2026-12-18",
        toHour: 24,
        note: "Office closed",
        userId,
      },
    ],
    [
      "insert",
      {
        from: "2028-01-01",
        fromHour: 0,
        to: "2028-12-31",
        toHour: 24,
        note: null,
        userId,
      },
    ],
  ]);
});

test("createBlock returns ok only (callers refetch)", async () => {
  await signInAs("admin@meetta.test");
  assert.deepEqual(
    await actions().createBlock({ kind: "day", date: "2026-12-12" }),
    { ok: true },
  );
});

test("createBlock: a block that already ended (no row inserted) is INVALID", async () => {
  await signInAs("admin@meetta.test");
  inserted = false;
  assert.deepEqual(
    await actions().createBlock({ kind: "day", date: "2020-01-01" }),
    { ok: false, code: "INVALID" },
  );
});

test("createBlock: a Postgres CHECK violation is INVALID; other errors throw", async () => {
  await signInAs("admin@meetta.test");
  insertError = Object.assign(new Error("check"), { code: "23514" });
  assert.deepEqual(
    await actions().createBlock({ kind: "day", date: "2026-12-12" }),
    { ok: false, code: "INVALID" },
  );
  insertError = new Error("connection lost");
  await assert.rejects(
    actions().createBlock({ kind: "day", date: "2026-12-12" }),
    /connection lost/,
  );
});

test("removeBlock: soft delete as the session staff; missing or already removed is NOT_FOUND", async () => {
  await signInAs("admin@meetta.test");
  const userId = await staffId();
  assert.deepEqual(await actions().removeBlock({ blockId: ID }), { ok: true });
  assert.deepEqual(calls, [["remove", ID, userId]]);
  removed = false;
  assert.deepEqual(await actions().removeBlock({ blockId: ID }), {
    ok: false,
    code: "NOT_FOUND",
  });
});
