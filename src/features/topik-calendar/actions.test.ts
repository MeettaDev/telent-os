import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";
import { yangonToday } from "@/shared/checklist/status";
import type { TopikSessionFields, TopikSessionRow } from "./schema";
import type { TopikSessionActions, TopikSessionStore } from "@/lib/server/topik-sessions";

// The Server Action logic (src/lib/server/topik-sessions.ts), bound to a real Better Auth session and an
// in-memory store that keeps the database's rules (one active session per test date, version,
// ever-chosen lock). The SQL store itself runs in topik-sessions.db.test.ts.

type Stored = TopikSessionFields & {
  id: string;
  version: number;
  retired: boolean;
  chosen: boolean;
  createdBy: number;
  updatedBy: number | null;
  retiredBy: number | null;
};

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let rows: Map<string, Stored>;
let actions: TopikSessionActions;
let logged: string[];
let nextId: number;

const day = (offset: number) => {
  const d = new Date(`${yangonToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const form = { label: "TOPIK 104", registrationClosesOn: day(10), testDate: day(40), scoreReleaseOn: day(80) };

const activeOn = (date: string, except?: string) =>
  [...rows.values()].some((r) => !r.retired && r.testDate === date && r.id !== except);

const store: TopikSessionStore = {
  async list(includeRetired) {
    return [...rows.values()]
      .filter((r) => includeRetired || !r.retired)
      .map(
        (r): TopikSessionRow => ({
          id: r.id,
          label: r.label,
          registrationClosesOn: r.registrationClosesOn,
          testDate: r.testDate,
          scoreReleaseOn: r.scoreReleaseOn,
          version: r.version,
          status: r.retired ? "retired" : "upcoming",
          pickedBy: 0,
          datesLocked: r.chosen,
        }),
      );
  },
  async create(fields, userId) {
    if (activeOn(fields.testDate)) return "DUPLICATE_TEST_DATE";
    const id = uuid(nextId++);
    rows.set(id, { ...fields, id, version: 1, retired: false, chosen: false, createdBy: userId, updatedBy: null, retiredBy: null });
    return { id };
  },
  async update({ id, expectedVersion, fields, userId }) {
    const row = rows.get(id);
    if (!row) return "NOT_FOUND";
    if (row.chosen) return "DATES_LOCKED";
    if (row.version !== expectedVersion) return "STALE_VERSION";
    if (!row.retired && activeOn(fields.testDate, id)) return "DUPLICATE_TEST_DATE";
    rows.set(id, { ...row, ...fields, version: row.version + 1, updatedBy: userId });
    return "ok";
  },
  async retire(id, userId) {
    const row = rows.get(id);
    if (!row) return "NOT_FOUND";
    if (!row.retired) rows.set(id, { ...row, retired: true, retiredBy: userId, version: row.version + 1 });
    return "ok";
  },
  async restore(id, userId) {
    const row = rows.get(id);
    if (!row) return "NOT_FOUND";
    if (!row.retired) return "ok";
    if (activeOn(row.testDate, id)) return "DUPLICATE_TEST_DATE";
    rows.set(id, { ...row, retired: false, retiredBy: null, updatedBy: userId, version: row.version + 1 });
    return "ok";
  },
  async remove(id, expectedVersion) {
    if (lockTimeout) return "STALE";
    const row = rows.get(id);
    if (!row) return "NOT_FOUND";
    if (row.chosen) return "IN_USE";
    if (row.version !== expectedVersion) return "STALE_VERSION";
    rows.delete(id);
    return "ok";
  },
};
let lockTimeout = false;

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  rows = new Map();
  logged = [];
  nextId = 1;
  lockTimeout = false;
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { createTopikSessionActions } = await import("@/lib/server/topik-sessions");
  actions = createTopikSessionActions({
    requireStaff: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireStaff,
    store,
    log: (line) => void logged.push(line),
  });
});

async function signInAs(role: string) {
  const email = `${role}@meetta.test`;
  const user = await insertUser(t.auth, { email, role, password: "correct-horse" });
  requestHeaders = await signIn(t.auth, email, "correct-horse");
  return Number(user.id);
}

async function redirectTarget(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const digest = error instanceof Error ? Reflect.get(error, "digest") : undefined;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw error;
  }
  return null;
}

const only = () => {
  const [row] = [...rows.values()];
  assert.ok(row);
  return row;
};

test("signed-out and student callers go to /login and nothing is written", async () => {
  rows.set(uuid(99), { ...form, id: uuid(99), version: 1, retired: false, chosen: false, createdBy: 1, updatedBy: null, retiredBy: null });
  for (const role of [null, "student"]) {
    if (role) {
      // Students can't sign in to the admin; a session whose user is now a student is the case left.
      await signInAs("admin");
      const user = t.store.user.find((candidate) => candidate.email === "admin@meetta.test");
      assert.ok(user);
      user.role = role;
    }
    assert.equal(await redirectTarget(() => actions.createTopikSession({ ...form, testDate: day(50) })), "/login");
    assert.equal(await redirectTarget(() => actions.updateTopikSession({ ...form, id: uuid(99), expectedVersion: 1 })), "/login");
    assert.equal(await redirectTarget(() => actions.retireTopikSession({ id: uuid(99) })), "/login");
    assert.equal(await redirectTarget(() => actions.restoreTopikSession({ id: uuid(99) })), "/login");
    assert.equal(await redirectTarget(() => actions.deleteTopikSession({ id: uuid(99), expectedVersion: 1 })), "/login");
  }
  assert.equal(rows.size, 1);
  assert.deepEqual({ v: only().version, retired: only().retired }, { v: 1, retired: false });
});

test("admin and super_admin both add, edit, retire and restore; the session user is recorded", async () => {
  for (const role of ["admin", "super_admin"]) {
    rows = new Map();
    const userId = await signInAs(role);
    assert.deepEqual(await actions.createTopikSession(form), { ok: true });
    const created = only();
    assert.equal(created.createdBy, userId);
    assert.deepEqual(
      await actions.updateTopikSession({ ...form, label: "TOPIK 105", id: created.id, expectedVersion: 1 }),
      { ok: true },
    );
    assert.deepEqual({ label: only().label, by: only().updatedBy, v: only().version }, { label: "TOPIK 105", by: userId, v: 2 });
    assert.deepEqual(await actions.retireTopikSession({ id: created.id }), { ok: true });
    assert.deepEqual({ retired: only().retired, by: only().retiredBy }, { retired: true, by: userId });
    assert.deepEqual(await actions.restoreTopikSession({ id: created.id }), { ok: true });
    assert.equal(only().retired, false);
  }
  assert.ok(logged.some((line) => line.startsWith("topik_session.create actor=")));
});

test("invalid input → INVALID and nothing is written", async () => {
  await signInAs("admin");
  assert.deepEqual(await actions.createTopikSession({ ...form, testDate: day(-1) }), { ok: false, error: "INVALID" });
  assert.deepEqual(await actions.createTopikSession({ ...form, scoreReleaseOn: form.testDate }), { ok: false, error: "INVALID" });
  assert.deepEqual(await actions.updateTopikSession({ ...form, id: "nope", expectedVersion: 1 }), { ok: false, error: "INVALID" });
  assert.deepEqual(await actions.retireTopikSession({ id: "nope" }), { ok: false, error: "INVALID" });
  assert.equal(rows.size, 0);
});

test("store refusals come back as action errors", async () => {
  await signInAs("admin");
  await actions.createTopikSession(form);
  const { id } = only();
  assert.deepEqual(await actions.createTopikSession(form), { ok: false, error: "DUPLICATE_TEST_DATE" });
  assert.deepEqual(await actions.updateTopikSession({ ...form, id, expectedVersion: 7 }), { ok: false, error: "STALE_VERSION" });
  assert.deepEqual(await actions.updateTopikSession({ ...form, id: uuid(500), expectedVersion: 1 }), { ok: false, error: "NOT_FOUND" });
  rows.set(id, { ...only(), chosen: true });
  assert.deepEqual(await actions.updateTopikSession({ ...form, id, expectedVersion: 1 }), { ok: false, error: "DATES_LOCKED" });
  assert.deepEqual(await actions.retireTopikSession({ id: uuid(500) }), { ok: false, error: "NOT_FOUND" });
});

test("retire twice is a no-op success; restore over another active session on that date → DUPLICATE_TEST_DATE", async () => {
  await signInAs("admin");
  await actions.createTopikSession(form);
  const { id } = only();
  assert.deepEqual(await actions.retireTopikSession({ id }), { ok: true });
  assert.deepEqual(await actions.retireTopikSession({ id }), { ok: true });
  assert.equal(rows.get(id)?.version, 2);
  assert.deepEqual(await actions.createTopikSession({ ...form, label: "new" }), { ok: true });
  assert.deepEqual(await actions.restoreTopikSession({ id }), { ok: false, error: "DUPLICATE_TEST_DATE" });
  assert.equal(rows.get(id)?.retired, true);
});

test("09.4 Record student and Enter result: signed-out and student callers go to /login before any read or write", async () => {
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { createTopikStudentActions } = await import("@/lib/server/topik-sessions");
  let touched = 0;
  const students = createTopikStudentActions({
    requireStaff: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireStaff,
    store: { transact: async () => ((touched += 1), Promise.reject(new Error("no store access expected"))) },
    log: (line) => void logged.push(line),
    today: () => yangonToday(),
  });
  for (const role of [null, "student"]) {
    if (role) {
      await signInAs("admin");
      const user = t.store.user.find((candidate) => candidate.email === "admin@meetta.test");
      assert.ok(user);
      user.role = role;
    }
    const record = { studentId: 13, sessionId: uuid(1), requestId: uuid(2), expectedLatestId: null };
    assert.equal(await redirectTarget(() => students.recordTopikStudent(record)), "/login");
    assert.equal(await redirectTarget(() => students.recordTopikResult({ studentId: 13, level: 2, requestId: uuid(3), expectedLatestId: null })), "/login");
  }
  assert.equal(touched, 0);
  assert.deepEqual(logged, []);
});

test("09.4 error keys are topikCalendar.students.errors.<CODE>", async () => {
  const { topikStudentErrorKey, topikStudentErrors } = await import("./schema");
  assert.equal(topikStudentErrorKey("STALE"), "topikCalendar.students.errors.STALE");
  assert.equal(topikStudentErrorKey("NOT_YET_OPEN"), "topikCalendar.students.errors.NOT_YET_OPEN");
  assert.equal(topikStudentErrors.length, 11);
});

test("09.5 delete: an unchosen session (any status) is removed and logged with ids only; twice → NOT_FOUND", async () => {
  const userId = await signInAs("admin");
  await actions.createTopikSession(form);
  const { id } = only();
  await actions.retireTopikSession({ id });
  assert.deepEqual(await actions.deleteTopikSession({ id, expectedVersion: 2 }), { ok: true });
  assert.equal(rows.size, 0);
  assert.deepEqual(logged.at(-1), `topik_session.delete actor=${userId} session=${id}`);
  assert.deepEqual(await actions.deleteTopikSession({ id, expectedVersion: 2 }), { ok: false, error: "NOT_FOUND" });
});

test("09.5 delete refusals: IN_USE when ever chosen, STALE_VERSION, STALE on a lock timeout, INVALID input; nothing removed", async () => {
  await signInAs("admin");
  await actions.createTopikSession(form);
  const { id } = only();
  assert.deepEqual(await actions.deleteTopikSession({ id, expectedVersion: 9 }), { ok: false, error: "STALE_VERSION" });
  rows.set(id, { ...only(), chosen: true });
  assert.deepEqual(await actions.deleteTopikSession({ id, expectedVersion: 1 }), { ok: false, error: "IN_USE" });
  lockTimeout = true;
  assert.deepEqual(await actions.deleteTopikSession({ id, expectedVersion: 1 }), { ok: false, error: "STALE" });
  for (const bad of [{ id: "nope", expectedVersion: 1 }, { id, expectedVersion: 0 }, { id }])
    assert.deepEqual(await actions.deleteTopikSession(bad as never), { ok: false, error: "INVALID" });
  assert.equal(rows.size, 1);
  assert.equal(logged.some((line) => line.startsWith("topik_session.delete")), false);
});

test("09.5 every calendar action error has a dictionary key (IN_USE → inUse, STALE → tryAgain)", async () => {
  const { topikActionErrorKey, topikActionErrors } = await import("./schema");
  for (const code of topikActionErrors) assert.ok(topikActionErrorKey[code]);
  assert.equal(topikActionErrorKey.IN_USE, "inUse");
  assert.equal(topikActionErrorKey.STALE, "tryAgain");
});

test("09.5 past exam actions: signed-out and student callers go to /login before any read, write or R2 call", async () => {
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { createPastExamActions } = await import("@/lib/server/topik-past-exams");
  let touched = 0;
  const no = async (): Promise<never> => {
    touched += 1;
    throw new Error("no store access expected");
  };
  const past = createPastExamActions({
    requireStaff: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireStaff,
    store: { transact: no, list: no, isStudent: no, folder: no, pendingCount: no, insertFile: no, sweep: no, examFile: no, file: no },
    r2: () => {
      touched += 1;
      throw new Error("no R2 expected");
    },
    log: (line) => void logged.push(line),
    logError: () => {},
  });
  for (const role of [null, "student"]) {
    if (role) {
      await signInAs("admin");
      const user = t.store.user.find((candidate) => candidate.email === "admin@meetta.test");
      assert.ok(user);
      user.role = role;
    }
    const exam = { studentId: 1240, examLabel: "TOPIK 91", testDate: "2024-04-14", level: 3, totalScore: null, fileId: null };
    assert.equal(await redirectTarget(() => past.createPastExamUpload({ studentId: 1240, name: "a.pdf", mimeType: "application/pdf", sizeBytes: 1 })), "/login");
    assert.equal(await redirectTarget(() => past.savePastExam(exam)), "/login");
    assert.equal(await redirectTarget(() => past.deletePastExam({ id: uuid(1) })), "/login");
    assert.equal(await redirectTarget(() => past.pastExamFileLink({ id: uuid(1) })), "/login");
  }
  assert.equal(touched, 0);
  assert.deepEqual(logged, []);
});
