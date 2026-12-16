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

// --- 09.5 delete on the transact seam ----------------------------------------------------------------

async function removeWith(answer: (text: string) => unknown[], expectedVersion = 1) {
  const { sqlTopikSessionStore } = await import("./topik-sessions");
  const seen: string[] = [];
  const run = async (query: Sql) => {
    seen.push(query.sql);
    return answer(query.sql);
  };
  const store = sqlTopikSessionStore(run, (fn) => fn(run));
  return { code: await store.remove("3f0c9a52-6a51-4c3e-9b1e-2a8d0f7c1e44", expectedVersion), seen };
}
const removable = (chosen: boolean, version = 1) => (text: string) =>
  /FOR UPDATE/.test(text) ? [{ version }] : /step_records/.test(text) ? [{ chosen }] : /DELETE/.test(text) ? [{ id: "x" }] : [];

test("delete: lock_timeout 5s, row FOR UPDATE, ever-chosen in a later statement, then DELETE", async () => {
  const { code, seen } = await removeWith(removable(false));
  assert.equal(code, "ok");
  const timeout = seen.findIndex((text) => /lock_timeout/.test(text));
  const lock = seen.findIndex((text) => /FOR UPDATE/.test(text));
  const chosen = seen.findIndex((text) => /step_records/.test(text));
  const del = seen.findIndex((text) => /DELETE FROM topik_sessions/.test(text));
  assert.ok(timeout >= 0 && timeout < lock && lock < chosen && chosen < del, seen.join("\n"));
  assert.doesNotMatch(seen[lock], /step_records/);
});

test("delete order: NOT_FOUND, IN_USE before STALE_VERSION; refused ones never DELETE", async () => {
  const none = await removeWith(() => []);
  assert.equal(none.code, "NOT_FOUND");
  for (const [answer, want] of [[removable(true, 5), "IN_USE"], [removable(false, 5), "STALE_VERSION"]] as const) {
    const { code, seen } = await removeWith(answer);
    assert.equal(code, want);
    assert.equal(seen.some((text) => /DELETE/.test(text)), false);
  }
});

test("delete: the trigger's 23001 → IN_USE; 55P03 → STALE (plain or through the Prisma adapter); other errors throw", async () => {
  const errs = (code: string) => [{ code }, { code: "P2010", meta: { driverAdapterError: { cause: { originalCode: code } } } }];
  for (const [code, want] of [["23001", "IN_USE"], ["55P03", "STALE"]] as const) {
    for (const error of errs(code)) {
      const at = code === "23001" ? /DELETE/ : /FOR UPDATE/;
      const out = await removeWith((text) => {
        if (at.test(text)) throw error;
        return removable(false)(text);
      });
      assert.equal(out.code, want);
    }
  }
  await assert.rejects(removeWith((text) => {
    if (/DELETE/.test(text)) throw new Error("boom");
    return removable(false)(text);
  }));
});

// --- 09.4 staff TOPIK writes: recordTopikStudent / recordTopikResult ------------------------------
// The real 09.0 core (recordInTx) on an in-memory transaction that keeps the TOPIK checklist, the
// records and the sessions, and rolls back on a throw like the database would.

type Checklist = import("./checklist-status").Checklist;
type WorkflowStatus = import("./checklist-status").WorkflowStatus;
type RecordRow = import("./step-records").RecordRow;
type TopikStaffTx = import("./topik-sessions").TopikStudentTx;
type StudentResult = import("@/features/topik-calendar/schema").TopikStudentResult;

const STAFF = 7;
const STUDENT = 13;
const TODAY = "2027-05-01";
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STEP = { study: u(1), register: u(2), test: u(3), score: u(4), upload: u(5) } as const;
const KEY: Record<string, string> = {
  [STEP.study]: "topik:study", [STEP.register]: "topik:register", [STEP.test]: "topik:test",
  [STEP.score]: "topik:score", [STEP.upload]: "topik:upload",
};
const UPCOMING = u(201); // test 05-10, score 06-01, active
const FINISHED = u(202); // test 04-01, score 04-20, retired
const WAITING = u(203); // test 04-25, score 05-10, active
const CLOSED = u(204); // registration closed 04-28, test 05-20: staff ignore the close date

type Session = { id: string; label: string | null; testDate: string; scoreReleaseOn: string; retired: boolean };
const sessions: Record<string, Session> = {
  [UPCOMING]: { id: UPCOMING, label: "TOPIK 105", testDate: "2027-05-10", scoreReleaseOn: "2027-06-01", retired: false },
  [FINISHED]: { id: FINISHED, label: "TOPIK 104", testDate: "2027-04-01", scoreReleaseOn: "2027-04-20", retired: true },
  [WAITING]: { id: WAITING, label: null, testDate: "2027-04-25", scoreReleaseOn: "2027-05-10", retired: false },
  [CLOSED]: { id: CLOSED, label: "TOPIK 106", testDate: "2027-05-20", scoreReleaseOn: "2027-06-20", retired: false },
};

const after = (key: string, outcome?: string) => [{ key, state: "completed", ...(outcome ? { outcome } : {}) }];
function topikList(): Checklist {
  const s = (id: string, status: WorkflowStatus, prerequisites: Checklist["steps"][number]["prerequisites"], completion = "manual") => ({
    id, key: KEY[id], taskId: "topik", parentId: null, required: true, completion, prerequisites, status,
  });
  return {
    tasks: [{ id: "topik", key: "topik", stage: "documents", required: true, completion: "children", prerequisites: [], status: "current" }],
    steps: [
      s(STEP.study, "current", []),
      s(STEP.register, "locked", after("topik:study"), "submission"),
      s(STEP.test, "locked", after("topik:register")),
      s(STEP.score, "locked", after("topik:test")),
      s(STEP.upload, "locked", after("topik:score", "target_level_reached"), "review"),
    ],
  };
}

let tl: Checklist;
let recs: RecordRow[];
// 36.2 slip: this staff member's staged files on Register, the staff attempts, staff_sent rows and pushes.
let slipFiles: Map<string, { stepId: string; by: number; mimeType: string; sizeBytes: number }>;
let slipAttempts: { id: string; stepId: string; requestId: string; staffId: number; fileIds: string[] }[];
let sentRows: string[];
let pushes: { studentId: number; notificationId: string; actorId: number }[];
let registerConfig: unknown;
let clock: number;
let hasJourney: boolean;
let lines: string[];

