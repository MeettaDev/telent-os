import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "@/lib/server/auth-test-utils";
import type { EmployerWriter } from "@/lib/server/employers";
import type { EmployerInput } from "./schemas";

// The 21.1 action logic (createEmployerActions in src/lib/server/employers.ts) with a fake writer:
// staff check first, zod before any write, writer codes mapped to the contract, one log line per
// write. The SQL is covered in employers.test.ts and by the rolled-back Neon probe (history.md).

let employers: typeof import("@/lib/server/employers");
before(async () => {
  Object.assign(process.env, testEnv);
  employers = await import("@/lib/server/employers");
});

const input: EmployerInput = {
  companyName: "Hanil  Machinery",
  field: "Machinery",
  region: "Gyeongnam",
  jobs: ["Welder"],
  departmentIds: ["upd-1"],
  routes: ["e7m"],
  partnerStatus: "agreement",
  checkedBy: 7,
  checkedOn: "2026-12-01",
  showOnWebsite: false,
  websiteLine: "",
};

type Call = { kind: string; arg: unknown };
let calls: Call[];
let logged: string[];
let reply: Awaited<ReturnType<EmployerWriter["create"]>>;
let staff: { userId: number } | null;

const writer: EmployerWriter = {
  async create(arg) {
    calls.push({ kind: "create", arg });
    return reply;
  },
  async update(arg) {
    calls.push({ kind: "update", arg });
    return reply;
  },
  async setRetired(arg) {
    calls.push({ kind: "setRetired", arg });
    return reply;
  },
};

class Redirect extends Error {}
const actions = () =>
  employers.createEmployerActions({
    requireStaff: async () => {
      if (!staff) throw new Redirect("NEXT_REDIRECT /login");
      return staff;
    },
    writer,
    log: (line) => logged.push(line),
  });

beforeEach(() => {
  calls = [];
  logged = [];
  reply = { id: "12", version: 1 };
  staff = { userId: 5 };
});

test("no staff session: every action refuses before validating or writing", async () => {
  staff = null;
  const a = actions();
  await assert.rejects(a.createEmployer(input), Redirect);
  await assert.rejects(
    a.updateEmployer({ ...input, id: "1", version: 1 }),
    Redirect,
  );
  await assert.rejects(a.retireEmployer({ id: "1", version: 1 }), Redirect);
  await assert.rejects(a.restoreEmployer({ id: "1", version: 1 }), Redirect);
  assert.deepEqual(calls, []);
});

test("create: cleaned values go to the writer with the session user, logged", async () => {
  const result = await actions().createEmployer(input);
  assert.deepEqual(result, { ok: true, id: "12", version: 1 });
  assert.equal(calls.length, 1);
  const arg = calls[0].arg as {
    userId: number;
    values: { companyName: string };
  };
  assert.equal(arg.userId, 5);
  assert.equal(arg.values.companyName, "Hanil Machinery");
  assert.deepEqual(logged, [
    "employers.create actor=5 employer=12 version=1 website=off",
  ]);
});

test("invalid input: INVALID with employers.errors keys per field, nothing written", async () => {
  const result = await actions().createEmployer({
    ...input,
    companyName: " ",
    routes: [],
    checkedOn: "2999-01-01",
  });
  assert.deepEqual(result, {
    ok: false,
    code: "INVALID",
    fieldErrors: {
      companyName: "required",
      routes: "noRoute",
      checkedOn: "futureDate",
    },
  });
  assert.deepEqual(calls, []);
  // A client can send anything: a non-object is INVALID, not a crash.
  assert.deepEqual(
    await actions().createEmployer(null as unknown as EmployerInput),
    { ok: false, code: "INVALID", fieldErrors: {} },
  );
  assert.equal(
    (await actions().retireEmployer({ id: "abc", version: 1 })).ok,
    false,
  );
  assert.deepEqual(calls, []);
});

test("writer codes map to the contract; duplicate and checker carry their field", async () => {
  const a = actions();
  reply = "DUPLICATE_NAME";
  assert.deepEqual(await a.createEmployer(input), {
    ok: false,
    code: "DUPLICATE_NAME",
    fieldErrors: { companyName: "DUPLICATE_NAME" },
  });
  reply = "INACTIVE_CHECKER";
  assert.deepEqual(await a.updateEmployer({ ...input, id: "3", version: 2 }), {
    ok: false,
    code: "INACTIVE_CHECKER",
    fieldErrors: { checkedBy: "inactiveChecker" },
  });
  for (const code of [
    "STALE_VERSION",
    "RETIRED",
    "NOT_FOUND",
    "INVALID",
  ] as const) {
    reply = code;
    assert.deepEqual(await a.retireEmployer({ id: "3", version: 2 }), {
      ok: false,
      code,
    });
  }
  assert.deepEqual(logged, []);
});

