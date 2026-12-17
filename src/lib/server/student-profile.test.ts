import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import { StudentDeactivatedError } from "./student-deactivated";
import type { NewSubmission, ProfileStore, ProfileTx, StoredSubmission, Target } from "./student-profile";

// 36.6 Staff profile and onboarding (feature doc 36 "36.6"): the two actions on a fake transaction. The real
// SQL, the guards in the statements, the journey and the held lock: student-profile.db.test.ts.

let mod: typeof import("./student-profile");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./student-profile");
});

const STUDENT = 1286;
const STAFF = 200;
const OTHER = 201;
const REQUEST = "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f";
// meetta-v3 server/onboarding/submission-id.ts for (1286, REQUEST), computed there.
const ID = "-262735572353661859";
const BASE = "-4412345678901234";

type World = {
  target: Target | null;
  lockError: unknown;
  updated: { name: string; city: string } | null;
  savedValid: boolean;
  fields: Record<string, string>;
  latestPhone: string;
  inserted: boolean;
  stored: StoredSubmission | null;
};
let w: World;
let calls: unknown[][];
let logs: string[];
let chats: number[];
let chatError: unknown;
let staff: { userId: number } | null;

const tx: ProfileTx = {
  async lockTarget(studentId, usersLock) {
    calls.push(["lockTarget", studentId, usersLock]);
    if (w.lockError) throw w.lockError;
    return w.target;
  },
  async updateProfile(studentId, name, city) {
    calls.push(["updateProfile", studentId, name, city]);
    return w.updated ?? { name, city };
  },
  async savedValid(pairs) {
    calls.push(["savedValid", pairs]);
    return w.savedValid;
  },
  async fieldIds(codes) {
    calls.push(["fieldIds", codes]);
    return codes.flatMap((code) => (w.fields[code] ? [w.fields[code]] : []));
  },
  async latestPhone(studentId) {
    calls.push(["latestPhone", studentId]);
    return w.latestPhone;
  },
  async insertSubmission(row) {
    calls.push(["insertSubmission", row]);
    return w.inserted;
  },
  async submission(id) {
    calls.push(["submission", id]);
    return w.stored;
  },
};
const store: ProfileStore = { transact: (fn) => fn(tx) };

beforeEach(() => {
  w = {
    target: { signedUp: true, deactivated: false },
    lockError: null,
    updated: null,
    savedValid: true,
    fields: { it: "5", biz: "9", any: "13" },
    latestPhone: "09 111 222",
    inserted: true,
    stored: null,
  };
  calls = [];
  logs = [];
  chats = [];
  chatError = null;
  staff = { userId: STAFF };
});

const deps = () => ({
  getStaff: async () => staff,
  store,
  log: (line: string) => logs.push(line),
  refreshChat: async (id: number) => {
    chats.push(id);
    if (chatError) throw chatError;
  },
});
const pgError = (code: string) => Object.assign(new Error("db"), { code });
const named = (name: string) => calls.filter((c) => c[0] === name);

// --- updateStudentProfile ---------------------------------------------------------------------

const profile = (input: unknown) => mod.updateStudentProfile(input, deps());

test("profile: no staff session is UNAUTHORIZED before anything is read", async () => {
  staff = null;
  assert.deepEqual(await profile({ studentId: STUDENT, name: "Aye", city: "Yangon" }), { ok: false, code: "UNAUTHORIZED" });
  assert.deepEqual(calls, []);
});

test("profile: the student's limits (trimmed name 1-255, city 1-120), strict keys, an int4 id", async () => {
  for (const input of [
    { studentId: STUDENT, name: "   ", city: "Yangon" },
    { studentId: STUDENT, name: "x".repeat(256), city: "Yangon" },
    { studentId: STUDENT, name: "Aye", city: "" },
    { studentId: STUDENT, name: "Aye", city: "x".repeat(121) },
    { studentId: STUDENT, name: "Aye", city: "Yangon", email: "a@b.c" },
    { studentId: 0, name: "Aye", city: "Yangon" },
    { studentId: 2147483648, name: "Aye", city: "Yangon" },
    { name: "Aye", city: "Yangon" },
    null,
  ])
    assert.deepEqual(await profile(input), { ok: false, code: "INVALID" }, JSON.stringify(input));
  assert.deepEqual(calls, []);
  const ok = await profile({ studentId: STUDENT, name: "x".repeat(255), city: "y".repeat(120) });
  assert.equal(ok.ok, true);
});