const statusOf = (id: string) => tl.steps.find((s) => s.id === id)?.status;
const setStatus = (id: string, status: WorkflowStatus) => {
  const row = tl.steps.find((s) => s.id === id);
  if (row) row.status = status;
};
const kinds = () => recs.map((r) => `${KEY[r.stepId]} ${r.kind}`);
/** A record written by someone else earlier (the student, or before this test). */
function seed(stepId: string, kind: string, details: Record<string, unknown> = {}, outcome: string | null = null, by = STUDENT) {
  const row: RecordRow = {
    id: u(500 + recs.length), stepId, kind, outcome, details, staffNote: null, recordedBy: by,
    recordedAt: new Date(Date.UTC(2027, 0, 1, 0, clock++)).toISOString(), requestId: u(900 + recs.length),
  };
  recs.push(row);
  return row;
}

const ttx: TopikStaffTx = {
  async lockStudentJourney(studentId) {
    return hasJourney && studentId === STUDENT ? { journeyId: "j-13", activeChecklistId: "c-1", currentStage: "documents", currentStageKey: null } : null;
  },
  async topikSteps() {
    return tl.steps.map(({ id, key, status }) => ({ id, key, status, ...(key === "topik:register" ? { config: registerConfig } : {}) }));
  },
  async lockFiles(at, ids) {
    return ids.flatMap((id) => {
      const f = slipFiles.get(id);
      const sent = slipAttempts.some((a) => a.fileIds.includes(id));
      return f && f.stepId === at.stepId && f.by === at.staffId && at.journeyId === "j-13" && !sent
        ? [{ id, mimeType: f.mimeType, sizeBytes: f.sizeBytes }] : [];
    });
  },
  async insertAttempt(a) {
    assert.ok(a.files.every((f) => f.paperId === null));
    const id = u(700 + slipAttempts.length);
    slipAttempts.push({ id, stepId: a.stepId, requestId: a.requestId, staffId: a.staffId, fileIds: a.files.map((f) => f.fileId) });
    return id;
  },
  async attemptByRequest(stepId, requestId) {
    const a = slipAttempts.find((x) => x.stepId === stepId && x.requestId === requestId);
    return a ? { id: a.id, submittedBy: a.staffId, fileKeys: a.fileIds.map((f) => `${f}:`) } : null;
  },
  async notifySent(attemptId) {
    if (sentRows.includes(attemptId)) return null;
    sentRows.push(attemptId);
    return `n-${attemptId}`;
  },
  async sentNotification(attemptId) {
    return sentRows.includes(attemptId) ? { studentId: STUDENT, notificationId: `n-${attemptId}` } : null;
  },
  async requestRecords(_j, requestId) {
    return recs.filter((r) => r.requestId === requestId).map(({ stepId, kind, details, recordedBy }) => ({ stepKey: KEY[stepId], kind, details, recordedBy }));
  },
  async sessionForShare(id) {
    return sessions[id] ? { ...sessions[id] } : null;
  },
  async lockJourneyOfStep(stepId, studentId) {
    return hasJourney && KEY[stepId] && studentId === STUDENT ? { journeyId: "j-13", activeChecklistId: "c-1", currentStage: "documents", currentStageKey: null } : null;
  },
  async step(_j, stepId) {
    const s = tl.steps.find((x) => x.id === stepId);
    return s ? { id: s.id, key: s.key, kind: "task", taskId: s.taskId, taskKey: "topik", status: s.status, active: true } : null;
  },
  async recordByRequest(stepId, requestId) {
    const row = recs.find((r) => r.stepId === stepId && r.requestId === requestId);
    return row ? { ...row, fileIds: [] } : null;
  },
  async latestRecord(_j, stepKey, kind) {
    return recs.filter((r) => KEY[r.stepId] === stepKey && r.kind === kind).at(-1) ?? null;
  },
  async checklist() {
    return structuredClone(tl);
  },
  attemptCount: async () => 0,
  taskActivity: async () => false,
  staffFileCount: async () => 0,
  topikTarget: async () => ({ level: 2, source: "plan" }),
  visaPapersStatus: async () => null,
  visaPaperCodes: async () => [],
  async insert(r) {
    if (recs.some((x) => x.stepId === r.stepId && x.requestId === r.requestId)) throw new Error("unique (task_step_id, request_id)");
    const row: RecordRow = {
      id: u(500 + recs.length), stepId: r.stepId, kind: r.kind, outcome: r.outcome, details: r.details, staffNote: r.staffNote,
      recordedBy: r.recordedBy, recordedAt: new Date(Date.UTC(2027, 0, 1, 0, clock++)).toISOString(), requestId: r.requestId,
    };
    recs.push(row);
    return row;
  },
  async apply(change) {
    for (const s of change.steps) setStatus(s.id, s.status);
  },
};

async function staffActions(requireStaff: () => Promise<{ userId: number }> = async () => ({ userId: STAFF })) {
  const { createTopikStudentActions } = await import("./topik-sessions");
  return createTopikStudentActions({
    requireStaff,
    store: {
      async transact(fn) {
        const saved = structuredClone({ tl, recs, clock, slipAttempts, sentRows });
        try {
          return await fn(ttx);
        } catch (error) {
          ({ tl, recs, clock, slipAttempts, sentRows } = saved);
          throw error;
        }
      },
    },
    log: (line) => void lines.push(line),
    today: () => TODAY,
    push: (p) => void pushes.push(p),
  });
}

let reqN = 0;
const add = async (input: Record<string, unknown>): Promise<StudentResult> =>
  (await staffActions()).recordTopikStudent({ studentId: STUDENT, requestId: u(3000 + ++reqN), expectedLatestId: null, ...input } as never);
const result = async (input: Record<string, unknown>): Promise<StudentResult> =>
  (await staffActions()).recordTopikResult({ studentId: STUDENT, requestId: u(3000 + ++reqN), expectedLatestId: null, ...input } as never);
const latestId = (kind: string) => recs.filter((r) => r.kind === kind).at(-1)?.id ?? null;

