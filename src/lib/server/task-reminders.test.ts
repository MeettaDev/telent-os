// 27.2 Remind: the two actions on a fake store (no database, no FCM).
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import type { ChecklistStep, ChecklistTask } from "@/features/students/types/checklist";
import type { StudentPush } from "./student-push";
import { testEnv } from "./auth-test-utils";
import type { ReminderRow, TaskReminderStore } from "./task-reminders";

let createTaskReminderActions: typeof import("./task-reminders").createTaskReminderActions;
before(async () => {
  Object.assign(process.env, testEnv);
  ({ createTaskReminderActions } = await import("./task-reminders"));
});

const STUDENT = 42;
const STAFF = { userId: 7 };
const TASK = "5b0c1e7a-3a8e-4d55-9a57-0d5d2f1c9b10";
const OTHER_TASK = "9e1f8c2d-0b4a-4e6f-8d1c-2a3b4c5d6e7f";
const KEY = "c0ffee00-1234-4abc-8def-0123456789ab";

const step = (stepKey: string, status: ChecklistStep["status"]): ChecklistStep => ({
  id: stepKey,
  stepKey,
  kind: "upload",
  actor: "student",
  status,
  dueAt: null,
  completedAt: null,
  content: { title: { en: stepKey, mm: "" } },
  papers: [],
  opensOn: null,
  steps: [],
});
const JOURNEY = { currentStage: "visa", order: ["consultation", "documents", "application", "visa", "arrival", "study"] };
const found = (task: ChecklistTask | null, deactivated = false) => ({ deactivated, task, journey: task ? JOURNEY : null });
const todo = (patch: Partial<ChecklistTask> = {}): ChecklistTask => ({
  id: TASK,
  taskKey: "passport-copy",
  stage: "documents",
  status: "current",
  dueAt: null,
  completedAt: null,
  content: { title: { en: "Passport", mm: "ပတ်စ်ပို့" } },
  steps: [step("passport-copy:scan", "completed"), step("passport-copy:upload", "current")],
  latestAttempt: null,
  skip: null,
  ...patch,
});

function setup(o: {
  staff?: typeof STAFF | null;
  stored?: string | { taskId: string; stepKey: string | null } | null;
  /** The student-scoped task_steps join's key for (taskId, stepId); null when none. */
  stepKeys?: Record<string, string>;
  active?: Awaited<ReturnType<TaskReminderStore["activeTask"]>>;
  inserted?: string | null;
  fail?: keyof TaskReminderStore;
} = {}) {
  const rows: ReminderRow[] = [];
  const pushes: StudentPush[] = [];
  const logs: string[] = [];
  const infoCalls: Parameters<TaskReminderStore["info"]>[] = [];
  const boom = (name: keyof TaskReminderStore) => {
    if (o.fail === name) throw Object.assign(new Error("relation secret_table: value 'x@y.z'"), { code: "P2010" });
  };
  const store: TaskReminderStore = {
    async replay() {
      boom("replay");
      return typeof o.stored === "string" ? { taskId: o.stored, stepKey: null } : (o.stored ?? null);
    },
    async stepKeyOf(_studentId, taskId, stepId) {
      boom("stepKeyOf");
      return o.stepKeys?.[`${taskId}/${stepId}`] ?? null;
    },
    async activeTask() {
      boom("activeTask");
      return o.active === undefined ? found(todo()) : o.active;
    },
    async insert(row) {
      boom("insert");
      rows.push(row);
      return o.inserted === undefined ? "123" : o.inserted;
    },
    async info(...args) {
      boom("info");
      infoCalls.push(args);
      return { lastAt: "2026-12-15T04:12:33.120Z", lastByName: "Aye Aye", notifyTasks: false };
    },
  };
  const actions = createTaskReminderActions({
    getStaff: async () => (o.staff === undefined ? STAFF : o.staff),
    store,
    push: (p) => void pushes.push(p),
    log: (line) => logs.push(line),
  });
  return { actions, rows, pushes, logs, infoCalls };
}

const input = { studentId: STUDENT, taskId: TASK, requestKey: KEY };

