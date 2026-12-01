import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { testEnv } from "./auth-test-utils";
import type { IntakeStore } from "./student-intake-actions";

let mod: typeof import("./student-intake-actions");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./student-intake-actions");
});

let calls: unknown[][];
let staff: { userId: number } | null;
let created: number | null | Error;
let logged: string[];
let updated: boolean | Error;
let byEmail: { id: number; role: string; signedUp: boolean } | null;
let student: { claimed: boolean } | null;

const uniqueViolation = () => Object.assign(new Error("duplicate"), { code: "23505" });

const store: IntakeStore = {
  async create(row) {
    calls.push(["create", row]);
    if (created instanceof Error) throw created;
    return created;
  },
  async findByEmail(email) {
    calls.push(["findByEmail", email]);
    return byEmail;
  },
  async updateUnclaimed(row) {
    calls.push(["updateUnclaimed", row]);
    if (updated instanceof Error) throw updated;
    return updated;
  },
  async findStudent(id) {
    calls.push(["findStudent", id]);
    return student;
  },
  async staffOptions(q) {
    calls.push(["staffOptions", q]);
    return [{ id: 7, name: "Hnin" }];
  },
};

const actions = () =>
  mod.createIntakeActions({ getStaff: async () => staff, store, log: (line) => void logged.push(line) });

beforeEach(() => {
  calls = [];
  staff = { userId: 3 };
  created = 41;
  updated = true;
  byEmail = null;
  student = null;
  logged = [];
});

const input = (overrides: Record<string, unknown> = {}) => ({
  name: "  Aye Aye ",
  email: " Aye.Aye@Gmail.com ",
  emailConfirm: "aye.aye@gmail.com",
  ownerId: 7,
  contactChannel: "viber",
  customAction: " Call about TOPIK ",
  nextCheck: yangonToday(),
  ...overrides,
});

