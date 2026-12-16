import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { SendTarget, SendTx } from "./send-for-student";
import type { StudentPush } from "./student-push";

let mod: typeof import("./send-for-student");
let deactivated: typeof import("./student-deactivated");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./send-for-student");
  deactivated = await import("./student-deactivated");
});

// 36.2 Send for student on an in-memory transaction (nothing kept on a refusal or a throw). The SQL
// (settle, stage columns, notification row, file ownership) is send-for-student.db.test.ts.

const STAFF = 7;
const OTHER_STAFF = 8;
const STUDENT = 1868;
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STEP = u(50);
const F1 = u(1);
const F2 = u(2);
const REQ = u(99);

let journey: boolean;
let studentOff: boolean;
let lockTimeout: boolean;
let target: SendTarget | null;
let owned: Map<string, { mimeType: string; sizeBytes: number }>;
let attempts: { id: string; stepId: string; requestId: string; staffId: number; fileIds: string[] }[];
let completed: string[];
let notified: string[];
let pushes: StudentPush[];
let logs: string[];
let resolvedKeys: string[];

const arc = (over: Partial<SendTarget> = {}): SendTarget => ({
  stepId: STEP, taskId: u(60), stepKey: "alien-registration", status: "current",
  config: { formats: ["image", "pdf"], maxFileBytes: 1000, minimumFiles: 1 }, ...over,
});

beforeEach(() => {
  journey = true;
  studentOff = false;
  lockTimeout = false;
  target = arc();
  owned = new Map([[F1, { mimeType: "application/pdf", sizeBytes: 500 }], [F2, { mimeType: "image/jpeg", sizeBytes: 900 }]]);
  attempts = [];
  completed = [];
  notified = [];
  pushes = [];
  logs = [];
  resolvedKeys = [];
});

function store() {
  return {
    async transact<T>(fn: (tx: SendTx) => Promise<T>): Promise<T> {
      const saved = { attempts: [...attempts], completed: [...completed], notified: [...notified] };
      const tx: SendTx = {
        async lockJourney(studentId) {
          assert.equal(studentId, STUDENT);
          if (lockTimeout) throw Object.assign(new Error("lock"), { code: "55P03" });
          if (!journey) return null;
          if (studentOff) throw new deactivated.StudentDeactivatedError();
          return { journeyId: "j-1", activeChecklistId: "c-1", currentStage: "visa", currentStageKey: null };
        },
        async sendTarget(checklistId, stepKey) {
          assert.equal(checklistId, "c-1");
          resolvedKeys.push(stepKey);
          return target && target.stepKey === stepKey ? target : null;
        },
        async attemptByRequest(stepId, requestId) {
          const a = attempts.find((x) => x.stepId === stepId && x.requestId === requestId);
          return a ? { id: a.id, submittedBy: a.staffId, fileKeys: a.fileIds.map((f) => `${f}:`) } : null;
        },
        async lockFiles(at, ids) {
          assert.equal(at.stepId, STEP);
          if (at.staffId !== STAFF) return [];
          return ids.flatMap((id) => {
            const f = owned.get(id);
            return f && !attempts.some((a) => a.fileIds.includes(id)) ? [{ id, ...f }] : [];
          });
        },
        async insertAttempt(a) {
          assert.ok(a.files.every((f) => f.paperId === null), "attempt scope: no papers");
          const id = u(200 + attempts.length);
          attempts.push({ id, stepId: a.stepId, requestId: a.requestId, staffId: a.staffId, fileIds: a.files.map((f) => f.fileId) });
          return id;
        },
        async complete(j, checklistId, stepId) {
          assert.equal(j.journeyId, "j-1");
          assert.equal(checklistId, "c-1");
          completed.push(stepId);
        },
        async notifySent(attemptId, actorId) {
          assert.equal(actorId, STAFF);
          if (notified.includes(attemptId)) return null;
          notified.push(attemptId);
          return `n-${attemptId}`;
        },
        async sentNotification(attemptId) {
          return notified.includes(attemptId) ? { studentId: STUDENT, notificationId: `n-${attemptId}` } : null;
        },
      };
      try {
        return await fn(tx);
      } catch (error) {
        ({ attempts, completed, notified } = saved);
        throw error;
      }
    },
  };
}

const input = (over: Record<string, unknown> = {}) => ({
  studentId: STUDENT, stepKey: "alien-registration", expectedStepId: STEP, files: [F1], requestId: REQ, ...over,
});
const send = (raw: unknown, staffId: number | null = STAFF) =>
  mod.sendForStudent(raw, {
    getStaff: async () => (staffId === null ? null : { userId: staffId }),
    store: store(),
    push: (p) => void pushes.push(p),
    log: (line) => void logs.push(line),
  });

test("sends: the staff attempt, the step completed, staff_sent row and push after commit, an ids-only log", async () => {
  const r = await send(input({ files: [F1, F2] }));
  assert.deepEqual(r, { ok: true, attemptId: u(200), replayed: false });
  assert.deepEqual(attempts, [{ id: u(200), stepId: STEP, requestId: REQ, staffId: STAFF, fileIds: [F1, F2] }]);
  assert.deepEqual(completed, [STEP]);
  assert.deepEqual(notified, [u(200)]);
  assert.deepEqual(pushes, [{ studentId: STUDENT, notificationId: `n-${u(200)}`, actorId: STAFF }]);
  assert.deepEqual(logs, [`send_for_student actor=${STAFF} student=${STUDENT} journey=j-1 step=${STEP} attempt=${u(200)}`]);
});