/** Study done and registered for `session` by the student; Test, Score as given. */
function registered(session: string, upTo: "test" | "score" | "upload" = "test") {
  setStatus(STEP.study, "completed");
  seed(STEP.study, "topik_study", { state: "done" });
  setStatus(STEP.register, "completed");
  seed(STEP.register, "topik_registration", { sessionId: session, submissionId: u(77) });
  setStatus(STEP.test, upTo === "test" ? "current" : "completed");
  if (upTo === "test") return;
  seed(STEP.test, "topik_test");
  setStatus(STEP.score, upTo === "score" ? "current" : "completed");
  if (upTo === "upload") {
    seed(STEP.score, "topik_score", { level: 2 }, "target_level_reached");
    setStatus(STEP.upload, "current");
  }
}

function resetTopik() {
  tl = topikList();
  recs = [];
  clock = 0;
  hasJourney = true;
  lines = [];
  slipFiles = new Map();
  slipAttempts = [];
  sentRows = [];
  pushes = [];
  registerConfig = { formats: ["image", "pdf"], maxFileBytes: 1000, minimumFiles: 1 };
}

test("add with Study current: staff topik_study then topik_registration (no slip); Study, Register completed, Test current", async () => {
  resetTopik();
  const r = await add({ sessionId: UPCOMING });
  assert.deepEqual(r, { ok: true, replayed: false });
  assert.deepEqual(kinds(), ["topik:study topik_study", "topik:register topik_registration"]);
  assert.deepEqual(recs[0].details, { state: "done" });
  assert.deepEqual(recs[1].details, { sessionId: UPCOMING });
  assert.ok(recs.every((x) => x.recordedBy === STAFF && x.staffNote === null));
  assert.deepEqual([statusOf(STEP.study), statusOf(STEP.register), statusOf(STEP.test), statusOf(STEP.score)], ["completed", "completed", "current", "locked"]);
  assert.deepEqual(lines, [`topik_student.record actor=${STAFF} journey=j-13 session=${UPCOMING}`]);
});

test("add with Study already done writes no topik_study; the registration close date is ignored", async () => {
  resetTopik();
  setStatus(STEP.study, "completed");
  setStatus(STEP.register, "current");
  seed(STEP.study, "topik_study", { state: "done" });
  assert.deepEqual(await add({ sessionId: CLOSED }), { ok: true, replayed: false });
  assert.deepEqual(kinds(), ["topik:study topik_study", "topik:register topik_registration"]);
});

test("add on a finished (retired) session with a level: Register, Test, Score in one go; reached → Upload current", async () => {
  resetTopik();
  const r = await add({ sessionId: FINISHED, level: 2, totalScore: 151 });
  assert.deepEqual(r, { ok: true, replayed: false });
  assert.deepEqual(kinds(), [
    "topik:study topik_study", "topik:register topik_registration", "topik:test topik_test", "topik:score topik_score",
  ]);
  assert.deepEqual(recs[3].details, { level: 2, totalScore: 151 });
  assert.equal(recs[3].outcome, "target_level_reached");
  assert.equal(new Set(recs.map((x) => x.requestId)).size, 1, "one requestId across the steps");
  assert.deepEqual(tl.steps.map((s) => s.status), ["completed", "completed", "completed", "completed", "current"]);
});

test("add with a level below target: Score stays current (Below target), Upload locked", async () => {
  resetTopik();
  assert.deepEqual(await add({ sessionId: FINISHED, level: 1 }), { ok: true, replayed: false });
  assert.equal(recs.at(-1)?.outcome, "below_target");
  assert.deepEqual([statusOf(STEP.score), statusOf(STEP.upload)], ["current", "locked"]);
});

test("add: a level waits for the test date (Q37, NOT_YET_OPEN opensOn = test date); a missing session → SESSION_NOT_AVAILABLE; nothing written", async () => {
  resetTopik();
  assert.deepEqual(await add({ sessionId: UPCOMING, level: 2 }), { ok: false, error: "NOT_YET_OPEN", opensOn: "2027-05-10" });
  assert.deepEqual(await add({ sessionId: CLOSED, level: 2 }), { ok: false, error: "NOT_YET_OPEN", opensOn: "2027-05-20" });
  assert.deepEqual(await add({ sessionId: u(299) }), { ok: false, error: "SESSION_NOT_AVAILABLE" }, "no such session");
  assert.equal(recs.length, 0);
  assert.equal(statusOf(STEP.study), "current");
});

test("add with no level on any session (NB1): an upcoming one, or a retired one; Test opens, Enter result waits for the test date", async () => {
  resetTopik();
  assert.deepEqual(await add({ sessionId: UPCOMING }), { ok: true, replayed: false }, "test date not yet");
  assert.deepEqual([statusOf(STEP.register), statusOf(STEP.test)], ["completed", "current"]);
  assert.deepEqual(await result({ level: 2 }), { ok: false, error: "NOT_YET_OPEN", opensOn: "2027-05-10" });
  resetTopik();
  assert.deepEqual(await add({ sessionId: FINISHED }), { ok: true, replayed: false }, "retired, results out");
  assert.deepEqual(kinds(), ["topik:study topik_study", "topik:register topik_registration"]);
  assert.deepEqual(await result({ level: 2 }), { ok: true, replayed: false });
  assert.deepEqual([statusOf(STEP.test), statusOf(STEP.score), statusOf(STEP.upload)], ["completed", "completed", "current"]);
});

test("28.2 fix registration: before the test, a new session replaces hers (session only); stale first; a level → ALREADY_REGISTERED", async () => {
  resetTopik();
  registered(UPCOMING);
  const hers = latestId("topik_registration");
  const n = recs.length;
  // A level is no fix: the calendar dialog's old answer, after the stale check.
  assert.deepEqual(await add({ sessionId: CLOSED, level: 2, expectedLatestId: null }), { ok: false, error: "STALE" });
  assert.deepEqual(await add({ sessionId: CLOSED, level: 2, expectedLatestId: hers }), {
    ok: false, error: "ALREADY_REGISTERED", session: { label: "TOPIK 105", testDate: "2027-05-10" },
  });
  assert.deepEqual(await add({ sessionId: CLOSED, expectedLatestId: null }), { ok: false, error: "STALE" });
  assert.equal(recs.length, n);
  assert.deepEqual(await add({ sessionId: CLOSED, expectedLatestId: hers }), { ok: true, replayed: false });
  assert.deepEqual(kinds().slice(n), ["topik:register topik_registration"], "no second topik_study");
  assert.deepEqual(recs.at(-1)?.details, { sessionId: CLOSED });
  assert.equal(recs.at(-1)?.recordedBy, STAFF);
  assert.deepEqual([statusOf(STEP.register), statusOf(STEP.test)], ["completed", "current"]);
});

