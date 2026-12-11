import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ObjectHead, R2Writer } from "./r2";
import type { PastExamStore, PastExamTx, StoredExam, StoredFile } from "./topik-past-exams";

// 09.5 past exams (feature doc 09 "09.5"): the action logic on an in-memory store and fake R2. The SQL
// store (locks, sweep, FK) runs on Postgres in topik-past-exams.db.test.ts.

let mod: typeof import("./topik-past-exams");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./topik-past-exams");
});

const STAFF = 7;
const OTHER_STAFF = 8;
const STUDENT = 1240;
const OTHER_STUDENT = 13;
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FOLDER = "1240-aye-aye";
const pdf: ObjectHead = { size: 1000, contentType: "application/pdf", etag: '"e1"' };

let files: Map<string, StoredFile>;
let exams: Map<string, StoredExam>;
let objects: Map<string, ObjectHead>;
let removed: string[];
let lines: string[];
let errors: string[];
let nextId: number;
let sweepable: Set<string>;
let fail: { sweep?: boolean; r2?: boolean; r2Config?: boolean; at?: { op: keyof PastExamTx; error: unknown } };

beforeEach(() => {
  files = new Map();
  exams = new Map();
  objects = new Map();
  removed = [];
  lines = [];
  errors = [];
  nextId = 100;
  sweepable = new Set();
  fail = {};
});

const linkOf = (fileId: string) => [...exams.values()].find((e) => e.fileId === fileId) ?? null;
const students = new Set([STUDENT, OTHER_STUDENT]);
const maybeThrow = (op: keyof PastExamTx) => {
  if (fail.at?.op === op) throw fail.at.error;
};

const tx: PastExamTx = {
  async isStudent(id) {
    maybeThrow("isStudent");
    return students.has(id);
  },
  async lockFiles(ids) {
    maybeThrow("lockFiles");
    return [...ids].sort().flatMap((id) => {
      const f = files.get(id);
      if (!f) return [];
      const e = linkOf(id);
      return [{ ...f, linkedExam: e && { id: e.id, createdBy: e.createdBy, studentId: e.studentId } }];
    });
  },
  async examFileId(id, studentId) {
    const e = exams.get(id);
    return e && e.studentId === studentId ? e.fileId : undefined;
  },
  async lockExam(id, studentId) {
    const e = exams.get(id);
    return e && e.studentId === studentId ? { version: e.version, fileId: e.fileId } : null;
  },
  async completeFile(id) {
    const f = files.get(id);
    if (f) f.completed = true;
  },
  async insertExam(v, userId) {
    maybeThrow("insertExam");
    const id = u(nextId++);
    exams.set(id, { id, studentId: v.studentId, examLabel: v.examLabel, testDate: v.testDate, level: v.level, totalScore: v.totalScore, fileId: v.fileId, version: 1, createdBy: userId, updatedBy: null });
    return id;
  },
  async updateExam(id, v, userId) {
    const e = exams.get(id);
    assert.ok(e);
    exams.set(id, { ...e, examLabel: v.examLabel, testDate: v.testDate, level: v.level, totalScore: v.totalScore, fileId: v.fileId, version: e.version + 1, updatedBy: userId });
  },
  async deleteFile(id) {
    const f = files.get(id);
    if (!f || linkOf(id)) return null;
    files.delete(id);
    return f.storageKey;
  },
  async deleteExam(id) {
    maybeThrow("deleteExam");
    const e = exams.get(id);
    if (!e) return null;
    exams.delete(id);
    return { studentId: e.studentId, fileId: e.fileId };
  },
};