test("update, retire and restore pass id as bigint and the loaded version", async () => {
  const a = actions();
  reply = { id: "3", version: 3 };
  assert.deepEqual(await a.updateEmployer({ ...input, id: "3", version: 2 }), {
    ok: true,
    id: "3",
    version: 3,
  });
  await a.retireEmployer({ id: "3", version: 3 });
  await a.restoreEmployer({ id: "3", version: 4 });
  assert.deepEqual(
    calls.map((c) => c.kind),
    ["update", "setRetired", "setRetired"],
  );
  const update = calls[0].arg as { id: bigint; version: number };
  assert.equal(update.id, BigInt(3));
  assert.equal(update.version, 2);
  assert.deepEqual(
    calls.slice(1).map((c) => (c.arg as { retired: boolean }).retired),
    [true, false],
  );
  assert.deepEqual(logged, [
    "employers.update actor=5 employer=3 version=3 website=off",
    "employers.retire actor=5 employer=3 version=3 website=off",
    "employers.restore actor=5 employer=3 version=3 website=off",
  ]);
});

// ---- 37.1 Show on website ----

test("create and update log website=on|off with actor and id, never the company or the line", async () => {
  const a = actions();
  await a.createEmployer({
    ...input,
    showOnWebsite: true,
    websiteLine: "Secret partner line",
  });
  reply = { id: "3", version: 3 };
  await a.updateEmployer({ ...input, id: "3", version: 2, websiteLine: "x" });
  assert.deepEqual(logged, [
    "employers.create actor=5 employer=12 version=1 website=on",
    "employers.update actor=5 employer=3 version=3 website=off",
  ]);
  const values = (calls[0].arg as { values: Record<string, unknown> }).values;
  assert.equal(values.showOnWebsite, true);
  assert.equal(values.websiteLine, "Secret partner line");
  // An unticked line is kept as a draft.
  assert.equal(
    (calls[1].arg as { values: Record<string, unknown> }).values.websiteLine,
    "x",
  );
});

test("ticked with no line: INVALID on websiteLine before any write", async () => {
  assert.deepEqual(
    await actions().createEmployer({ ...input, showOnWebsite: true }),
    {
      ok: false,
      code: "INVALID",
      fieldErrors: { websiteLine: "websiteLineRequired" },
    },
  );
  assert.deepEqual(calls, []);
});

test("the database website CHECKs come back as websiteLine field errors", async () => {
  const a = actions();
  reply = "WEBSITE_LINE_REQUIRED";
  assert.deepEqual(await a.createEmployer(input), {
    ok: false,
    code: "INVALID",
    fieldErrors: { websiteLine: "websiteLineRequired" },
  });
  reply = "WEBSITE_LINE_CHARACTERS";
  assert.deepEqual(await a.updateEmployer({ ...input, id: "3", version: 2 }), {
    ok: false,
    code: "INVALID",
    fieldErrors: { websiteLine: "websiteCharacters" },
  });
  assert.deepEqual(logged, []);
});

test("an update without showOnWebsite or websiteLine is INVALID and writes nothing", async () => {
  const a = actions();
  const noTick: Record<string, unknown> = { ...input };
  delete noTick.showOnWebsite;
  const noLine: Record<string, unknown> = { ...input };
  delete noLine.websiteLine;
  for (const partial of [noTick, noLine]) {
    const out = await a.updateEmployer({
      ...(partial as EmployerInput),
      id: "3",
      version: 2,
    });
    assert.equal(out.ok, false);
    assert.equal(!out.ok && out.code, "INVALID");
  }
  assert.equal(calls.length, 0);
  // A full update of a ticked row keeps it ticked.
  reply = { id: "3", version: 3 };
  await a.updateEmployer({
    ...input,
    id: "3",
    version: 2,
    showOnWebsite: true,
    websiteLine: "Kept",
  });
  const values = (calls[0].arg as { values: Record<string, unknown> }).values;
  assert.equal(values.showOnWebsite, true);
  assert.equal(values.websiteLine, "Kept");
});