test("add: ALREADY_REGISTERED (test taken) names her session; CERTIFICATE_HELD names her level; nothing written", async () => {
  resetTopik();
  registered(UPCOMING, "score");
  const n = recs.length;
  assert.deepEqual(await add({ sessionId: CLOSED, expectedLatestId: latestId("topik_registration") }), {
    ok: false, error: "ALREADY_REGISTERED", session: { label: "TOPIK 105", testDate: "2027-05-10" },
  });
  assert.equal(recs.length, n);

  resetTopik();
  for (const id of [STEP.study, STEP.register, STEP.test]) {
    seed(id, "topik_certificate_held");
    setStatus(id, "completed");
  }
  seed(STEP.score, "topik_score", { level: 3 }, "target_level_reached");
  setStatus(STEP.score, "completed");
  setStatus(STEP.upload, "current");
  assert.deepEqual(await add({ sessionId: UPCOMING }), { ok: false, error: "CERTIFICATE_HELD", level: 3 });
  assert.equal(recs.length, 4);
});

test("add after a retake: the old registration is history, the new one goes through", async () => {
  resetTopik();
  registered(FINISHED, "score");
  seed(STEP.score, "topik_score", { level: 1 }, "below_target");
  seed(STEP.score, "topik_retake");
  setStatus(STEP.register, "current");
  setStatus(STEP.test, "locked");
  setStatus(STEP.score, "locked");
  // Record compares the current-cycle registration (none after the retake).
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedLatestId: latestId("topik_registration") }), { ok: false, error: "STALE" });
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedLatestId: null }), { ok: true, replayed: false });
  assert.equal(recs.at(-1)?.kind, "topik_registration");
  assert.equal(statusOf(STEP.test), "current");
});

test("STALE: Record with a registration id it did not see; Result with an old score id", async () => {
  resetTopik();
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedLatestId: u(42) }), { ok: false, error: "STALE" });
  assert.equal(recs.length, 0);
  registered(FINISHED, "score");
  const first = seed(STEP.score, "topik_score", { level: 1 }, "below_target");
  seed(STEP.score, "topik_score", { level: 1, totalScore: 90 }, "below_target");
  assert.deepEqual(await result({ level: 2, expectedLatestId: first.id }), { ok: false, error: "STALE" });
  assert.deepEqual(await result({ level: 2, expectedLatestId: null }), { ok: false, error: "STALE" });
});

test("replay: the same requestId and values return the stored result and write nothing; other values → REQUEST_REUSED", async () => {
  resetTopik();
  const actions = await staffActions();
  const input = { studentId: STUDENT, sessionId: FINISHED, level: 2, totalScore: 150, requestId: u(4001), expectedLatestId: null };
  assert.deepEqual(await actions.recordTopikStudent(input), { ok: true, replayed: false });
  const n = recs.length;
  // A retry after a timeout still sends the old expectedLatestId: the replay runs first.
  assert.deepEqual(await actions.recordTopikStudent(input), { ok: true, replayed: true });
  assert.equal(recs.length, n);
  assert.deepEqual(await actions.recordTopikStudent({ ...input, sessionId: UPCOMING, level: null, totalScore: null }), { ok: false, error: "REQUEST_REUSED" });
  assert.deepEqual(await actions.recordTopikStudent({ ...input, level: 3 }), { ok: false, error: "REQUEST_REUSED" });
  assert.deepEqual(await actions.recordTopikStudent({ ...input, totalScore: null }), { ok: false, error: "REQUEST_REUSED" });
  assert.deepEqual(await actions.recordTopikResult({ studentId: STUDENT, level: 2, totalScore: 150, requestId: u(4001), expectedLatestId: null }), { ok: false, error: "REQUEST_REUSED" });
  const other = await staffActions(async () => ({ userId: STAFF + 1 }));
  assert.deepEqual(await other.recordTopikStudent(input), { ok: false, error: "REQUEST_REUSED" });
  assert.equal(recs.length, n);

  const res = { studentId: STUDENT, level: 1, requestId: u(4002), expectedLatestId: latestId("topik_score") };
  assert.deepEqual(await actions.recordTopikResult(res), { ok: true, replayed: false });
  assert.deepEqual(await actions.recordTopikResult(res), { ok: true, replayed: true });
  assert.deepEqual(await actions.recordTopikResult({ ...res, level: 3 }), { ok: false, error: "REQUEST_REUSED" });
});

test("add with a level between the test date and the score date (Q37) → saved", async () => {
  resetTopik();
  assert.deepEqual(await add({ sessionId: WAITING, level: 2 }), { ok: true, replayed: false });
  assert.deepEqual(tl.steps.map((s) => s.status), ["completed", "completed", "completed", "completed", "current"]);
});

test("result before the test date → NOT_YET_OPEN (opensOn = test date); between the test and score dates → saved", async () => {
  resetTopik();
  registered(UPCOMING);
  assert.deepEqual(await result({ level: 2 }), { ok: false, error: "NOT_YET_OPEN", opensOn: "2027-05-10" });
  assert.equal(recs.some((r) => r.kind === "topik_score"), false);
  resetTopik();
  registered(WAITING);
  assert.deepEqual(await result({ level: 2 }), { ok: true, replayed: false });
  resetTopik();
  registered(FINISHED);
  assert.deepEqual(await result({ level: 2 }), { ok: true, replayed: false });
  assert.deepEqual(kinds().slice(-2), ["topik:test topik_test", "topik:score topik_score"]);
  assert.deepEqual(lines, [`topik_student.result actor=${STAFF} journey=j-13 session=${FINISHED}`]);
  assert.deepEqual([statusOf(STEP.test), statusOf(STEP.score), statusOf(STEP.upload)], ["completed", "completed", "current"]);
});