/** True while a transaction runs: no R2 call may happen then (no network under row locks). */
let inTx = false;
const store: PastExamStore = {
  async transact(fn) {
    const saved = structuredClone({ files, exams });
    inTx = true;
    try {
      return await fn(tx);
    } catch (error) {
      ({ files, exams } = saved);
      throw error;
    } finally {
      inTx = false;
    }
  },
  file: async (id) => (await tx.lockFiles([id]))[0] ?? null,
  isStudent: (id) => tx.isStudent(id),
  folder: async () => FOLDER,
  async pendingCount(studentId) {
    return [...files.values()].filter((f) => f.studentId === studentId && !linkOf(f.id)).length;
  },
  async insertFile(f) {
    files.set(f.id, { ...f, completed: false });
  },
  async sweep() {
    if (fail.sweep) throw new Error("sweep down");
    const out = [...sweepable].flatMap((id) => {
      const f = files.get(id);
      if (!f || linkOf(id)) return [];
      files.delete(id);
      return [{ id, storageKey: f.storageKey }];
    });
    sweepable.clear();
    return out;
  },
  async examFile(examId) {
    const e = exams.get(examId);
    const f = e?.fileId ? files.get(e.fileId) : undefined;
    return f ? { id: f.id, storageKey: f.storageKey, mimeType: f.mimeType } : null;
  },
  list: async () => ({ rows: [], total: 0, page: 1, pageSize: 50 }),
};

const r2: R2Writer = {
  presignPut: async (key) => ({ url: `https://r2.test/${key}?sig`, expiresAt: "2026-12-11T00:10:00.000Z" }),
  async head(key) {
    assert.equal(inTx, false, "no R2 HEAD inside the save transaction");
    if (fail.r2) throw new Error("r2 down");
    return objects.get(key) ?? null;
  },
  async copy(from, to, etag) {
    assert.equal(inTx, false, "no R2 copy inside the save transaction");
    const h = objects.get(from);
    if (!h || h.etag !== etag) return false;
    objects.set(to, h);
    return true;
  },
  async remove(key) {
    removed.push(key);
    objects.delete(key);
  },
};

function actions(requireStaff = async () => ({ userId: STAFF })) {
  return mod.createPastExamActions({
    requireStaff,
    store,
    r2: () => {
      if (fail.r2Config) throw new Error("R2_BUCKET is required");
      return r2;
    },
    reader: () => ({
      presignGet: async (key) => ({ url: `https://r2.test/${key}?get`, expiresAt: "2026-12-11T00:05:00.000Z" }),
      exists: async (key) => objects.has(key),
    }),
    log: (line) => void lines.push(line),
    logError: (line) => void errors.push(line),
    newId: () => u(nextId++),
  });
}

const upload = { studentId: STUDENT, name: "score report.pdf", mimeType: "application/pdf", sizeBytes: 1000 };
const exam = { studentId: STUDENT, examLabel: "TOPIK 91", testDate: "2024-04-14", level: 3, totalScore: 152, fileId: null };

/** An upload through the action, with the staged object PUT (`head` overrides what landed). */
async function staged(head: ObjectHead | null = pdf, as = STAFF, studentId = STUDENT) {
  const r = await actions(async () => ({ userId: as })).createPastExamUpload({ ...upload, studentId });
  assert.ok(r.ok);
  if (head) objects.set(`staging/${r.fileId}`, head);
  return r.fileId;
}

// --- createPastExamUpload ---------------------------------------------------------------------------