describe("remindTask", () => {
  it("writes the reminder from the database's task and pushes that row once", async () => {
    const { actions, rows, pushes } = setup();
    assert.deepEqual(await actions.remindTask(input), { ok: true });
    assert.deepEqual(rows, [
      {
        studentId: STUDENT,
        actorId: STAFF.userId,
        dedupeKey: `remind-${KEY}`,
        payload: { taskId: TASK, title: { en: "Passport", mm: "ပတ်စ်ပို့" } },
        target: { kind: "task", id: TASK, stageKey: "documents", stepKey: "passport-copy:upload" },
      },
    ]);
    assert.deepEqual(pushes, [{ studentId: STUDENT, notificationId: "123", actorId: STAFF.userId }]);
  });

  it("targets the first step when every step is approved, and the stage when there are none", async () => {
    const done = setup({
      active: found(todo({ steps: [step("a", "completed"), step("b", "completed")] })),
    });
    await done.actions.remindTask(input);
    assert.equal(done.rows[0].target.stepKey, "a");
    const bare = setup({ active: found(todo({ steps: [] })) });
    await bare.actions.remindTask(input);
    assert.deepEqual(bare.rows[0].target, { kind: "task", id: TASK, stageKey: "documents" });
  });

  it("cuts a filled title over 200 code points to 200 with an ellipsis (the payload-title CHECK)", async () => {
    const long = "가".repeat(150) + "😀".repeat(60);
    const { actions, rows } = setup({
      active: found(todo({ content: { title: { en: "a".repeat(201), mm: long } } })),
    });
    assert.deepEqual(await actions.remindTask(input), { ok: true });
    const { en, mm } = rows[0].payload.title;
    assert.equal(en, "a".repeat(199) + "…");
    assert.equal(mm, "가".repeat(150) + "😀".repeat(49) + "…");
    const exact = setup({ active: found(todo({ content: { title: { en: "b".repeat(200), mm: "" } } })) });
    await exact.actions.remindTask(input);
    assert.deepEqual(exact.rows[0].payload.title, { en: "b".repeat(200), mm: "" });
  });

  it("reads uppercase uuids as lowercase: the key fits the dedupe CHECK and a replay matches", async () => {
    const upper = { ...input, taskId: TASK.toUpperCase(), requestKey: KEY.toUpperCase() };
    const { actions, rows } = setup();
    assert.deepEqual(await actions.remindTask(upper), { ok: true });
    assert.equal(rows[0].dedupeKey, `remind-${KEY}`);
    const replay = setup({ stored: TASK });
    assert.deepEqual(await replay.actions.remindTask(upper), { ok: true });
    assert.deepEqual(replay.rows, []);
  });

  it("a deactivated student with no active checklist is STUDENT_DEACTIVATED, not NOT_FOUND", async () => {
    const { actions, rows } = setup({ active: found(null, true) });
    assert.deepEqual(await actions.remindTask(input), { ok: false, error: "STUDENT_DEACTIVATED" });
    assert.deepEqual(rows, []);
  });

  it("refuses without a staff session, and on input that is not exactly the contract", async () => {
    const none = setup({ staff: null });
    assert.deepEqual(await none.actions.remindTask(input), { ok: false, error: "FORBIDDEN" });
    const { actions, rows } = setup();
    for (const bad of [
      { ...input, studentId: 0 },
      { ...input, studentId: 1.5 },
      { ...input, taskId: "passport" },
      { ...input, requestKey: "1" },
      { ...input, title: { en: "Hacked", mm: "" } },
      null,
    ])
      assert.deepEqual(await actions.remindTask(bad), { ok: false, error: "INVALID" });
    assert.deepEqual(rows, []);
  });

  it("a replay of the same task answers ok with no row or push; the key on another task is INVALID", async () => {
    // The student sent the task since: the replay still answers ok (replay before the To do rule).
    const same = setup({ stored: TASK, active: found(todo({ status: "submitted" })) });
    assert.deepEqual(await same.actions.remindTask(input), { ok: true });
    assert.deepEqual([same.rows, same.pushes], [[], []]);
    const other = setup({ stored: OTHER_TASK });
    assert.deepEqual(await other.actions.remindTask(input), { ok: false, error: "INVALID" });
    assert.deepEqual(other.rows, []);
  });

  it("NOT_FOUND off the active checklist or for a non-student, STUDENT_DEACTIVATED, NOT_TODO once sent", async () => {
    const cases: [Parameters<typeof setup>[0], string][] = [
      [{ active: found(null) }, "NOT_FOUND"],
      [{ active: null }, "NOT_FOUND"],
      [{ active: found(todo(), true) }, "STUDENT_DEACTIVATED"],
      [{ active: found(todo({ status: "submitted" })) }, "NOT_TODO"],
      [{ active: found(todo({ status: "completed" })) }, "NOT_TODO"],
      [
        {
          active: found(
            todo({
              latestAttempt: {
                stepKey: "passport-copy:upload",
                documentId: "passport",
                attempt: 1,
                submittedAt: "2026-12-15T04:00:00.000Z",
                status: "changes_requested",
                decidedBy: "Aye Aye",
                decidedAt: "2026-12-15T05:00:00.000Z",
              },
            }),
          ),
        },
        "NOT_TODO",
      ],
    ];
    for (const [o, error] of cases) {
      const { actions, rows, pushes } = setup(o);
      assert.deepEqual(await actions.remindTask(input), { ok: false, error });
      assert.deepEqual([rows, pushes], [[], []]);
    }
  });

  it("a double click that lost the insert race: ok, no push (same task) or INVALID (another task)", async () => {
    // The first lookup misses (race), the insert conflicts, the second lookup finds the winner.
    let calls = 0;
    const rows: ReminderRow[] = [];
    const pushes: StudentPush[] = [];
    const raced = createTaskReminderActions({
      getStaff: async () => STAFF,
      store: {
        replay: async () => (calls++ === 0 ? null : { taskId: TASK, stepKey: null }),
        stepKeyOf: async () => null,
        activeTask: async () => found(todo()),
        insert: async (row) => (rows.push(row), null),
        info: async () => ({ lastAt: null, lastByName: null, notifyTasks: true }),
      },
      push: (p) => void pushes.push(p),
      log: () => {},
    });
    assert.deepEqual(await raced.remindTask(input), { ok: true });
    assert.equal(rows.length, 1);
    assert.equal(pushes.length, 0);
    calls = 0;
    const lost = createTaskReminderActions({
      getStaff: async () => STAFF,
      store: {
        replay: async () => (calls++ === 0 ? null : { taskId: OTHER_TASK, stepKey: null }),
        stepKeyOf: async () => null,
        activeTask: async () => found(todo()),
        insert: async () => null,
        info: async () => ({ lastAt: null, lastByName: null, notifyTasks: true }),
      },
      push: (p) => void pushes.push(p),
      log: () => {},
    });
    assert.deepEqual(await lost.remindTask(input), { ok: false, error: "INVALID" });
    assert.deepEqual(pushes, []);
  });

  it("every database error is the generic FAILED, with no database text in the answer or the log", async () => {
    for (const fail of ["replay", "activeTask", "insert"] as const) {
      const { actions, pushes, logs } = setup({ fail });
      const answer = await actions.remindTask(input);
      assert.deepEqual(answer, { ok: false, error: "FAILED" });
      assert.deepEqual(pushes, []);
      assert.equal(logs.length, 1);
      assert.doesNotMatch(logs.join(" "), /secret|x@y|42/);
    }
  });
});