test("result reached on a current Score → Score completed, Upload current; below target keeps Score current", async () => {
  resetTopik();
  registered(FINISHED, "score");
  assert.deepEqual(await result({ level: 1 }), { ok: true, replayed: false });
  assert.deepEqual([statusOf(STEP.score), statusOf(STEP.upload)], ["current", "locked"]);
  assert.deepEqual(await result({ level: 4, totalScore: 200, expectedLatestId: latestId("topik_score") }), { ok: true, replayed: false });
  assert.deepEqual([statusOf(STEP.score), statusOf(STEP.upload)], ["completed", "current"]);
  assert.equal(kinds().filter((k) => k.endsWith("topik_test")).length, 1, "no second topik_test");
});

test("Passed then staff below target before the certificate is sent → Score current, Upload locked (also from Fix needed)", async () => {
  for (const upload of ["current", "changes_requested"] as const) {
    resetTopik();
    registered(FINISHED, "upload");
    setStatus(STEP.upload, upload);
    assert.deepEqual(await result({ level: 1, expectedLatestId: latestId("topik_score") }), { ok: true, replayed: false });
    assert.deepEqual([statusOf(STEP.score), statusOf(STEP.upload)], ["current", "locked"], upload);
  }
  // A passing correction on a completed Score changes no status.
  resetTopik();
  registered(FINISHED, "upload");
  assert.deepEqual(await result({ level: 3, expectedLatestId: latestId("topik_score") }), { ok: true, replayed: false });
  assert.deepEqual([statusOf(STEP.score), statusOf(STEP.upload)], ["completed", "current"]);
});

test("after the certificate is sent or approved → LATER_STEP_STARTED; nothing written", async () => {
  for (const upload of ["submitted", "completed"] as const) {
    resetTopik();
    registered(FINISHED, "upload");
    setStatus(STEP.upload, upload);
    const n = recs.length;
    assert.deepEqual(await result({ level: 1, expectedLatestId: latestId("topik_score") }), { ok: false, error: "LATER_STEP_STARTED" });
    assert.equal(recs.length, n);
  }
});

test("result with no current-cycle registration (Register open, or held) → STEP_NOT_OPEN", async () => {
  resetTopik();
  assert.deepEqual(await result({ level: 2 }), { ok: false, error: "STEP_NOT_OPEN" });
  registered(FINISHED, "score");
  seed(STEP.score, "topik_retake");
  setStatus(STEP.register, "current");
  setStatus(STEP.test, "locked");
  setStatus(STEP.score, "locked");
  assert.deepEqual(await result({ level: 2 }), { ok: false, error: "STEP_NOT_OPEN" });
  assert.equal(recs.at(-1)?.kind, "topik_retake");
});

test("no active journey or no TOPIK task → NOT_FOUND; bad input → INVALID; nothing written", async () => {
  resetTopik();
  hasJourney = false;
  assert.deepEqual(await add({ sessionId: UPCOMING }), { ok: false, error: "NOT_FOUND" });
  assert.deepEqual(await result({ level: 2 }), { ok: false, error: "NOT_FOUND" });
  hasJourney = true;
  tl = { ...tl, steps: tl.steps.filter((s) => s.id !== STEP.upload) };
  assert.deepEqual(await add({ sessionId: UPCOMING }), { ok: false, error: "NOT_FOUND" });
  resetTopik();
  for (const bad of [
    { sessionId: UPCOMING, level: 7 },
    { sessionId: UPCOMING, level: 0 },
    { sessionId: UPCOMING, level: 2.5 },
    { sessionId: FINISHED, level: 2, totalScore: 301 },
    { sessionId: FINISHED, totalScore: 100 },
    { sessionId: "not-a-uuid" },
    { sessionId: UPCOMING, studentId: "13" },
    { sessionId: UPCOMING, requestId: "x" },
    { sessionId: UPCOMING, stepId: STEP.register },
  ])
    assert.deepEqual(await add(bad), { ok: false, error: "INVALID" }, JSON.stringify(bad));
  assert.deepEqual(await result({ level: null }), { ok: false, error: "INVALID" });
  assert.equal(recs.length, 0);
});

test("the core: shared TOPIK kinds only through the 09.4 actions (recordStepOutcome and plain recordInTx → INVALID)", async () => {
  resetTopik();
  const { recordInTx, recordStepOutcome } = await import("./step-records");
  setStatus(STEP.study, "completed");
  setStatus(STEP.register, "completed");
  setStatus(STEP.test, "completed");
  setStatus(STEP.score, "current");
  const input = {
    stepId: STEP.score, kind: "topik_score", outcome: "target_level_reached", details: { level: 3 },
    requestId: u(5001), expectedLatestId: null, studentId: STUDENT,
  };
  assert.deepEqual(await recordStepOutcome(input, { getStaff: async () => ({ userId: STAFF }), store: { transact: (fn) => fn(ttx) } }), { ok: false, code: "INVALID" });
  assert.deepEqual(await recordInTx(ttx, input, STAFF), { ok: false, code: "INVALID" });
  assert.deepEqual(await recordInTx(ttx, { ...input, kind: "tb_hospital", outcome: null, details: { hospitalId: "h" } }, STAFF, { sharedKind: true }), { ok: false, code: "INVALID" });
  assert.deepEqual(await recordInTx(ttx, { ...input, details: { level: 3, enteredBy: "staff" } }, STAFF, { sharedKind: true }), { ok: false, code: "INVALID" });
  assert.equal(recs.length, 0);
});

// --- 09.4 reads: Students table and search --------------------------------------------------------

test("students GET: 401 without staff before any read; session and page params are validated", async () => {
  const { topikStudentsResponse } = await import("./topik-sessions");
  const asked: unknown[] = [];
  const reader = {
    async students(session: string | undefined, page: number, today: string) {
      asked.push({ session, page, today });
      return { today, sessionId: session ?? null, sessions: [], rows: [], total: 0, page, pageSize: 50 };
    },
  };
  const deps = (staff: boolean) => ({ getStaff: async () => (staff ? { userId: 1 } : null), reader, today: () => TODAY });
  const denied = await topikStudentsResponse(new URLSearchParams(), deps(false));
  assert.equal(denied.status, 401);
  assert.equal(asked.length, 0);
  const ok = await topikStudentsResponse(new URLSearchParams(`session=${UPCOMING.toUpperCase()}&page=2`), deps(true));
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  await topikStudentsResponse(new URLSearchParams("session=all&page=-3"), deps(true));
  await topikStudentsResponse(new URLSearchParams("session=x'or'1&page=abc"), deps(true));
  assert.deepEqual(asked, [
    { session: UPCOMING, page: 2, today: TODAY },
    { session: "all", page: 1, today: TODAY },
    { session: undefined, page: 1, today: TODAY },
  ]);
});