test("upload: a row keyed under the student's folder and a presigned PUT to staging; no storage key returned", async () => {
  const r = await actions().createPastExamUpload(upload);
  assert.ok(r.ok);
  assert.deepEqual(r, {
    ok: true,
    fileId: r.fileId,
    upload: { url: `https://r2.test/staging/${r.fileId}?sig`, method: "PUT", headers: { "content-type": "application/pdf" }, expiresAt: "2026-12-11T00:10:00.000Z" },
  });
  const row = files.get(r.fileId);
  assert.deepEqual(row, {
    id: r.fileId, studentId: STUDENT, storageKey: `students/${FOLDER}/topik-past/${r.fileId}.pdf`, name: "score report.pdf",
    mimeType: "application/pdf", sizeBytes: 1000, uploadedBy: STAFF, completed: false,
  });
  assert.doesNotMatch(JSON.stringify(r), /students\//);
});

test("upload refusals: INVALID, NOT_FOUND (not a student), UNSUPPORTED_TYPE, FILE_TOO_LARGE, UNAVAILABLE, TOO_MANY_PENDING", async () => {
  const a = actions();
  assert.deepEqual(await a.createPastExamUpload({ ...upload, sizeBytes: 0 }), { ok: false, error: "INVALID" });
  assert.deepEqual(await a.createPastExamUpload({ ...upload, studentId: 99 }), { ok: false, error: "NOT_FOUND" });
  assert.deepEqual(await a.createPastExamUpload({ ...upload, name: "report.docx" }), { ok: false, error: "UNSUPPORTED_TYPE" });
  assert.deepEqual(await a.createPastExamUpload({ ...upload, mimeType: "image/png" }), { ok: false, error: "UNSUPPORTED_TYPE" });
  assert.deepEqual(await a.createPastExamUpload({ ...upload, sizeBytes: 25 * 1024 * 1024 + 1 }), { ok: false, error: "FILE_TOO_LARGE" });
  assert.equal((await a.createPastExamUpload({ ...upload, sizeBytes: 25 * 1024 * 1024 })).ok, true);
  fail.r2Config = true;
  assert.deepEqual(await a.createPastExamUpload(upload), { ok: false, error: "UNAVAILABLE" });
  fail.r2Config = false;
  for (let i = 1; i < 10; i++) assert.equal((await a.createPastExamUpload(upload)).ok, true);
  assert.deepEqual(await a.createPastExamUpload(upload), { ok: false, error: "TOO_MANY_PENDING" });
  assert.equal(files.size, 10);
  // Another student's pending files don't count.
  assert.equal((await a.createPastExamUpload({ ...upload, studentId: OTHER_STUDENT })).ok, true);
});

test("upload sweeps first: swept rows' final and staging objects removed after; a sweep failure never fails the upload", async () => {
  const old = await staged();
  const key = files.get(old)?.storageKey;
  sweepable.add(old);
  const r = await actions().createPastExamUpload(upload);
  assert.ok(r.ok);
  assert.equal(files.has(old), false);
  assert.deepEqual(removed.sort(), [key, `staging/${old}`].sort());
  assert.ok(lines.some((l) => l === "topik_past_exam.sweep removed=1"));
  fail.sweep = true;
  assert.equal((await actions().createPastExamUpload(upload)).ok, true);
  assert.ok(errors.includes("topik_past_exam.sweep_failed"));
});

// --- savePastExam -------------------------------------------------------------------------------------

test("save create with a file: HEAD fits → copy to the final key, row completed, exam linked, staging removed after; ids-only log", async () => {
  const fileId = await staged();
  const r = await actions().savePastExam({ ...exam, fileId });
  assert.ok(r.ok);
  assert.equal(r.replayed, false);
  const key = `students/${FOLDER}/topik-past/${fileId}.pdf`;
  assert.ok(objects.has(key));
  assert.equal(files.get(fileId)?.completed, true);
  assert.deepEqual(exams.get(r.id), { id: r.id, studentId: STUDENT, examLabel: "TOPIK 91", testDate: "2024-04-14", level: 3, totalScore: 152, fileId, version: 1, createdBy: STAFF, updatedBy: null });
  assert.deepEqual(removed, [`staging/${fileId}`]);
  assert.deepEqual(lines, [`topik_past_exam.create actor=${STAFF} exam=${r.id} student=${STUDENT} file=${fileId}`]);
});

test("save create without a file; no level and no total", async () => {
  const r = await actions().savePastExam({ ...exam, level: null, totalScore: null });
  assert.ok(r.ok);
  assert.deepEqual([exams.get(r.id)?.level, exams.get(r.id)?.totalScore, exams.get(r.id)?.fileId], [null, null, null]);
  assert.deepEqual(lines, [`topik_past_exam.create actor=${STAFF} exam=${r.id} student=${STUDENT} file=none`]);
});

test("save: UPLOAD_MISMATCH for a staged object that doesn't fit, a missing (swept) file, another student's file; nothing written", async () => {
  const wrong = await staged({ ...pdf, size: 999 });
  assert.deepEqual(await actions().savePastExam({ ...exam, fileId: wrong }), { ok: false, error: "UPLOAD_MISMATCH" });
  const never = await staged(null);
  assert.deepEqual(await actions().savePastExam({ ...exam, fileId: never }), { ok: false, error: "UPLOAD_MISMATCH" });
  assert.deepEqual(await actions().savePastExam({ ...exam, fileId: u(9999) }), { ok: false, error: "UPLOAD_MISMATCH" });
  const theirs = await staged(pdf, STAFF, OTHER_STUDENT);
  assert.deepEqual(await actions().savePastExam({ ...exam, fileId: theirs }), { ok: false, error: "UPLOAD_MISMATCH" });
  assert.equal(exams.size, 0);
  assert.equal([...files.values()].some((f) => f.completed), false);
});

test("save create twice with the same file: the second is a replay (same staff) — one row; another staff → UPLOAD_MISMATCH", async () => {
  const fileId = await staged();
  const first = await actions().savePastExam({ ...exam, fileId });
  assert.ok(first.ok);
  assert.deepEqual(await actions().savePastExam({ ...exam, fileId }), { ok: true, id: first.id, replayed: true });
  assert.deepEqual(await actions(async () => ({ userId: OTHER_STAFF })).savePastExam({ ...exam, fileId }), { ok: false, error: "UPLOAD_MISMATCH" });
  assert.equal(exams.size, 1);
});

test("save edit: version bump and updater; same fileId keeps the file (no copy, no delete); wrong version → STALE_VERSION", async () => {
  const fileId = await staged();
  const created = await actions().savePastExam({ ...exam, fileId });
  assert.ok(created.ok);
  removed = [];
  const copies = objects.size;
  const r = await actions(async () => ({ userId: OTHER_STAFF })).savePastExam({ ...exam, id: created.id, expectedVersion: 1, level: 4, fileId });
  assert.deepEqual(r, { ok: true, id: created.id, replayed: false });
  assert.deepEqual([exams.get(created.id)?.level, exams.get(created.id)?.version, exams.get(created.id)?.updatedBy], [4, 2, OTHER_STAFF]);
  assert.equal(files.has(fileId), true);
  assert.deepEqual(removed, []);
  assert.equal(objects.size, copies);
  assert.deepEqual(await actions().savePastExam({ ...exam, id: created.id, expectedVersion: 1, fileId }), { ok: false, error: "STALE_VERSION" });
  assert.equal(lines.at(-1), `topik_past_exam.update actor=${OTHER_STAFF} exam=${created.id} student=${STUDENT} file=${fileId}`);
});

test("save edit: studentId is fixed (another student → NOT_FOUND); a deleted exam → NOT_FOUND", async () => {
  const created = await actions().savePastExam(exam);
  assert.ok(created.ok);
  assert.deepEqual(await actions().savePastExam({ ...exam, studentId: OTHER_STUDENT, id: created.id, expectedVersion: 1 }), { ok: false, error: "NOT_FOUND" });
  assert.deepEqual(await actions().savePastExam({ ...exam, id: u(4242), expectedVersion: 1 }), { ok: false, error: "NOT_FOUND" });
  assert.equal(exams.get(created.id)?.studentId, STUDENT);
});

test("save edit: replace the file → old row deleted in the save, its objects removed after; remove the file → null", async () => {
  const first = await staged();
  const created = await actions().savePastExam({ ...exam, fileId: first });
  assert.ok(created.ok);
  const firstKey = files.get(first)?.storageKey;
  const second = await staged();
  removed = [];
  assert.equal((await actions().savePastExam({ ...exam, id: created.id, expectedVersion: 1, fileId: second })).ok, true);
  assert.equal(files.has(first), false);
  assert.equal(exams.get(created.id)?.fileId, second);
  assert.deepEqual(removed.sort(), [`staging/${second}`, firstKey, `staging/${first}`].sort());
  removed = [];
  const secondKey = files.get(second)?.storageKey;
  assert.equal((await actions().savePastExam({ ...exam, id: created.id, expectedVersion: 2, fileId: null })).ok, true);
  assert.equal(exams.get(created.id)?.fileId, null);
  assert.equal(files.has(second), false);
  assert.deepEqual(removed.sort(), [secondKey, `staging/${second}`].sort());
  // Linking a file another exam holds → UPLOAD_MISMATCH.
  const other = await actions().savePastExam({ ...exam, fileId: await staged() });
  assert.ok(other.ok);
  const held = exams.get(other.id)?.fileId ?? null;
  assert.deepEqual(await actions().savePastExam({ ...exam, id: created.id, expectedVersion: 3, fileId: held }), { ok: false, error: "UPLOAD_MISMATCH" });
});

test("save errors: 23503 → UPLOAD_MISMATCH, lock timeout or deadlock → STALE_VERSION, R2 down → UNAVAILABLE; rolled back", async () => {
  const fileId = await staged();
  for (const [error, want] of [
    [{ code: "23503" }, "UPLOAD_MISMATCH"],
    [{ code: "P2010", meta: { driverAdapterError: { cause: { originalCode: "23503" } } } }, "UPLOAD_MISMATCH"],
    // A create has no version to reload: busy rows → UNAVAILABLE ("try again").
    [{ code: "55P03" }, "UNAVAILABLE"],
    [{ code: "40P01" }, "UNAVAILABLE"],
  ] as const) {
    fail.at = { op: "insertExam", error };
    assert.deepEqual(await actions().savePastExam({ ...exam, fileId }), { ok: false, error: want });
  }
  fail.at = undefined;
  assert.equal(files.get(fileId)?.completed, false, "the completed stamp rolled back");
  fail.r2 = true;
  assert.deepEqual(await actions().savePastExam({ ...exam, fileId }), { ok: false, error: "UNAVAILABLE" });
  fail.r2 = false;
  fail.at = { op: "insertExam", error: new Error("boom") };
  await assert.rejects(actions().savePastExam({ ...exam, fileId }));
  assert.equal(exams.size, 0);
});

test("save: INVALID input (future date, extra key, id without version) never touches the store", async () => {
  fail.at = { op: "isStudent", error: new Error("no store access expected") };
  for (const bad of [{ ...exam, testDate: "2999-01-01" }, { ...exam, storageKey: "x" }, { ...exam, id: u(1) }, { ...exam, examLabel: "" }])
    assert.deepEqual(await actions().savePastExam(bad as never), { ok: false, error: "INVALID" });
  fail.at = undefined;
  assert.deepEqual(await actions().savePastExam({ ...exam, studentId: 99 }), { ok: false, error: "NOT_FOUND" });
});

// --- deletePastExam and the view link -----------------------------------------------------------------

test("delete: the exam and its file row go, objects after; twice → NOT_FOUND; lock timeout → STALE_VERSION", async () => {
  const fileId = await staged();
  const created = await actions().savePastExam({ ...exam, fileId });
  assert.ok(created.ok);
  const key = files.get(fileId)?.storageKey;
  removed = [];
  assert.deepEqual(await actions().deletePastExam({ id: created.id }), { ok: true });
  assert.equal(exams.size + files.size, 0);
  assert.deepEqual(removed.sort(), [key, `staging/${fileId}`].sort());
  assert.equal(lines.at(-1), `topik_past_exam.delete actor=${STAFF} exam=${created.id} student=${STUDENT} file=${fileId}`);
  assert.deepEqual(await actions().deletePastExam({ id: created.id }), { ok: false, error: "NOT_FOUND" });
  assert.deepEqual(await actions().deletePastExam({ id: "nope" }), { ok: false, error: "INVALID" });
  const again = await actions().savePastExam(exam);
  assert.ok(again.ok);
  fail.at = { op: "deleteExam", error: { code: "55P03" } };
  assert.deepEqual(await actions().deletePastExam({ id: again.id }), { ok: false, error: "STALE_VERSION" });
});

test("a failed object delete after commit is logged by file id and the action still succeeds", async () => {
  const fileId = await staged();
  const created = await actions().savePastExam({ ...exam, fileId });
  assert.ok(created.ok);
  const remove = r2.remove;
  r2.remove = async () => {
    throw new Error("r2 down");
  };
  try {
    assert.deepEqual(await actions().deletePastExam({ id: created.id }), { ok: true });
  } finally {
    r2.remove = remove;
  }
  assert.ok(errors.includes(`topik_past_exam.object_delete_failed file=${fileId}`));
  assert.equal(errors.some((e) => e.includes("students/")), false, "keys hold the student's name: never logged");
});

test("file link: a 5-minute signed GET of the exam's file; NOT_FOUND without one; UNAVAILABLE when the object is gone", async () => {
  const fileId = await staged();
  const created = await actions().savePastExam({ ...exam, fileId });
  assert.ok(created.ok);
  const link = await actions().pastExamFileLink({ id: created.id });
  assert.deepEqual(link, { ok: true, url: `https://r2.test/students/${FOLDER}/topik-past/${fileId}.pdf?get`, expiresAt: "2026-12-11T00:05:00.000Z" });
  const bare = await actions().savePastExam(exam);
  assert.ok(bare.ok);
  assert.deepEqual(await actions().pastExamFileLink({ id: bare.id }), { ok: false, error: "NOT_FOUND" });
  objects.clear();
  assert.deepEqual(await actions().pastExamFileLink({ id: created.id }), { ok: false, error: "UNAVAILABLE" });
});

// --- GET /api/topik-sessions/past-exams ---------------------------------------------------------------

test("list GET: 401 before any read; page ≥ 1 and studentId positive int; unknown params refused (400); no-store", async () => {
  const asked: [number, number | undefined][] = [];
  const list = async (page: number, studentId?: number) => (asked.push([page, studentId]), { rows: [], total: 0, page, pageSize: 50 });
  const staff = { getStaff: async () => ({ userId: STAFF }), list };
  const denied = await mod.pastExamsResponse(new URLSearchParams("page=1"), { ...staff, getStaff: async () => null });
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("Cache-Control"), "no-store");
  for (const bad of ["page=0", "page=x", "page=1.5", "studentId=0", "studentId=-3", "studentId=abc", "page=1&q=x", "page=1&page=2"]) {
    const r = await mod.pastExamsResponse(new URLSearchParams(bad), staff);
    assert.equal(r.status, 400, bad);
    assert.equal(r.headers.get("Cache-Control"), "no-store");
  }
  assert.deepEqual(asked, []);
  const ok = await mod.pastExamsResponse(new URLSearchParams("page=2&studentId=1240"), staff);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  await mod.pastExamsResponse(new URLSearchParams(""), staff);
  assert.deepEqual(asked, [[2, 1240], [1, undefined]]);
});