test("profile: a non-student, an unclaimed and a deactivated student are refused with no write", async () => {
  for (const [target, code] of [
    [null, "NOT_FOUND"],
    [{ signedUp: false, deactivated: false }, "NOT_SIGNED_UP"],
    [{ signedUp: true, deactivated: true }, "STUDENT_DEACTIVATED"],
    [{ signedUp: false, deactivated: true }, "STUDENT_DEACTIVATED"],
  ] as const) {
    w.target = target;
    calls = [];
    assert.deepEqual(await profile({ studentId: STUDENT, name: "Aye", city: "Yangon" }), { ok: false, code });
    assert.deepEqual(named("updateProfile"), []);
  }
  assert.deepEqual(chats, []);
  assert.deepEqual(logs, []);
});

test("profile: writes the trimmed values under the users update lock, logs ids only, refreshes the chat name after", async () => {
  const out = await profile({ studentId: STUDENT, name: "  Aye Aye ", city: " Mandalay  " });
  assert.deepEqual(out, { ok: true, name: "Aye Aye", city: "Mandalay" });
  assert.deepEqual(calls, [
    ["lockTarget", STUDENT, "update"],
    ["updateProfile", STUDENT, "Aye Aye", "Mandalay"],
  ]);
  assert.deepEqual(logs, [`update_profile_for_student student=${STUDENT} by=${STAFF}`]);
  assert.deepEqual(chats, [STUDENT]);
});