test("search GET: staff only; q trimmed, 2–100 characters, else no rows without a read", async () => {
  const { topikStudentSearchResponse } = await import("./topik-sessions");
  const asked: string[] = [];
  const reader = { search: async (q: string) => (asked.push(q), { rows: [] }), searchAny: async () => ({ rows: [] }) };
  assert.equal((await topikStudentSearchResponse(new URLSearchParams("q=aye"), { getStaff: async () => null, reader })).status, 401);
  const staff = { getStaff: async () => ({ userId: 1 }), reader };
  for (const q of ["", "a", "  a  ", "x".repeat(101)])
    assert.deepEqual(await (await topikStudentSearchResponse(new URLSearchParams({ q }), staff)).json(), { rows: [] });
  await topikStudentSearchResponse(new URLSearchParams({ q: "  50%_off " }), staff);
  assert.deepEqual(asked, ["50%_off"]);
});

test("09.5 search GET ?for=pastExam: any active student (searchAny), same q rule; other for values → no rows", async () => {
  const { topikStudentSearchResponse } = await import("./topik-sessions");
  const asked: string[] = [];
  const reader = {
    search: async (q: string) => (asked.push(`topik:${q}`), { rows: [] }),
    searchAny: async (q: string) => (asked.push(`any:${q}`), { rows: [] }),
  };
  const staff = { getStaff: async () => ({ userId: 1 }), reader };
  assert.equal((await topikStudentSearchResponse(new URLSearchParams("q=aye&for=pastExam"), { ...staff, getStaff: async () => null })).status, 401);
  await topikStudentSearchResponse(new URLSearchParams("q= aye &for=pastExam"), staff);
  await topikStudentSearchResponse(new URLSearchParams("q=a&for=pastExam"), staff);
  assert.deepEqual(await (await topikStudentSearchResponse(new URLSearchParams("q=aye&for=other"), staff)).json(), { rows: [] });
  assert.deepEqual(asked, ["any:aye"]);
});

test("09.5 searchAny: active student-role users only, no journey or TOPIK join, 20 rows, blocked null", async () => {
  const { sqlTopikStudentReader } = await import("./topik-sessions");
  let seen: { sql: string; values: unknown[] } | null = null;
  const reader = sqlTopikStudentReader(async (query) => {
    seen = query as unknown as { sql: string; values: unknown[] };
    return [{ studentId: 1240, name: "Aye", email: "a@x" }, { studentId: 5, name: null, email: "b@x" }];
  });
  const out = await reader.searchAny("50%_off");
  const q = seen as unknown as { sql: string; values: unknown[] };
  assert.ok(q.values.includes("%50\\%\\_off%"));
  assert.match(q.sql, /u\.role = 'student'/);
  assert.match(q.sql, /u\."deactivatedAt" IS NULL/);
  assert.match(q.sql, /LIMIT 20/);
  assert.doesNotMatch(q.sql, /student_journeys|task_key/);
  assert.deepEqual(out, {
    rows: [
      { studentId: 1240, name: "Aye", email: "a@x", registrationId: null, blocked: null },
      { studentId: 5, name: "", email: "b@x", registrationId: null, blocked: null },
    ],
  });
});

test("search escapes % and _ in ILIKE and caps at 20 rows; blocked as the actions would refuse", async () => {
  const { sqlTopikStudentReader } = await import("./topik-sessions");
  let seen: { sql: string; values: unknown[] } | null = null;
  const base = { email: "x@x", registrationId: null, sessionLabel: null, sessionTestDate: null, held: false, level: null, taskStatus: "current", studyStatus: "current", registerStatus: "locked" };
  const reader = sqlTopikStudentReader(async (query) => {
    seen = query as unknown as { sql: string; values: unknown[] };
    return [
      { ...base, studentId: 1, name: "Aye" },
      { ...base, studentId: 2, name: "Bo", registrationId: u(9), sessionLabel: "TOPIK 105", sessionTestDate: "2027-05-10", studyStatus: "completed", registerStatus: "completed" },
      { ...base, studentId: 3, name: null, held: true, level: 3, studyStatus: "completed", registerStatus: "completed" },
      { ...base, studentId: 4, name: "Locked task", taskStatus: "locked" },
      { ...base, studentId: 5, name: "Study locked", studyStatus: "locked" },
      { ...base, studentId: 6, name: "Register open", studyStatus: "completed", registerStatus: "current" },
      { ...base, studentId: 7, name: "Completed, no current registration", studyStatus: "completed", registerStatus: "completed" },
    ];
  });
  const out = await reader.search("50%_off");
  assert.ok(seen);
  const q = seen as { sql: string; values: unknown[] };
  assert.ok(q.values.includes("%50\\%\\_off%"));
  assert.match(q.sql, /LIMIT 20/);
  assert.match(q.sql, /u\.role = 'student'/);
  assert.match(q.sql, /u\."deactivatedAt" IS NULL/);
  assert.match(q.sql, /t\.task_key = 'topik'/);
  assert.deepEqual(out.rows.map((r) => r.blocked), [
    null,
    { reason: "ALREADY_REGISTERED", session: { label: "TOPIK 105", testDate: "2027-05-10" } },
    { reason: "CERTIFICATE_HELD", level: 3 },
    { reason: "NOT_OPEN" },
    { reason: "NOT_OPEN" },
    null,
    { reason: "NOT_OPEN" },
  ]);
  assert.deepEqual(out.rows.map((r) => r.registrationId), [null, u(9), null, null, null, null, null]);
  assert.equal(out.rows[2].name, "");
});