test("createStudent: no staff session is FORBIDDEN before anything is read", async () => {
  staff = null;
  assert.deepEqual(await actions().createStudent(input()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("createStudent: saves normalised values with createdById from the session", async () => {
  assert.deepEqual(await actions().createStudent(input({ createdById: 99 })), {
    ok: true,
    studentId: 41,
  });
  assert.deepEqual(calls, [
    [
      "create",
      {
        name: "Aye Aye",
        email: "aye.aye@gmail.com",
        createdById: 3,
        ownerId: 7,
        contactChannel: "viber",
        customAction: "Call about TOPIK",
        nextCheck: yangonToday(),
        nextActor: "meetta",
      },
    ],
  ]);
});

test("createStudent: no owner means nobody's turn and blank optionals are null", async () => {
  await actions().createStudent(
    input({ ownerId: undefined, contactChannel: null, customAction: "  ", nextCheck: null }),
  );
  assert.deepEqual(calls, [
    [
      "create",
      {
        name: "Aye Aye",
        email: "aye.aye@gmail.com",
        createdById: 3,
        ownerId: null,
        contactChannel: null,
        customAction: null,
        nextCheck: null,
        nextActor: "noOne",
      },
    ],
  ]);
});

test("createStudent: invalid input is INVALID and nothing is written", async () => {
  const bad = [
    input({ name: " " }),
    input({ name: "x".repeat(121) }),
    input({ email: "not-an-email", emailConfirm: "not-an-email" }),
    input({ emailConfirm: "other@gmail.com" }),
    input({ email: `${"a".repeat(250)}@g.co`, emailConfirm: `${"a".repeat(250)}@g.co` }),
    input({ contactChannel: "office" }),
    input({ customAction: "x".repeat(201) }),
    input({ nextCheck: "2020-01-01" }),
    input({ nextCheck: "2026-02-30" }),
    input({ ownerId: "7" }),
    null,
  ];
  for (const value of bad) {
    assert.deepEqual(await actions().createStudent(value), { ok: false, code: "INVALID" });
  }
  assert.deepEqual(calls, []);
});

test("createStudent: an owner who is not staff (checked in the insert) is INVALID", async () => {
  created = null;
  assert.deepEqual(await actions().createStudent(input()), { ok: false, code: "INVALID" });
  assert.equal(calls.length, 1);
});

test("createStudent: a signed-up student's email is STUDENT_EXISTS with their id", async () => {
  created = uniqueViolation();
  byEmail = { id: 13, role: "student", signedUp: true };
  assert.deepEqual(await actions().createStudent(input()), {
    ok: false,
    code: "STUDENT_EXISTS",
    studentId: 13,
    signedUp: true,
  });
  assert.deepEqual(calls.at(-1), ["findByEmail", "aye.aye@gmail.com"]);
});

test("createStudent: a staff email is EMAIL_IN_USE without an id", async () => {
  created = uniqueViolation();
  byEmail = { id: 2, role: "admin", signedUp: true };
  assert.deepEqual(await actions().createStudent(input()), { ok: false, code: "EMAIL_IN_USE" });
});

test("createStudent: a retry after a lost response is STUDENT_EXISTS, not signed up", async () => {
  assert.deepEqual(await actions().createStudent(input()), { ok: true, studentId: 41 });
  created = uniqueViolation();
  byEmail = { id: 41, role: "student", signedUp: false };
  assert.deepEqual(await actions().createStudent(input()), {
    ok: false,
    code: "STUDENT_EXISTS",
    studentId: 41,
    signedUp: false,
  });
});

test("createStudent: other database errors are not swallowed", async () => {
  created = new Error("connection lost");
  await assert.rejects(actions().createStudent(input()), /connection lost/);
});

const edit = (overrides: Record<string, unknown> = {}) => ({
  studentId: 41,
  name: " Aye Aye Win ",
  email: "AYE@gmail.com",
  emailConfirm: " aye@gmail.com",
  ...overrides,
});

test("updateUnclaimedStudent: no staff session is FORBIDDEN", async () => {
  staff = null;
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("updateUnclaimedStudent: saves the normalised name and email", async () => {
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), { ok: true });
  assert.deepEqual(calls, [
    ["updateUnclaimed", { studentId: 41, name: "Aye Aye Win", email: "aye@gmail.com" }],
  ]);
  // The Gmail decides who can claim the row, so it never reaches the log.
  assert.deepEqual(logged, ["student.unclaimed_updated student=41 by=3"]);
});

test("updateUnclaimedStudent: invalid input is INVALID", async () => {
  for (const value of [edit({ studentId: 0 }), edit({ emailConfirm: "x@gmail.com" }), edit({ name: "" })]) {
    assert.deepEqual(await actions().updateUnclaimedStudent(value), { ok: false, code: "INVALID" });
  }
  assert.deepEqual(calls, []);
});

test("updateUnclaimedStudent: a claimed or self-signed-up student is CLAIMED", async () => {
  updated = false;
  student = { claimed: true };
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), { ok: false, code: "CLAIMED" });
  assert.deepEqual(calls.at(-1), ["findStudent", 41]);
  assert.deepEqual(logged, []);
});

test("updateUnclaimedStudent: no such student (or not a student) is NOT_FOUND", async () => {
  updated = false;
  student = null;
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), { ok: false, code: "NOT_FOUND" });
});

test("updateUnclaimedStudent: a taken email is EMAIL_IN_USE", async () => {
  updated = uniqueViolation();
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), {
    ok: false,
    code: "EMAIL_IN_USE",
  });
});

test("staff options: 401 without staff, trimmed search, no-store", async () => {
  staff = null;
  const denied = await mod.staffOptionsResponse(new URLSearchParams("q=h"), {
    getStaff: async () => staff,
    store,
  });
  assert.equal(denied.status, 401);
  assert.deepEqual(calls, []);

  staff = { userId: 3 };
  const ok = await mod.staffOptionsResponse(new URLSearchParams("q=%20Hn%20"), {
    getStaff: async () => staff,
    store,
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await ok.json(), [{ id: 7, name: "Hnin" }]);
  assert.deepEqual(calls, [["staffOptions", "Hn"]]);
});

test("staff options: an over-long search is a 400", async () => {
  const response = await mod.staffOptionsResponse(new URLSearchParams({ q: "x".repeat(101) }), {
    getStaff: async () => staff,
    store,
  });
  assert.equal(response.status, 400);
});