test("each of the five step keys resolves by key on the active checklist", async () => {
  for (const stepKey of ["tuition-receipt", "embassy-submit", "book-flight", "school-check-in", "alien-registration"]) {
    target = arc({ stepKey });
    attempts = [];
    assert.equal((await send(input({ stepKey, requestId: u(300 + resolvedKeys.length) }))).ok, true, stepKey);
  }
  assert.deepEqual(resolvedKeys, ["tuition-receipt", "embassy-submit", "book-flight", "school-check-in", "alien-registration"]);
});

test("validation: staff only; strict input; topik:register and other keys are INVALID (TOPIK goes through Register)", async () => {
  assert.deepEqual(await send(input(), null), { ok: false, error: "UNAUTHORIZED" });
  for (const bad of [
    input({ stepKey: "topik:register" }),
    input({ stepKey: "passport-copy:upload" }),
    input({ files: [] }),
    input({ files: [F1, F1] }),
    input({ files: [u(1), u(2), u(3), u(4), u(5), u(6)] }),
    input({ expectedStepId: "x" }),
    input({ requestId: undefined }),
    input({ stepId: STEP }),
    input({ studentId: 0 }),
  ])
    assert.deepEqual(await send(bad), { ok: false, error: "INVALID" }, JSON.stringify(bad));
  assert.equal(attempts.length, 0);
});

test("NOT_FOUND: no active journey, or the step is not on the active checklist", async () => {
  journey = false;
  assert.deepEqual(await send(input()), { ok: false, error: "NOT_FOUND" });
  journey = true;
  target = null;
  assert.deepEqual(await send(input()), { ok: false, error: "NOT_FOUND" });
});

test("READ_ONLY for a deactivated student; STALE on a lock timeout; nothing written", async () => {
  studentOff = true;
  assert.deepEqual(await send(input()), { ok: false, error: "READ_ONLY" });
  studentOff = false;
  lockTimeout = true;
  assert.deepEqual(await send(input()), { ok: false, error: "STALE" });
  assert.equal(attempts.length + completed.length + pushes.length, 0);
});

test("STALE: the plan was re-confirmed while the dialog was open (another step id)", async () => {
  target = arc({ stepId: u(51) });
  assert.deepEqual(await send(input()), { ok: false, error: "STALE" });
  assert.equal(attempts.length, 0);
});

test("STEP_NOT_OPEN: locked, completed, submitted or changes_requested (only current sends)", async () => {
  for (const status of ["locked", "completed", "submitted", "changes_requested"]) {
    target = arc({ status });
    assert.deepEqual(await send(input()), { ok: false, error: "STEP_NOT_OPEN" }, status);
  }
  assert.equal(attempts.length, 0);
});

test("the student or another staff member sent first: STEP_NOT_OPEN, nothing written", async () => {
  assert.equal((await send(input())).ok, true);
  target = arc({ status: "completed" });
  assert.deepEqual(await send(input({ requestId: u(98), files: [F2] })), { ok: false, error: "STEP_NOT_OPEN" });
  assert.equal(attempts.length, 1);
});

test("FILE_NOT_OWNED: another staff member's file, an unknown or already-sent file", async () => {
  assert.deepEqual(await send(input({ files: [u(9)] })), { ok: false, error: "FILE_NOT_OWNED" });
  assert.deepEqual(await send(input(), OTHER_STAFF), { ok: false, error: "FILE_NOT_OWNED" });
  assert.equal(attempts.length, 0);
});

test("INVALID: a type outside the step's formats, over its size, fewer than minimumFiles, or a step allowing no type", async () => {
  target = arc({ config: { formats: ["pdf"], maxFileBytes: 1000 } });
  assert.deepEqual(await send(input({ files: [F2] })), { ok: false, error: "INVALID" }, "jpeg on a pdf-only step");
  target = arc({ config: { formats: ["image", "pdf"], maxFileBytes: 600 } });
  assert.deepEqual(await send(input({ files: [F2] })), { ok: false, error: "INVALID" }, "900 bytes over 600");
  target = arc({ config: { formats: ["image", "pdf"], maxFileBytes: 1000, minimumFiles: 2 } });
  assert.deepEqual(await send(input({ files: [F1] })), { ok: false, error: "INVALID" }, "fewer than minimumFiles");
  target = arc({ config: {} });
  assert.deepEqual(await send(input({ files: [F1] })), { ok: false, error: "INVALID" }, "no formats");
  assert.equal(attempts.length, 0);
});

test("replay: the same requestId and files returns the first result, writes nothing twice, re-pushes the stored row", async () => {
  const first = await send(input());
  target = arc({ status: "completed" });
  const again = await send(input());
  assert.deepEqual(again, { ok: true, attemptId: u(200), replayed: true });
  assert.equal(attempts.length, 1);
  assert.deepEqual(completed, [STEP]);
  assert.deepEqual(notified, [u(200)]);
  assert.equal(first.ok && pushes.length, 2);
  assert.deepEqual(pushes[1], pushes[0]);
  assert.equal(logs.length, 1, "a replay logs nothing");
});

test("REQUEST_REUSED: the same requestId with other files or by another staff member", async () => {
  await send(input());
  target = arc({ status: "completed" });
  assert.deepEqual(await send(input({ files: [F2] })), { ok: false, error: "REQUEST_REUSED" });
  assert.deepEqual(await send(input(), OTHER_STAFF), { ok: false, error: "REQUEST_REUSED" });
  assert.equal(attempts.length, 1);
});

test("insertStaffSent: no step title → no row, one ids-only log line", async () => {
  const logged: string[] = [];
  let ran = 0;
  const id = await mod.insertStaffSent(
    { chatFacts: async () => null },
    async () => (ran++, []),
    u(200),
    STAFF,
    (line) => void logged.push(line),
  );
  assert.equal(id, null);
  assert.equal(ran, 0, "nothing inserted");
  assert.deepEqual(logged, [`send_for_student notify=skipped attempt=${u(200)}`]);
});