test("a Students row: result derived against her current target, entered by the score's writer, result gate", async () => {
  const { toStudentRow } = await import("./topik-sessions");
  const base = {
    studentId: 13, name: "Aye", sessionId: FINISHED, label: "TOPIK 104", testDate: "2027-04-01", scoreReleaseOn: "2027-04-20",
    retired: true, scoreId: u(1), scoreDetails: { level: 2, totalScore: 140 }, writerRole: "admin", writerName: "Daw Hla",
    recordedAt: "2027-04-21T00:00:00.000Z", plan: "Level 3", program: null, route: null, certificateSent: false,
  };
  const row = toStudentRow(base, TODAY);
  assert.deepEqual(
    { level: row.level, total: row.totalScore, result: row.result, by: row.enteredBy, open: row.resultOpen },
    { level: 2, total: 140, result: "below_target", by: { role: "staff", name: "Daw Hla" }, open: true },
  );
  assert.equal(toStudentRow({ ...base, plan: "Level 2" }, TODAY).result, "passed");
  assert.equal(toStudentRow({ ...base, plan: null }, TODAY).result, "passed", "no target → passed");
  const none = toStudentRow({ ...base, scoreId: null, scoreDetails: null, writerRole: "student", writerName: "Aye" }, "2027-03-31");
  // Q37: open from the test date (04-01), before the score date (04-20).
  assert.equal(toStudentRow(base, "2027-04-01").resultOpen, true);
  assert.deepEqual(
    { level: none.level, total: none.totalScore, result: none.result, by: none.enteredBy, open: none.resultOpen },
    { level: null, total: null, result: null, by: { role: "student" }, open: false },
  );
});

// 16.1: the journey lock throws for a deactivated student; the save rolls back and answers the code.
test("16.1: Record student and Enter result on a deactivated student → STUDENT_DEACTIVATED, nothing written", async () => {
  const { StudentDeactivatedError } = await import("./student-active");
  const original = ttx.lockStudentJourney;
  ttx.lockStudentJourney = async () => {
    throw new StudentDeactivatedError();
  };
  try {
    const before = recs.length;
    assert.deepEqual(await add({ sessionId: UPCOMING }), { ok: false, error: "STUDENT_DEACTIVATED" });
    assert.deepEqual(await result({ level: 2 }), { ok: false, error: "STUDENT_DEACTIVATED" });
    assert.equal(recs.length, before);
    assert.deepEqual(lines, []);
  } finally {
    ttx.lockStudentJourney = original;
  }
});

// --- 36.2 the optional registration slip (feature doc 36 "36.2", TOPIK) ------------------------------

const SLIP = u(801);
const SLIP2 = u(802);
const stage = (id: string, over: Partial<{ stepId: string; by: number; mimeType: string; sizeBytes: number }> = {}) =>
  slipFiles.set(id, { stepId: STEP.register, by: STAFF, mimeType: "application/pdf", sizeBytes: 500, ...over });
/** Study done, Register current (the student has not registered). */
function registerOpen() {
  setStatus(STEP.study, "completed");
  seed(STEP.study, "topik_study", { state: "done" });
  setStatus(STEP.register, "current");
}

test("36.2 Register with a slip: the staff attempt first, then the registration carrying only its id; staff_sent + push after", async () => {
  resetTopik();
  registerOpen();
  stage(SLIP);
  const r = await add({ sessionId: UPCOMING, expectedStepId: STEP.register, files: [SLIP] });
  assert.deepEqual(r, { ok: true, replayed: false });
  assert.deepEqual(slipAttempts.map((a) => [a.stepId, a.staffId, a.fileIds]), [[STEP.register, STAFF, [SLIP]]]);
  const reg = recs.at(-1);
  assert.equal(reg?.kind, "topik_registration");
  assert.deepEqual(reg?.details, { sessionId: UPCOMING, submissionId: slipAttempts[0].id });
  assert.deepEqual([statusOf(STEP.register), statusOf(STEP.test)], ["completed", "current"]);
  assert.deepEqual(sentRows, [slipAttempts[0].id]);
  assert.deepEqual(pushes, [{ studentId: STUDENT, notificationId: `n-${slipAttempts[0].id}`, actorId: STAFF }]);
  assert.match(lines.at(-1) ?? "", new RegExp(`attempt=${slipAttempts[0].id}$`));
});

test("36.2 Register without a slip: no attempt, no staff_sent (as 09.4); expectedStepId still checked", async () => {
  resetTopik();
  registerOpen();
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: u(9) }), { ok: false, error: "STALE" });
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: STEP.register }), { ok: true, replayed: false });
  assert.deepEqual(recs.at(-1)?.details, { sessionId: UPCOMING });
  assert.equal(slipAttempts.length + sentRows.length + pushes.length, 0);
});

test("36.2 a past session with a level and a slip: Register, Test and Score written", async () => {
  resetTopik();
  registerOpen();
  stage(SLIP);
  assert.deepEqual(await add({ sessionId: FINISHED, level: 2, expectedStepId: STEP.register, files: [SLIP] }), { ok: true, replayed: false });
  assert.deepEqual(kinds().slice(-3), ["topik:register topik_registration", "topik:test topik_test", "topik:score topik_score"]);
  assert.equal(statusOf(STEP.upload), "current");
});

test("36.2 Change session with a slip in the fix window: the session replaced and the slip attempt written", async () => {
  resetTopik();
  registered(UPCOMING);
  stage(SLIP);
  const hers = latestId("topik_registration");
  assert.deepEqual(await add({ sessionId: CLOSED, expectedLatestId: hers, expectedStepId: STEP.register, files: [SLIP] }), { ok: true, replayed: false });
  assert.deepEqual(recs.at(-1)?.details, { sessionId: CLOSED, submissionId: slipAttempts[0].id });
  assert.equal(sentRows.length, 1);
});

test("36.2 the 09.4 checks come first: held, test done, stale and a level before the date refuse with no attempt", async () => {
  resetTopik();
  registered(UPCOMING, "score");
  stage(SLIP);
  const hers = latestId("topik_registration");
  assert.equal((await add({ sessionId: CLOSED, expectedLatestId: hers, expectedStepId: STEP.register, files: [SLIP] })).ok, false);
  resetTopik();
  registerOpen();
  stage(SLIP);
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedLatestId: u(42), expectedStepId: STEP.register, files: [SLIP] }), { ok: false, error: "STALE" });
  assert.deepEqual(await add({ sessionId: UPCOMING, level: 2, expectedStepId: STEP.register, files: [SLIP] }), {
    ok: false, error: "NOT_YET_OPEN", opensOn: "2027-05-10",
  });
  assert.equal(slipAttempts.length + sentRows.length, 0);
});