test("save edit: a lock timeout or deadlock → STALE_VERSION", async () => {
  const created = await actions().savePastExam(exam);
  assert.ok(created.ok);
  for (const code of ["55P03", "40P01"]) {
    fail.at = { op: "lockFiles", error: { code } };
    assert.deepEqual(await actions().savePastExam({ ...exam, id: created.id, expectedVersion: 1 }), { ok: false, error: "STALE_VERSION" });
  }
});

test("save: the staged object is copied before the transaction; a file another save already moved is not copied again", async () => {
  const fileId = await staged();
  let copies = 0;
  const copy = r2.copy;
  r2.copy = async (...args) => (copies++, copy(...args));
  try {
    const first = await actions().savePastExam({ ...exam, fileId });
    assert.ok(first.ok);
    assert.equal(copies, 1);
    assert.deepEqual(await actions().savePastExam({ ...exam, fileId }), { ok: true, id: first.id, replayed: true });
    assert.equal(copies, 1, "a replay never copies");
  } finally {
    r2.copy = copy;
  }
});

test("SQL sweep: candidates with SKIP LOCKED, one DELETE per row; a row that hits 23503 is skipped, the rest go", async () => {
  const { sqlPastExamStore } = await import("./topik-past-exams");
  const seen: string[] = [];
  const run = async (query: { sql: string; values: unknown[] }) => {
    seen.push(query.sql);
    if (/^\s*SELECT/.test(query.sql)) return [{ id: u(1) }, { id: u(2) }, { id: u(3) }];
    if (query.values.includes(u(2))) throw { code: "P2010", meta: { driverAdapterError: { cause: { originalCode: "23503" } } } };
    return query.values.includes(u(3)) ? [] : [{ id: u(1), storageKey: "k1" }];
  };
  const swept = await sqlPastExamStore(run as never, (fn) => fn(run as never)).sweep();
  assert.deepEqual(swept, [{ id: u(1), storageKey: "k1" }]);
  assert.match(seen[0], /FOR UPDATE SKIP LOCKED/);
  assert.equal(seen.filter((q) => /DELETE FROM topik_past_exam_files/.test(q)).length, 3);
  for (const q of seen.slice(1)) {
    assert.match(q, /SKIP LOCKED/);
    assert.match(q, /interval '24 hours'/);
    assert.match(q, /NOT EXISTS/);
  }
  await assert.rejects(
    sqlPastExamStore((async (q: { sql: string }) => {
      if (/^\s*SELECT/.test(q.sql)) return [{ id: u(1) }];
      throw new Error("down");
    }) as never, (fn) => fn(run as never)).sweep(),
  );
});