describe("remindTask with a stepId (38.1)", () => {
  const TB = "1d2c3b4a-0000-4000-8000-000000000001";
  const PAPERS = "1d2c3b4a-0000-4000-8000-000000000002";
  const NESTED = "1d2c3b4a-0000-4000-8000-000000000003";
  const ITEM = "1d2c3b4a-0000-4000-8000-000000000004";
  const LONG = "1d2c3b4a-0000-4000-8000-000000000005";
  const ELSEWHERE = "1d2c3b4a-0000-4000-8000-000000000006";
  const item = { latestRecordId: null, appointment: null, doneOn: null, latestAttempt: null };
  const at = (id: string, stepKey: string, patch: Partial<ChecklistStep> = {}): ChecklistStep => ({
    ...step(stepKey, "current"),
    id,
    content: { title: { en: `${stepKey} title`, mm: `${stepKey} mm` } },
    ...patch,
  });
  const visa = (patch: Partial<ChecklistTask> = {}) =>
    todo({
      taskKey: "visa",
      stage: "visa",
      content: { title: { en: "Visa", mm: "" } },
      steps: [
        at(TB, "tb-test"),
        at(PAPERS, "visa-papers", { kind: "task", steps: [at(NESTED, "visa-papers:form"), at(ITEM, "visa-extra", { item })] }),
        at(LONG, "k".repeat(65), { item }),
      ],
      ...patch,
    });
  const stepInput = (stepId: string) => ({ ...input, stepId });

  it("writes one row titled with the server-found step and targeting it, then pushes it", async () => {
    const { actions, rows, pushes } = setup({ active: found(visa()) });
    assert.deepEqual(await actions.remindTask(stepInput(TB.toUpperCase())), { ok: true });
    assert.deepEqual(rows, [
      {
        studentId: STUDENT,
        actorId: STAFF.userId,
        dedupeKey: `remind-${KEY}`,
        payload: { taskId: TASK, title: { en: "tb-test title", mm: "tb-test mm" } },
        target: { kind: "task", id: TASK, stageKey: "visa", stepKey: "tb-test" },
      },
    ]);
    assert.equal(pushes.length, 1);
  });

  it("a staff item at any depth can be reminded; a nested built-in sub-step is NOT_TODO", async () => {
    const staff = setup({ active: found(visa()) });
    assert.deepEqual(await staff.actions.remindTask(stepInput(ITEM)), { ok: true });
    assert.equal(staff.rows[0].target.stepKey, "visa-extra");
    const nested = setup({ active: found(visa()) });
    assert.deepEqual(await nested.actions.remindTask(stepInput(NESTED)), { ok: false, error: "NOT_TODO" });
    assert.deepEqual([nested.rows, nested.pushes], [[], []]);
  });

  it("NOT_TODO on a step key over 64, a step with staff, and a stage the student hasn't reached", async () => {
    const cases: [ReturnType<typeof found>, string][] = [
      [found(visa()), LONG],
      [found(visa({ steps: [at(TB, "tb-test", { status: "submitted" })] })), TB],
      [{ ...found(visa({ stage: "stage-lang", steps: [at(ITEM, "lang-class", { item })] })), journey: { currentStage: "visa", order: ["consultation", "documents", "application", "visa", "stage-lang", "arrival", "study"] } }, ITEM],
      // A skipped long-term task (TOPIK, Bank balance): no step Remind.
      [found(visa({ taskKey: "topik", skip: { lastEventId: "e1", skipped: { at: "2026-12-15T00:00:00.000Z", byName: "May" } } })), TB],
    ];
    for (const [active, stepId] of cases) {
      const { actions, rows, pushes } = setup({ active });
      assert.deepEqual(await actions.remindTask(stepInput(stepId)), { ok: false, error: "NOT_TODO" });
      assert.deepEqual([rows, pushes], [[], []]);
    }
  });

  it("NOT_FOUND for a step id not in this active task (another task, another student, the previous checklist)", async () => {
    const { actions, rows, pushes } = setup({ active: found(visa()) });
    assert.deepEqual(await actions.remindTask(stepInput(ELSEWHERE)), { ok: false, error: "NOT_FOUND" });
    const gone = setup({ active: found(null) });
    assert.deepEqual(await gone.actions.remindTask(stepInput(TB)), { ok: false, error: "NOT_FOUND" });
    const deactivated = setup({ active: found(null, true) });
    assert.deepEqual(await deactivated.actions.remindTask(stepInput(TB)), { ok: false, error: "STUDENT_DEACTIVATED" });
    assert.deepEqual([rows, pushes, gone.rows, deactivated.rows], [[], [], [], []]);
  });

  it("replay first: the same step answers ok with no row (even once sent); the key on another step is INVALID", async () => {
    const stored = { taskId: TASK, stepKey: "tb-test" };
    const stepKeys = { [`${TASK}/${TB}`]: "tb-test", [`${TASK}/${PAPERS}`]: "visa-papers" };
    const sent = found(visa({ steps: [at(TB, "tb-test", { status: "submitted" })] }));
    const same = setup({ stored, stepKeys, active: sent });
    assert.deepEqual(await same.actions.remindTask(stepInput(TB)), { ok: true });
    assert.deepEqual([same.rows, same.pushes], [[], []]);
    for (const [o, stepId] of [
      [{ stored, stepKeys }, PAPERS],
      [{ stored, stepKeys }, ELSEWHERE],
      [{ stored: { taskId: OTHER_TASK, stepKey: "tb-test" }, stepKeys }, TB],
    ] as const) {
      const other = setup({ ...o, active: found(visa()) });
      assert.deepEqual(await other.actions.remindTask(stepInput(stepId)), { ok: false, error: "INVALID" });
      assert.deepEqual(other.rows, []);
    }
  });

  it("the insert race compares the winner's step too", async () => {
    for (const [winner, expected] of [
      ["tb-test", { ok: true }],
      ["visa-papers", { ok: false, error: "INVALID" }],
    ] as const) {
      let calls = 0;
      const pushes: StudentPush[] = [];
      const raced = createTaskReminderActions({
        getStaff: async () => STAFF,
        store: {
          replay: async () => (calls++ === 0 ? null : { taskId: TASK, stepKey: winner }),
          stepKeyOf: async () => "tb-test",
          activeTask: async () => found(visa()),
          insert: async () => null,
          info: async () => ({ lastAt: null, lastByName: null, notifyTasks: true }),
        },
        push: (p) => void pushes.push(p),
        log: () => {},
      });
      assert.deepEqual(await raced.remindTask(stepInput(TB)), expected);
      assert.deepEqual(pushes, []);
    }
  });

  it("refuses a client title or stepKey and a stepId that isn't a uuid", async () => {
    const { actions, rows } = setup({ active: found(visa()) });
    for (const bad of [
      { ...stepInput(TB), title: { en: "Hacked", mm: "" } },
      { ...stepInput(TB), stepKey: "tb-test" },
      stepInput("tb-test"),
    ])
      assert.deepEqual(await actions.remindTask(bad), { ok: false, error: "INVALID" });
    assert.deepEqual(rows, []);
  });

  it("a database error reading the step key is FAILED", async () => {
    const { actions, logs } = setup({ stored: { taskId: TASK, stepKey: "tb-test" }, fail: "stepKeyOf" });
    assert.deepEqual(await actions.remindTask(stepInput(TB)), { ok: false, error: "FAILED" });
    assert.equal(logs.length, 1);
  });

  it("task-level Remind leaves out a first open step key over 64 (the target CHECK)", async () => {
    const { actions, rows } = setup({ active: found(todo({ steps: [step("k".repeat(65), "current")] })) });
    assert.deepEqual(await actions.remindTask(input), { ok: true });
    assert.deepEqual(rows[0].target, { kind: "task", id: TASK, stageKey: "documents" });
  });
});