test("profile: the update matching nothing (guard in its WHERE) is NOT_FOUND, no chat refresh", async () => {
  const t = { ...tx, updateProfile: async () => null };
  const out = await mod.updateStudentProfile({ studentId: STUDENT, name: "Aye", city: "Yangon" }, { ...deps(), store: { transact: (fn) => fn(t) } });
  assert.deepEqual(out, { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(chats, []);
});

test("profile: a chat refresh failure is logged by code and never fails the save", async () => {
  chatError = Object.assign(new Error("stream says Aye Aye"), { code: "ECONNRESET" });
  const out = await profile({ studentId: STUDENT, name: "Aye Aye", city: "Yangon" });
  assert.equal(out.ok, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(logs[1], `update_profile_for_student.chat_failed student=${STUDENT} code=ECONNRESET`);
  assert.ok(!logs.join(" ").includes("Aye"));
});

test("profile: a hung chat refresh never holds the save (not awaited)", async () => {
  const out = await mod.updateStudentProfile(
    { studentId: STUDENT, name: "Aye", city: "Yangon" },
    { ...deps(), refreshChat: () => new Promise<never>(() => {}) },
  );
  assert.deepEqual(out, { ok: true, name: "Aye", city: "Yangon" });
});

test("profile: a refreshChat that throws synchronously is logged, the save still ok", async () => {
  const out = await mod.updateStudentProfile(
    { studentId: STUDENT, name: "Aye", city: "Yangon" },
    {
      ...deps(),
      refreshChat: () => {
        throw Object.assign(new Error("x"), { code: "E1" });
      },
    },
  );
  assert.equal(out.ok, true);
  assert.equal(logs[1], `update_profile_for_student.chat_failed student=${STUDENT} code=E1`);
});

test("profile: a 5 s lock wait or a deadlock is BUSY; a deactivation throw is STUDENT_DEACTIVATED", async () => {
  for (const [error, code] of [
    [pgError("55P03"), "BUSY"],
    [pgError("40P01"), "BUSY"],
    [new StudentDeactivatedError(), "STUDENT_DEACTIVATED"],
  ] as const) {
    w.lockError = error;
    assert.deepEqual(await profile({ studentId: STUDENT, name: "Aye", city: "Yangon" }), { ok: false, code });
  }
  assert.deepEqual(chats, []);
  w.lockError = pgError("XX000");
  await assert.rejects(profile({ studentId: STUDENT, name: "Aye", city: "Yangon" }));
});

// --- saveOnboardingForStudent -------------------------------------------------------------------

const input = (over: Record<string, unknown> = {}) => ({
  studentId: STUDENT,
  requestId: REQUEST,
  baseSubmissionId: BASE,
  countryCode: "mm",
  highSchoolGraduationYear: 2023,
  answers: { edu: "hs_grad", goal: "degree", field: ["it", "biz"], birth: "2005", grade: "hs_450_499", topik: "2", eng: "", when: "asap" },
  contact: { phone: "", contactBy: "viber", passport: "pe" },
  savedUniversities: [{ universityId: "12", routeId: "d4" }],
  ...over,
});
const save = (raw: unknown) => mod.saveOnboardingForStudent(raw, deps());

/** The row the insert writes for input() with the carried phone. */
const written = (phone = "09 111 222"): NewSubmission => ({
  id: ID,
  studentId: STUDENT,
  staffId: STAFF,
  baseSubmissionId: BASE,
  values: {
    countryCode: "mm",
    highSchoolGraduationYear: 2023,
    birthYear: 2005,
    goal: "degree",
    timing: "asap",
    contactBy: "viber",
    eduCode: "hs_grad",
    englishLevel: null,
    grade: "hs_450_499",
    koreanLevel: "2",
    phone,
    passport: "pe",
  },
  fieldIds: ["5", "9"],
  saved: [{ universityId: "12", routeId: "d4" }],
});
const storedOf = (row: NewSubmission, over: Partial<StoredSubmission> = {}): StoredSubmission => ({
  userId: row.studentId,
  writtenBy: row.staffId,
  values: row.values,
  fields: ["biz", "it"],
  saved: row.saved,
  ...over,
});

test("the submission id is the student's (meetta-v3 submission-id.ts): studentId:requestId", async () => {
  assert.equal(await mod.submissionId(STUDENT, REQUEST), ID);
});

test("onboarding: no staff session is UNAUTHORIZED before anything is read", async () => {
  staff = null;
  assert.deepEqual(await save(input()), { ok: false, code: "UNAUTHORIZED" });
  assert.deepEqual(calls, []);
});

test("onboarding: INVALID carries field paths and codes only, never values or zod text", async () => {
  const out = await save(input({ answers: { ...input().answers, grade: "uni_4_5_5_0" }, contact: { phone: "call 0912 secret", contactBy: "viber", passport: "pe" } }));
  assert.equal(out.ok, false);
  assert.ok(!out.ok && out.code === "INVALID");
  assert.deepEqual("issues" in out && out.issues, [
    { path: "contact.phone", code: "invalid_format" },
    { path: "answers.grade", code: "custom" },
  ]);
  assert.ok(!JSON.stringify(out).includes("secret"));
  assert.ok(!JSON.stringify(out).includes("Choose"));
  assert.deepEqual(calls, []);
});

test("onboarding: strict on top of the copied schema (no writtenBy or other key); bad ids and base are INVALID", async () => {
  const keys = (out: Awaited<ReturnType<typeof save>>) => (!out.ok && "issues" in out ? out.issues : null);
  assert.deepEqual(keys(await save(input({ writtenBy: OTHER }))), [{ path: "", code: "unrecognized_keys" }]);
  for (const over of [
    { requestId: "not-a-uuid" },
    { studentId: -1 },
    { baseSubmissionId: "abc" },
    // Outside Postgres bigint (review 8).
    { baseSubmissionId: "9223372036854775808" },
    { baseSubmissionId: "-9223372036854775809" },
    { baseSubmissionId: "9999999999999999999" },
    { baseSubmissionId: undefined },
    { highSchoolGraduationYear: null },
    { answers: { ...input().answers, field: ["any", "it"] } },
  ]) {
    const out = await save(input(over));
    assert.equal(!out.ok && out.code, "INVALID", JSON.stringify(over));
  }
  assert.deepEqual(calls, []);
  assert.equal((await save(input({ baseSubmissionId: null }))).ok, true);
  for (const edge of ["9223372036854775807", "-9223372036854775808"]) assert.equal((await save(input({ baseSubmissionId: edge }))).ok, true, edge);
});

test("onboarding: saved-university schema problems keep their own codes", async () => {
  const pair = (id: string) => ({ universityId: id, routeId: "d4" });
  assert.deepEqual(await save(input({ savedUniversities: [pair("1"), pair("2"), pair("3"), pair("4")] })), { ok: false, code: "SAVED_LIMIT" });
  assert.deepEqual(await save(input({ savedUniversities: [pair("1"), pair("1")] })), { ok: false, code: "SAVED_DUPLICATE" });
  assert.deepEqual(await save(input({ savedUniversities: [{ universityId: "x", routeId: "d4" }] })), { ok: false, code: "SAVED_INVALID" });
  assert.deepEqual(calls, []);
});

test("onboarding: a non-student, an unclaimed and a deactivated target write nothing", async () => {
  for (const [target, code] of [
    [null, "NOT_FOUND"],
    [{ signedUp: false, deactivated: false }, "NOT_SIGNED_UP"],
    [{ signedUp: true, deactivated: true }, "STUDENT_DEACTIVATED"],
  ] as const) {
    w.target = target;
    calls = [];
    assert.deepEqual(await save(input()), { ok: false, code });
    assert.deepEqual(calls, [["lockTarget", STUDENT, "update"]]);
  }
  assert.deepEqual(logs, []);
});

test("onboarding: a pair the catalog no longer offers is SAVED_INVALID before the write", async () => {
  w.savedValid = false;
  assert.deepEqual(await save(input()), { ok: false, code: "SAVED_INVALID" });
  assert.deepEqual(named("insertSubmission"), []);
  calls = [];
  w.savedValid = false;
  assert.equal((await save(input({ savedUniversities: [] }))).ok, true, "no pairs: no catalog check");
  assert.deepEqual(named("savedValid"), []);
});

test("onboarding: a missing field catalog row fails generically (no write, no values in the error)", async () => {
  delete w.fields.biz;
  await assert.rejects(save(input()), (error: Error) => error.message === "Onboarding field catalog is incomplete");
  assert.deepEqual(named("insertSubmission"), []);
});

test("onboarding: a fresh save writes the student's row with written_by, the base and her carried phone", async () => {
  const out = await save(input());
  assert.deepEqual(out, { ok: true, submissionId: ID, replayed: false });
  assert.deepEqual(named("insertSubmission"), [["insertSubmission", written()]]);
  assert.deepEqual(logs, [`save_onboarding_for_student student=${STUDENT} by=${STAFF} submission=${ID}`]);
});

test("onboarding: a carried phone that fails her phone rule is not carried (security 1)", async () => {
  w.latestPhone = "12";
  await save(input());
  assert.equal((named("insertSubmission")[0][1] as NewSubmission).values.phone, "");
  calls = [];
  w.latestPhone = "  09 123 4567 ";
  await save(input());
  assert.equal((named("insertSubmission")[0][1] as NewSubmission).values.phone, "09 123 4567");
});

test("onboarding: an empty phone and no earlier phone stay empty; a typed phone is kept trimmed", async () => {
  w.latestPhone = "";
  await save(input());
  assert.equal((named("insertSubmission")[0][1] as NewSubmission).values.phone, "");
  calls = [];
  await save(input({ contact: { phone: " +95 9 123 4567 ", contactBy: "phone", passport: "no" } }));
  assert.equal((named("insertSubmission")[0][1] as NewSubmission).values.phone, "+95 9 123 4567");
  assert.deepEqual(named("latestPhone"), []);
});

test("onboarding: legacy-free values map as the student's insert (eng and grade blank → null, no birth → null)", async () => {
  await save(input({
    highSchoolGraduationYear: null,
    answers: { edu: "bachelor", goal: "job", field: ["any"], birth: "", grade: "unk", topik: "eps", eng: "daily", when: "slow" },
  }));
  const row = named("insertSubmission")[0][1] as NewSubmission;
  assert.deepEqual(row.values, { ...written().values, highSchoolGraduationYear: null, birthYear: null, goal: "job", timing: "slow", eduCode: "bachelor", englishLevel: "daily", grade: "unk", koreanLevel: "eps" });
  assert.deepEqual(row.fieldIds, ["13"]);
});

test("onboarding: a retry whose row has the same content and author is replayed, logged as such", async () => {
  w.inserted = false;
  w.stored = storedOf(written());
  assert.deepEqual(await save(input()), { ok: true, submissionId: ID, replayed: true });
  assert.deepEqual(named("submission"), [["submission", ID]]);
  assert.deepEqual(named("insertSubmission"), []);
  assert.deepEqual(logs, [`save_onboarding_for_student student=${STUDENT} by=${STAFF} replayed=${ID}`]);
});

test("onboarding: a retry is looked up before the saved-pair check (a pair retired since still replays)", async () => {
  w.stored = storedOf(written());
  w.savedValid = false;
  assert.deepEqual(await save(input()), { ok: true, submissionId: ID, replayed: true });
  assert.deepEqual(named("savedValid"), []);
});

test("onboarding: the same requestId with other content, author or student is REQUEST_REUSED", async () => {
  w.inserted = false;
  const base = storedOf(written());
  for (const stored of [
    { ...base, writtenBy: OTHER },
    { ...base, writtenBy: null },
    { ...base, userId: 9 },
    { ...base, values: { ...base.values, goal: "job" } },
    { ...base, values: { ...base.values, phone: "09 999" } },
    { ...base, fields: ["it"] },
    { ...base, saved: [] },
  ]) {
    w.stored = stored;
    assert.deepEqual(await save(input()), { ok: false, code: "REQUEST_REUSED" });
  }
  assert.deepEqual(logs, []);
});

test("onboarding: her newer snapshot since the dialog opened is ANSWERS_CHANGED (nothing inserted, no row)", async () => {
  w.inserted = false;
  w.stored = null;
  assert.deepEqual(await save(input()), { ok: false, code: "ANSWERS_CHANGED" });
  assert.deepEqual(logs, []);
});

test("onboarding: a held lock is BUSY; a deactivation raised under the lock is STUDENT_DEACTIVATED", async () => {
  w.lockError = pgError("55P03");
  assert.deepEqual(await save(input()), { ok: false, code: "BUSY" });
  w.lockError = new StudentDeactivatedError();
  assert.deepEqual(await save(input()), { ok: false, code: "STUDENT_DEACTIVATED" });
});