test("36.2 FILE_NOT_OWNED: another staff member's file, a student draft, a file on another step, an unknown id; no rows", async () => {
  resetTopik();
  registerOpen();
  stage(SLIP, { by: STAFF + 1 });
  stage(SLIP2, { by: STUDENT });
  stage(u(803), { stepId: STEP.upload });
  const n = recs.length;
  for (const f of [SLIP, SLIP2, u(803), u(804)])
    assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: STEP.register, files: [f] }), { ok: false, error: "FILE_NOT_OWNED" }, f);
  assert.equal(recs.length, n, "the topik_study and registration rolled back too");
  assert.equal(slipAttempts.length + sentRows.length, 0);
});

test("36.2 INVALID: the slip outside the step's formats or size, fewer than minimumFiles; files without expectedStepId", async () => {
  resetTopik();
  registerOpen();
  stage(SLIP, { mimeType: "image/jpeg" });
  stage(SLIP2, { sizeBytes: 5000 });
  registerConfig = { formats: ["pdf"], maxFileBytes: 1000, minimumFiles: 1 };
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: STEP.register, files: [SLIP] }), { ok: false, error: "INVALID" });
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: STEP.register, files: [SLIP2] }), { ok: false, error: "INVALID" });
  stage(u(805));
  registerConfig = { formats: ["pdf"], maxFileBytes: 1000, minimumFiles: 2 };
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: STEP.register, files: [u(805)] }), { ok: false, error: "INVALID" });
  for (const bad of [
    { sessionId: UPCOMING, files: [u(805)] },
    { sessionId: UPCOMING, expectedStepId: STEP.register, files: [] },
    { sessionId: UPCOMING, expectedStepId: STEP.register, files: [u(805), u(805)] },
    { sessionId: UPCOMING, expectedStepId: STEP.register, files: [u(1), u(2), u(3), u(4), u(5), u(6)] },
  ])
    assert.deepEqual(await add(bad), { ok: false, error: "INVALID" }, JSON.stringify(bad));
  assert.equal(slipAttempts.length, 0);
});

test("36.2 first Register (Study current, Register locked): Study done, the registration with the slip's id, staff_sent", async () => {
  resetTopik();
  stage(SLIP);
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: STEP.register, files: [SLIP] }), { ok: true, replayed: false });
  assert.deepEqual(kinds(), ["topik:study topik_study", "topik:register topik_registration"]);
  assert.deepEqual(recs.at(-1)?.details, { sessionId: UPCOMING, submissionId: slipAttempts[0].id });
  assert.deepEqual([statusOf(STEP.study), statusOf(STEP.register), statusOf(STEP.test)], ["completed", "completed", "current"]);
  assert.deepEqual(sentRows, [slipAttempts[0].id]);
  assert.equal(pushes.length, 1);
});

test("36.2 a slip with Register locked and Study not current → STEP_NOT_OPEN; nothing written", async () => {
  resetTopik();
  setStatus(STEP.study, "locked");
  stage(SLIP);
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: STEP.register, files: [SLIP] }), { ok: false, error: "STEP_NOT_OPEN" });
  assert.equal(recs.length + slipAttempts.length + sentRows.length, 0);
});

test("36.2 replay with a slip: same files → replayed and the stored row pushed again; other files, none, or another staff → REQUEST_REUSED", async () => {
  resetTopik();
  registerOpen();
  stage(SLIP);
  stage(SLIP2);
  const actions = await staffActions();
  const input = { studentId: STUDENT, sessionId: UPCOMING, requestId: u(4101), expectedLatestId: null, expectedStepId: STEP.register, files: [SLIP] };
  assert.deepEqual(await actions.recordTopikStudent(input), { ok: true, replayed: false });
  const n = recs.length;
  assert.deepEqual(await actions.recordTopikStudent(input), { ok: true, replayed: true });
  assert.equal(pushes.length, 2);
  assert.deepEqual(await actions.recordTopikStudent({ ...input, files: [SLIP2] }), { ok: false, error: "REQUEST_REUSED" });
  const noSlip = { studentId: STUDENT, sessionId: UPCOMING, requestId: u(4101), expectedLatestId: null, expectedStepId: STEP.register };
  assert.deepEqual(await actions.recordTopikStudent(noSlip), { ok: false, error: "REQUEST_REUSED" }, "a call without files never replays one with files");
  const other = await staffActions(async () => ({ userId: STAFF + 1 }));
  assert.deepEqual(await other.recordTopikStudent(input), { ok: false, error: "REQUEST_REUSED" });
  assert.equal(recs.length, n);
  assert.equal(slipAttempts.length, 1);

  // A slip-less registration replayed with files is reused too.
  resetTopik();
  registerOpen();
  stage(SLIP);
  const plain = { studentId: STUDENT, sessionId: UPCOMING, requestId: u(4102), expectedLatestId: null };
  assert.deepEqual(await actions.recordTopikStudent(plain), { ok: true, replayed: false });
  assert.deepEqual(await actions.recordTopikStudent({ ...plain, expectedStepId: STEP.register, files: [SLIP] }), { ok: false, error: "REQUEST_REUSED" });
});

test("36.2 after a retake reopened Register, the old cycle's slip attempt is ignored", async () => {
  resetTopik();
  registered(FINISHED, "score");
  slipAttempts.push({ id: u(790), stepId: STEP.register, requestId: u(4200), staffId: STAFF, fileIds: [u(899)] });
  seed(STEP.score, "topik_retake");
  setStatus(STEP.register, "current");
  setStatus(STEP.test, "locked");
  setStatus(STEP.score, "locked");
  stage(SLIP);
  assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: STEP.register, files: [SLIP] }), { ok: true, replayed: false });
  assert.equal(recs.at(-1)?.details.submissionId, slipAttempts.at(-1)?.id);
});

test("36.2 a slip whose Register task can't be read → NOT_FOUND before any write (no topik_study, no attempt)", async () => {
  resetTopik();
  stage(SLIP);
  const original = ttx.step;
  // Only the Register step's read fails (the Study write still reads its own step).
  ttx.step = async (j, stepId) => (stepId === STEP.register ? null : original(j, stepId));
  try {
    assert.deepEqual(await add({ sessionId: UPCOMING, expectedStepId: STEP.register, files: [SLIP] }), { ok: false, error: "NOT_FOUND" });
    assert.deepEqual(kinds(), []);
    assert.equal(statusOf(STEP.study), "current");
    assert.equal(slipAttempts.length + sentRows.length + pushes.length, 0);
  } finally {
    ttx.step = original;
  }
});