describe("taskReminderInfo", () => {
  it("passes a stepKey (trimmed) to the store, and none without one", async () => {
    const { actions, infoCalls } = setup();
    assert.ok((await actions.taskReminderInfo({ studentId: STUDENT, taskId: TASK, stepKey: " tb-test " })).ok);
    assert.ok((await actions.taskReminderInfo({ studentId: STUDENT, taskId: TASK })).ok);
    assert.deepEqual(infoCalls, [
      [STUDENT, TASK, "tb-test"],
      [STUDENT, TASK, undefined],
    ]);
    for (const stepKey of ["", "  ", "k".repeat(65), 5])
      assert.deepEqual(await actions.taskReminderInfo({ studentId: STUDENT, taskId: TASK, stepKey }), {
        ok: false,
        error: "INVALID",
      });
    assert.deepEqual(await actions.taskReminderInfo({ studentId: STUDENT, taskId: TASK, stepId: TASK }), {
      ok: false,
      error: "INVALID",
    });
  });

  it("answers the last reminder and Task updates for staff", async () => {
    const { actions } = setup();
    assert.deepEqual(await actions.taskReminderInfo({ studentId: STUDENT, taskId: TASK }), {
      ok: true,
      lastAt: "2026-12-15T04:12:33.120Z",
      lastByName: "Aye Aye",
      notifyTasks: false,
    });
  });

  it("FORBIDDEN without staff, INVALID on bad input, FAILED on a database error", async () => {
    assert.deepEqual(await setup({ staff: null }).actions.taskReminderInfo({ studentId: STUDENT, taskId: TASK }), {
      ok: false,
      error: "FORBIDDEN",
    });
    const { actions } = setup();
    assert.deepEqual(await actions.taskReminderInfo({ studentId: STUDENT, taskId: TASK, extra: 1 }), {
      ok: false,
      error: "INVALID",
    });
    const failing = setup({ fail: "info" });
    assert.deepEqual(await failing.actions.taskReminderInfo({ studentId: STUDENT, taskId: TASK }), {
      ok: false,
      error: "FAILED",
    });
    assert.doesNotMatch(failing.logs.join(" "), /secret|x@y/);
  });
});
