import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import type { TemplateTree } from "@/features/task-templates/tree-schema";
import { testEnv } from "./auth-test-utils";
import type {
  CarriedStep,
  ConfirmStore,
  CopyRows,
  JourneyState,
} from "./plan-confirmation";

let mod: typeof import("./plan-confirmation");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./plan-confirmation");
});

type Task = TemplateTree["tasks"][number];
type Step = Task["steps"][number];
const text = (en: string) => ({ en, mm: "" });
const needs = (...keys: string[]) =>
  keys.map((key) => ({ key, state: "completed" as const }));

function step(key: string, over: Partial<Step> = {}): Step {
  return {
    key,
    parentKey: null,
    kind: "upload",
    sortOrder: 1,
    actor: "student",
    completion: "review",
    required: true,
    content: { title: text(key) },
    config: {},
    prerequisites: [],
    applicability: [],
    papers: [],
    ...over,
  };
}

function task(key: string, steps: Step[], over: Partial<Task> = {}): Task {
  return {
    key,
    stage: "documents",
    sortOrder: 1,
    actor: "student",
    completion: "children",
    required: true,
    content: { title: text(key) },
    config: {},
    prerequisites: [],
    steps,
    ...over,
  };
}

const consultation = task(
  "consultation",
  [
    step("consultation-call"),
    step("plan-confirmed", { prerequisites: needs("consultation-call") }),
  ],
  { stage: "consultation" },
);

/** Each copied key's starting status, from the copy itself. */
const statuses = (tree: TemplateTree) => {
  const rows = mod.copyRows(tree);
  return Object.fromEntries([
    ...rows.tasks.map((t) => [t.taskKey, t.status]),
    ...rows.steps.map((s) => [s.stepKey, s.status]),
  ]);
};

test("copy statuses: consultation-stage tasks and all their steps are completed", () => {
  assert.deepEqual(statuses({ revision: 6, tasks: [consultation] }), {
    consultation: "completed",
    "consultation-call": "completed",
    "plan-confirmed": "completed",
  });
});

test("copy statuses: worked example, a left-out prerequisite counts as met and an open one blocks", () => {
  // d2_bank_letter is not in this copy (D-4 plan), so visa_apply waits only on passport.
  const tree: TemplateTree = {
    revision: 6,
    tasks: [
      consultation,
      task(
        "passport",
        [
          step("passport:upload"),
          step("passport:check", { prerequisites: needs("passport:upload") }),
        ],
        { prerequisites: needs("plan-confirmed") },
      ),
      task("visa_apply", [step("visa_apply:submit")], {
        stage: "visa",
        prerequisites: needs("d2_bank_letter", "passport"),
      }),
    ],
  };
  assert.deepEqual(statuses(tree), {
    consultation: "completed",
    "consultation-call": "completed",
    "plan-confirmed": "completed",
    passport: "current",
    "passport:upload": "current",
    "passport:check": "locked",
    visa_apply: "locked",
    "visa_apply:submit": "locked",
  });
});

test("copy statuses: only left-out prerequisites means current", () => {
  const tree: TemplateTree = {
    revision: 6,
    tasks: [
      task("visa_apply", [step("visa_apply:submit")], {
        prerequisites: needs("d2_bank_letter"),
      }),
    ],
  };
  assert.deepEqual(statuses(tree), {
    visa_apply: "current",
    "visa_apply:submit": "current",
  });
});

test("copy statuses: a 'children' parent step opens on its own prerequisites; its children follow it", () => {
  const tree: TemplateTree = {
    revision: 6,
    tasks: [
      task("application", [
        step("intro", { completion: "children" }),
        step("self-intro", { parentKey: "intro" }),
        step("study-plan", {
          parentKey: "intro",
          prerequisites: needs("self-intro"),
        }),
        step("submit", {
          completion: "children",
          prerequisites: needs("intro"),
        }),
        step("form-preview", { parentKey: "submit" }),
      ]),
    ],
  };
  assert.deepEqual(statuses(tree), {
    application: "current",
    intro: "current",
    "self-intro": "current",
    "study-plan": "locked",
    submit: "locked",
    // Under a locked parent step, even with no prerequisites of its own.
    "form-preview": "locked",
  });
});

test("copy statuses: a child listed before its parent still follows the parent", () => {
  const tree: TemplateTree = {
    revision: 6,
    tasks: [
      task("application", [
        step("form-preview", { parentKey: "submit" }),
        step("submit", { prerequisites: needs("elsewhere-open") }),
      ]),
      task("other", [step("elsewhere-open")]),
    ],
  };
  const result = statuses(tree);
  assert.equal(result.submit, "locked");
  assert.equal(result["form-preview"], "locked");
});

test("copyRows: a step whose parent isn't in the copy throws", () => {
  const tree: TemplateTree = {
    revision: 6,
    tasks: [
      task("application", [step("form-preview", { parentKey: "submit" })]),
    ],
  };
  assert.throws(() => mod.copyRows(tree), /form-preview/);
});

// ---- confirmPlan on a fake store (the SQL is proven on Neon in rolled-back transactions) ----

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const D2 = { visaId: "D-2" };

/** Revision 6 in small: a D-2-only step with a child, a nested parent, papers with conditions. */
const published = (): TemplateTree => ({
  revision: 6,
  tasks: [
    consultation,
    task(
      "passport",
      [
        step("passport:upload", {
          papers: [
            {
              code: "passport",
              requirement: "required",
              config: { title: text("Passport"), order: 1, minimumFiles: 1 },
              applicability: [],
            },
            {
              code: "d2-letter",
              requirement: "required",
              config: { title: text("D-2 letter"), order: 2, minimumFiles: 1 },
              applicability: [D2],
            },
          ],
        }),
      ],
      { prerequisites: needs("plan-confirmed") },
    ),
    task("bank", [
      step("bank:d2-letter", { applicability: [D2] }),
      step("bank:d2-letter-scan", { parentKey: "bank:d2-letter" }),
    ]),
    task(
      "application",
      [
        step("submit", { completion: "children" }),
        step("form-preview", { parentKey: "submit", sortOrder: 2 }),
        step("documents", {
          parentKey: "submit",
          sortOrder: 3,
          applicability: [D2],
        }),
      ],
      {
        prerequisites: needs("bank:d2-letter", "passport"),
        stage: "application",
      },
    ),
  ],
});

type Fake = JourneyState & {
  checklists: { id: string; planVersion: number; templateRevision: number }[];
};
let state: Fake | null;
let tree: unknown;
let writes: CopyRows[];
let failWrite: boolean;
let order: string[];
let carriedSteps: CarriedStep[];

const sentPlan = (): NonNullable<JourneyState["plan"]> => ({
  version: 2,
  status: "sent",
  bookingId: "b0000000-0000-4000-8000-000000000001",
  bookingCompleted: true,
  routeId: "language",
  visaId: "D-4",
  universityProgramId: "yonsei-language",
  universityId: "7",
  snapshot: { journey_id: "journey-1", version: 2, university: "Yonsei" },
});

// One journey; transact runs one callback at a time, like the journey row lock.
let queue: Promise<unknown> = Promise.resolve();
const store: ConfirmStore = {
  transact(fn) {
    const run = queue.then(() =>
      fn({
        async journey(journeyId, version) {
          order.push(`journey ${journeyId} v${version}`);
          if (!state || journeyId !== "journey-1") return null;
          const found = state.checklists.find((c) => c.planVersion === version);
          return {
            ...state,
            checklist: found
              ? { id: found.id, templateRevision: found.templateRevision }
              : null,
          };
        },
        async published() {
          order.push("published");
          return { revision: 6, tree };
        },
        async carried(journeyId, checklistId) {
          assert.equal(journeyId, "journey-1");
          order.push(`carried ${checklistId}`);
          return carriedSteps;
        },
        async write(rows) {
          order.push("write");
          if (failWrite) throw new Error("insert failed");
          writes.push(rows);
          if (!state?.plan) return;
          state.checklists.push({
            id: rows.checklist.id,
            planVersion: rows.confirm.version,
            templateRevision: rows.checklist.templateRevision,
          });
          state.activeChecklistId = rows.checklist.id;
          state.plan.status = "confirmed";
        },
      }),
    );
    queue = run.catch(() => undefined);
    return run;
  },
};

const input = (over: Record<string, unknown> = {}) => ({
  journeyId: "journey-1",
  expectedPlanVersion: 2,
  studentId: 42,
  method: "student_acceptance" as const,
  confirmerId: 42,
  ...over,
});

beforeEach(() => {
  state = {
    studentId: 42,
    active: true,
    activeChecklistId: null,
    checklists: [],
    checklist: null,
    plan: sentPlan(),
    changePending: false,
  };
  tree = published();
  writes = [];
  failWrite = false;
  order = [];
  carriedSteps = [];
});

test("confirmPlan: copies the plan's selection into a new checklist and confirms the plan", async () => {
  const result = await mod.confirmPlan(input(), store);
  assert.equal(result.ok, true);
  assert.ok(result.ok);
  assert.match(result.checklistId, UUID);
  assert.deepEqual(
    { ...result, checklistId: "x" },
    {
      ok: true,
      created: true,
      checklistId: "x",
      planVersion: 2,
      templateRevision: 6,
    },
  );
  assert.deepEqual(order, ["journey journey-1 v2", "published", "write"]);
  const [rows] = writes;
  assert.equal(rows.journeyId, "journey-1");
  assert.deepEqual(
    { ...rows.checklist, id: "x" },
    {
      id: "x",
      bookingId: "b0000000-0000-4000-8000-000000000001",
      planVersion: 2,
      routeId: "language",
      visaId: "D-4",
      universityProgramId: "yonsei-language",
      templateRevision: 6,
      planSnapshot: {
        journey_id: "journey-1",
        version: 2,
        university: "Yonsei",
      },
      assignedBy: 42,
      assignmentReason: "plan_confirmed",
    },
  );
  assert.equal(rows.checklist.id, result.checklistId);
  assert.deepEqual(rows.confirm, {
    version: 2,
    confirmerId: 42,
    method: "student_acceptance",
  });
  // D-4 plan: the D-2 step (and its child), the D-2 sub-step and the D-2 paper are left out.
  assert.deepEqual(
    rows.tasks.map((t) => [t.taskKey, t.status]),
    [
      ["consultation", "completed"],
      ["passport", "current"],
      ["application", "locked"],
    ],
  );
  assert.deepEqual(
    rows.steps.map((s) => [s.stepKey, s.status]),
    [
      ["consultation-call", "completed"],
      ["plan-confirmed", "completed"],
      ["passport:upload", "current"],
      ["submit", "locked"],
      ["form-preview", "locked"],
    ],
  );
  assert.deepEqual(
    rows.papers.map((p) => p.paperCode),
    ["passport"],
  );
  // New ids, remapped: steps point at their own task, the child at its parent's new id.
  const taskId = new Map(rows.tasks.map((t) => [t.taskKey, t.id]));
  const stepId = new Map(rows.steps.map((s) => [s.stepKey, s.id]));
  for (const id of [...taskId.values(), ...stepId.values()])
    assert.match(id, UUID);
  const preview = rows.steps.find((s) => s.stepKey === "form-preview");
  assert.equal(preview?.parentStepId, stepId.get("submit"));
  assert.equal(preview?.taskId, taskId.get("application"));
  assert.equal(
    rows.steps.find((s) => s.stepKey === "submit")?.parentStepId,
    null,
  );
  assert.deepEqual(
    rows.papers.map((p) => [p.taskId, p.taskStepId]),
    [[taskId.get("passport"), stepId.get("passport:upload")]],
  );
  // Template fields copied as they are.
  const passport = rows.tasks.find((t) => t.taskKey === "passport");
  assert.deepEqual(passport?.prerequisites, needs("plan-confirmed"));
  assert.equal(passport?.stage, "documents");
  // Consultation is completed at copy time; passport is the first open required task.
  assert.equal(rows.currentStage, "documents");
});

test("confirmPlan: current stage is study when every required task is completed", async () => {
  // An optional open task doesn't hold the stage back.
  tree = {
    revision: 6,
    tasks: [
      consultation,
      task("extra", [step("extra:upload")], { required: false }),
    ],
  };
  await mod.confirmPlan(input(), store);
  assert.equal(writes[0].currentStage, "study");
});

test("confirmPlan: a journey that already has a checklist assigns a replacement", async () => {
  if (state) state.activeChecklistId = "c0000000-0000-4000-8000-000000000001";
  if (state)
    state.checklists.push({
      id: "c0000000-0000-4000-8000-000000000001",
      planVersion: 1,
      templateRevision: 5,
    });
  tree = {
    revision: 6,
    tasks: [
      consultation,
      task("application", [step("submit")], { stage: "application" }),
    ],
  };
  await mod.confirmPlan(
    input({ method: "admin_confirmation", confirmerId: 7 }),
    store,
  );
  assert.equal(writes[0].checklist.assignmentReason, "plan_replacement");
  // Recomputed from the new checklist: no Documents task in this copy.
  assert.equal(writes[0].currentStage, "application");
  assert.equal(writes[0].checklist.assignedBy, 7);
  assert.deepEqual(writes[0].confirm, {
    version: 2,
    confirmerId: 7,
    method: "admin_confirmation",
  });
});

test("confirmPlan: an exact retry returns the same ids without writing", async () => {
  const first = await mod.confirmPlan(input(), store);
  const again = await mod.confirmPlan(input(), store);
  assert.deepEqual(again, { ...first, created: false });
  // The retry writes nothing, so current_stage is left as the first confirm set it.
  assert.equal(writes.length, 1);
  assert.deepEqual(order.slice(3), ["journey journey-1 v2"]);
});

test("confirmPlan: two concurrent confirms make one checklist", async () => {
  const [a, b] = await Promise.all([
    mod.confirmPlan(input(), store),
    mod.confirmPlan(input(), store),
  ]);
  assert.ok(a.ok && b.ok);
  assert.equal(a.checklistId, b.checklistId);
  assert.deepEqual([a.created, b.created], [true, false]);
  assert.equal(writes.length, 1);
});

test("confirmPlan: a version whose checklist is no longer active is never reactivated", async () => {
  if (state)
    state.checklists.push({
      id: "c0000000-0000-4000-8000-000000000001",
      planVersion: 2,
      templateRevision: 5,
    });
  if (state) state.activeChecklistId = "c0000000-0000-4000-8000-000000000002";
  assert.deepEqual(await mod.confirmPlan(input(), store), {
    ok: false,
    code: "STALE_PLAN",
  });
  assert.equal(writes.length, 0);
});

test("confirmPlan: refusals, each before any template read or write", async () => {
  const cases: [string, () => void, Record<string, unknown>?][] = [
    ["NOT_FOUND", () => (state = null)],
    ["NOT_FOUND", () => state && (state.active = false)],
    ["NOT_FOUND", () => undefined, { studentId: 43 }],
    ["NOT_FOUND", () => undefined, { journeyId: "journey-2" }],
    ["PLAN_NOT_SENT", () => state && (state.plan = null)],
    ["STALE_PLAN", () => undefined, { expectedPlanVersion: 1 }],
    ["STALE_PLAN", () => undefined, { expectedPlanVersion: 3 }],
    ["CHANGE_PENDING", () => state && (state.changePending = true)],
    ["PLAN_NOT_SENT", () => state?.plan && (state.plan.status = "draft")],
    ["PLAN_NOT_SENT", () => state?.plan && (state.plan.status = "confirmed")],
    [
      "BOOKING_INCOMPLETE",
      () => state?.plan && (state.plan.bookingCompleted = false),
    ],
    [
      "OFFERING_UNAVAILABLE",
      () => state?.plan && (state.plan.universityId = null),
    ],
  ];
  for (const [code, arrange, over] of cases) {
    state = {
      studentId: 42,
      active: true,
      activeChecklistId: null,
      checklists: [],
      checklist: null,
      plan: sentPlan(),
      changePending: false,
    };
    order = [];
    arrange();
    assert.deepEqual(
      await mod.confirmPlan(input(over), store),
      { ok: false, code },
      code,
    );
    assert.equal(order.includes("published"), false, code);
  }
  assert.equal(writes.length, 0);
});

test("confirmPlan: a failed write rejects (the transaction rolls back) and a retry succeeds", async () => {
  failWrite = true;
  await assert.rejects(mod.confirmPlan(input(), store), /insert failed/);
  assert.equal(state?.activeChecklistId, null);
  failWrite = false;
  assert.equal((await mod.confirmPlan(input(), store)).ok, true);
});

test("confirmPlan: a corrupt published tree rejects before writing", async () => {
  tree = { revision: 6, tasks: "nope" };
  await assert.rejects(mod.confirmPlan(input(), store));
  assert.equal(writes.length, 0);
});

// ---- 07.1 carry-over: submitted and completed steps of the previous checklist ----

const PREV_ATTEMPT = "a0000000-0000-4000-8000-000000000001";
const FILE_1 = "f0000000-0000-4000-8000-000000000001";
const FILE_2 = "f0000000-0000-4000-8000-000000000002";

function prev(
  taskKey: string,
  stepKey: string,
  over: Partial<CarriedStep> = {},
): CarriedStep {
  return {
    taskKey,
    stepKey,
    status: "completed",
    submittedAt: "2026-11-30T09:00:00.000Z",
    completedAt: "2026-12-01T09:00:00.000Z",
    recordedBy: null,
    attempt: null,
    attempts: [],
    ...over,
  };
}

const submittedPassport = (): CarriedStep =>
  prev("passport", "passport:upload", {
    status: "submitted",
    completedAt: null,
    attempt: {
      id: PREV_ATTEMPT,
      status: "submitted",
      acknowledgments: ["guidance-1", "guidance-2"],
      submittedAt: "2026-11-30T09:00:00.000Z",
      submittedBy: 42,
      files: [
        { evidenceFileId: FILE_2, sortOrder: 0 },
        { evidenceFileId: FILE_1, sortOrder: 1 },
      ],
    },
  });

const approved = (): CarriedStep["attempt"] => {
  const { attempt } = submittedPassport();
  return attempt && { ...attempt, status: "approved" };
};

const passportTree = (): TemplateTree => ({
  revision: 6,
  tasks: [
    consultation,
    task(
      "passport",
      [
        step("passport:upload"),
        step("passport:check", { prerequisites: needs("passport:upload") }),
      ],
      { prerequisites: needs("plan-confirmed") },
    ),
    task("application", [step("apply")], {
      stage: "application",
      prerequisites: needs("passport"),
    }),
  ],
});

const carriedStatuses = (tree: TemplateTree, carried: CarriedStep[]) => {
  const rows = mod.copyRows(tree, carried);
  return Object.fromEntries([
    ...rows.tasks.map((t) => [t.taskKey, t.status]),
    ...rows.steps.map((s) => [s.stepKey, s.status]),
  ]);
};

test("carry-over: a submitted step keeps its status and dates, and its latest attempt becomes attempt 1", () => {
  const rows = mod.copyRows(passportTree(), [submittedPassport()]);
  const upload = rows.steps.find((s) => s.stepKey === "passport:upload");
  assert.ok(upload);
  assert.equal(upload.status, "submitted");
  assert.equal(upload.submittedAt, "2026-11-30T09:00:00.000Z");
  assert.equal(upload.completedAt, null);
  assert.equal(upload.recordedBy, null);
  // The step it unlocks waits for a review; the task stays open.
  assert.deepEqual(carriedStatuses(passportTree(), [submittedPassport()]), {
    consultation: "completed",
    "consultation-call": "completed",
    "plan-confirmed": "completed",
    passport: "current",
    "passport:upload": "submitted",
    "passport:check": "locked",
    application: "locked",
    apply: "locked",
  });
  assert.equal(rows.submissions.length, 1);
  const [s] = rows.submissions;
  assert.match(s.id, UUID);
  assert.match(s.requestId, UUID);
  assert.notEqual(s.id, PREV_ATTEMPT);
  assert.deepEqual(
    { ...s, id: "x", requestId: "r" },
    {
      id: "x",
      requestId: "r",
      attempt: 1,
      taskId: upload.taskId,
      taskStepId: upload.id,
      status: "submitted",
      acknowledgments: ["guidance-1", "guidance-2"],
      submittedBy: 42,
      submittedAt: "2026-11-30T09:00:00.000Z",
      carriedFromId: PREV_ATTEMPT,
      files: [
        { evidenceFileId: FILE_2, sortOrder: 0 },
        { evidenceFileId: FILE_1, sortOrder: 1 },
      ],
      papers: [],
    },
  );
});

test("carry-over: completed steps complete their task, which unlocks what waits on it", () => {
  const carried = [
    prev("passport", "passport:upload", {
      recordedBy: 7,
      attempt: approved(),
    }),
    prev("passport", "passport:check", { submittedAt: null, recordedBy: 7 }),
  ];
  const rows = mod.copyRows(passportTree(), carried);
  assert.deepEqual(carriedStatuses(passportTree(), carried), {
    consultation: "completed",
    "consultation-call": "completed",
    "plan-confirmed": "completed",
    passport: "completed",
    "passport:upload": "completed",
    "passport:check": "completed",
    application: "current",
    apply: "current",
  });
  const check = rows.steps.find((s) => s.stepKey === "passport:check");
  assert.deepEqual(
    [check?.completedAt, check?.submittedAt, check?.recordedBy],
    ["2026-12-01T09:00:00.000Z", null, 7],
  );
  // A staff-recorded step has no attempt to copy.
  assert.deepEqual(
    rows.submissions.map((s) => [s.status, s.carriedFromId]),
    [["approved", PREV_ATTEMPT]],
  );
});

test("carry-over: only submitted and completed carry; changes_requested, current and locked start fresh", () => {
  for (const status of ["changes_requested", "current", "locked"] as const) {
    const carried = [{ ...submittedPassport(), status, completedAt: null }];
    const rows = mod.copyRows(passportTree(), carried);
    const upload = rows.steps.find((s) => s.stepKey === "passport:upload");
    assert.deepEqual(
      [upload?.status, upload?.submittedAt, rows.submissions.length],
      ["current", null, 0],
      status,
    );
  }
});

test("carry-over: matched by task key and step key; steps the new copy lacks stay behind", () => {
  const carried = [
    prev("other-task", "passport:upload"),
    prev("passport", "left-out-step"),
  ];
  const rows = mod.copyRows(passportTree(), carried);
  assert.equal(
    rows.steps.find((s) => s.stepKey === "passport:upload")?.status,
    "current",
  );
  assert.equal(rows.submissions.length, 0);
});

test("carry-over: a 'children' parent step completes when its required children carried completed; an optional open child doesn't block", () => {
  const tree: TemplateTree = {
    revision: 6,
    tasks: [
      task("application", [
        step("intro", { completion: "children" }),
        step("self-intro", { parentKey: "intro" }),
        step("study-plan", { parentKey: "intro" }),
        step("extra", { parentKey: "intro", required: false }),
        step("submit", { prerequisites: needs("intro") }),
      ]),
    ],
  };
  const carried = [
    prev("application", "self-intro"),
    prev("application", "study-plan"),
  ];
  assert.deepEqual(carriedStatuses(tree, carried), {
    application: "current",
    intro: "completed",
    "self-intro": "completed",
    "study-plan": "completed",
    extra: "current",
    submit: "current",
  });
  // A submitted child keeps the parent open.
  assert.equal(
    carriedStatuses(tree, [
      prev("application", "self-intro"),
      prev("application", "study-plan", {
        status: "submitted",
        attempt: submittedPassport().attempt,
      }),
    ]).intro,
    "current",
  );
});

test("confirmPlan: a replacement reads the previous checklist's steps and carries them; current stage moves on", async () => {
  if (state) state.activeChecklistId = "c0000000-0000-4000-8000-000000000001";
  tree = passportTree();
  carriedSteps = [
    prev("passport", "passport:upload"),
    prev("passport", "passport:check"),
  ];
  await mod.confirmPlan(input(), store);
  assert.deepEqual(order, [
    "journey journey-1 v2",
    "published",
    "carried c0000000-0000-4000-8000-000000000001",
    "write",
  ]);
  assert.equal(
    writes[0].tasks.find((t) => t.taskKey === "passport")?.status,
    "completed",
  );
  assert.equal(writes[0].currentStage, "application");
});

test("confirmPlan: a first confirm has nothing to carry", async () => {
  await mod.confirmPlan(input(), store);
  assert.equal(
    order.some((o) => o.startsWith("carried")),
    false,
  );
  assert.deepEqual(writes[0].submissions, []);
});

test("carry-over: a task with every required step completed or submitted is submitted, and doesn't satisfy prerequisites", () => {
  const tree: TemplateTree = {
    revision: 6,
    tasks: [
      task("passport", [
        step("passport:upload"),
        step("passport:check"),
        step("passport:extra", { required: false }),
      ]),
      task("application", [step("apply")], {
        prerequisites: needs("passport"),
      }),
    ],
  };
  assert.deepEqual(
    carriedStatuses(tree, [
      submittedPassport(),
      prev("passport", "passport:check"),
    ]),
    {
      passport: "submitted",
      "passport:upload": "submitted",
      "passport:check": "completed",
      "passport:extra": "current",
      application: "locked",
      apply: "locked",
    },
  );
  // A required step still to do keeps the task current.
  assert.equal(
    carriedStatuses(tree, [submittedPassport()]).passport,
    "current",
  );
});

test("carry-over: a submitted step with no attempt starts fresh", () => {
  const rows = mod.copyRows(passportTree(), [
    { ...submittedPassport(), attempt: null },
  ]);
  const upload = rows.steps.find((s) => s.stepKey === "passport:upload");
  assert.deepEqual(
    [upload?.status, upload?.submittedAt, rows.submissions.length],
    ["current", null, 0],
  );
});

// ---- 08.2 carry-over, paper scope: every attempt, its papers mapped by paper_code ----

const ATTEMPT_1 = "a0000000-0000-4000-8000-000000000011";
const ATTEMPT_2 = "a0000000-0000-4000-8000-000000000012";
const NRC_FRONT = "f0000000-0000-4000-8000-000000000011";
const NRC_BACK = "f0000000-0000-4000-8000-000000000012";
const HOUSEHOLD = "f0000000-0000-4000-8000-000000000013";
const RETIRED = "f0000000-0000-4000-8000-000000000014";
const NRC_FRONT_2 = "f0000000-0000-4000-8000-000000000015";

const paper = (code: string) => ({
  code,
  requirement: "required" as const,
  config: { title: text(code), order: 1, minimumFiles: 1 },
  applicability: [],
});

/** Notary is paper scope; `retired` is gone from the new template and `police` is new. */
const legalizedTree = (
  notaryPapers: Paper[] = [paper("nrc"), paper("household"), paper("police")],
): TemplateTree => ({
  revision: 7,
  tasks: [
    task("legalized-papers", [
      step("legalized-papers:stage-originals", {
        config: { reviewScope: "paper" },
        papers: [paper("nrc")],
      }),
      step("legalized-papers:stage-notary", {
        config: { reviewScope: "paper" },
        prerequisites: needs("legalized-papers:stage-originals"),
        papers: notaryPapers,
      }),
    ]),
  ],
});
type Paper = Step["papers"][number];

/**
 * Attempt 1 sent nrc (front, back), household, retired; staff approved household and retired and
 * flagged nrc; attempt 2 resent nrc, flagged again.
 */
const notaryFixNeeded = (): CarriedStep =>
  prev("legalized-papers", "legalized-papers:stage-notary", {
    status: "changes_requested",
    completedAt: null,
    attempt: null,
    attempts: [
      {
        id: ATTEMPT_1,
        attempt: 1,
        status: "changes_requested",
        acknowledgments: ["check-1"],
        submittedAt: "2026-11-28T09:00:00.000Z",
        submittedBy: 42,
        files: [
          {
            evidenceFileId: NRC_FRONT,
            sortOrder: 0,
            paperCode: "nrc",
            side: "front",
          },
          {
            evidenceFileId: NRC_BACK,
            sortOrder: 1,
            paperCode: "nrc",
            side: "back",
          },
          {
            evidenceFileId: HOUSEHOLD,
            sortOrder: 2,
            paperCode: "household",
            side: null,
          },
          {
            evidenceFileId: RETIRED,
            sortOrder: 3,
            paperCode: "retired",
            side: null,
          },
        ],
        reviews: [
          { paperCode: "nrc", status: "changes_requested" },
          { paperCode: "household", status: "approved" },
          { paperCode: "retired", status: "approved" },
        ],
      },
      {
        id: ATTEMPT_2,
        attempt: 2,
        status: "changes_requested",
        acknowledgments: [],
        submittedAt: "2026-11-30T09:00:00.000Z",
        submittedBy: 42,
        files: [
          {
            evidenceFileId: NRC_FRONT_2,
            sortOrder: 0,
            paperCode: "nrc",
            side: "front",
          },
        ],
        reviews: [{ paperCode: "nrc", status: "changes_requested" }],
      },
    ],
  });

test("paper carry-over: a changes_requested paper step keeps its status and every attempt in order", () => {
  const carried = [
    prev("legalized-papers", "legalized-papers:stage-originals"),
    notaryFixNeeded(),
  ];
  const rows = mod.copyRows(legalizedTree(), carried);
  const notary = rows.steps.find(
    (s) => s.stepKey === "legalized-papers:stage-notary",
  );
  assert.ok(notary);
  assert.equal(notary.status, "changes_requested");
  assert.equal(notary.submittedAt, "2026-11-30T09:00:00.000Z");
  assert.equal(
    rows.tasks.find((t) => t.taskKey === "legalized-papers")?.status,
    "current",
  );
  const attempts = rows.submissions.filter((s) => s.taskStepId === notary.id);
  assert.deepEqual(
    attempts.map((s) => [s.attempt, s.status, s.carriedFromId]),
    [
      [1, "changes_requested", ATTEMPT_1],
      [2, "changes_requested", ATTEMPT_2],
    ],
  );
  for (const s of attempts) {
    assert.match(s.id, UUID);
    assert.match(s.requestId, UUID);
    assert.equal(s.taskId, notary.taskId);
  }
  assert.deepEqual(attempts[0].acknowledgments, ["check-1"]);
  assert.equal(attempts[1].submittedAt, "2026-11-30T09:00:00.000Z");
});

test("paper carry-over: papers map to the new step's papers by paper_code; a dropped code loses its paper and files; new codes start empty", () => {
  const rows = mod.copyRows(legalizedTree(), [notaryFixNeeded()]);
  const notary = rows.steps.find(
    (s) => s.stepKey === "legalized-papers:stage-notary",
  );
  assert.ok(notary);
  const paperId = new Map(
    rows.papers
      .filter((p) => p.taskStepId === notary.id)
      .map((p) => [p.paperCode, p.id]),
  );
  assert.deepEqual([...paperId.keys()], ["nrc", "household", "police"]);
  for (const id of paperId.values()) assert.match(id, UUID);
  const [first, second] = rows.submissions;
  assert.deepEqual(first.papers, [
    {
      paperId: paperId.get("nrc"),
      files: [
        { evidenceFileId: NRC_FRONT, side: "front" },
        { evidenceFileId: NRC_BACK, side: "back" },
      ],
    },
    {
      paperId: paperId.get("household"),
      files: [{ evidenceFileId: HOUSEHOLD, side: null }],
    },
  ]);
  // The retired paper's file isn't copied: every file of a paper attempt belongs to a paper.
  assert.deepEqual(first.files, [
    { evidenceFileId: NRC_FRONT, sortOrder: 0 },
    { evidenceFileId: NRC_BACK, sortOrder: 1 },
    { evidenceFileId: HOUSEHOLD, sortOrder: 2 },
  ]);
  assert.deepEqual(second.papers, [
    {
      paperId: paperId.get("nrc"),
      files: [{ evidenceFileId: NRC_FRONT_2, side: "front" }],
    },
  ]);
  // Papers of another step never take these ids.
  const originals = rows.papers.find(
    (p) => p.taskStepId !== notary.id && p.paperCode === "nrc",
  );
  assert.notEqual(originals?.id, paperId.get("nrc"));
});

type Decision = "approved" | "changes_requested";
/** One paper attempt sending `codes` (one file each), with staff decisions per code. */
const paperAttempt = (
  attempt: number,
  status: "submitted" | "changes_requested" | "approved",
  codes: string[],
  decisions: Record<string, Decision> = {},
): CarriedStep["attempts"][number] => ({
  id: `a0000000-0000-4000-8000-0000000001${attempt}0`,
  attempt,
  status,
  acknowledgments: [],
  submittedAt: `2026-11-2${attempt}T09:00:00.000Z`,
  submittedBy: 42,
  files: codes.map((code, i) => ({
    evidenceFileId: `f0000000-0000-4000-8000-0000000002${attempt}${i}`,
    sortOrder: i,
    paperCode: code,
    side: null,
  })),
  reviews: Object.entries(decisions).map(([paperCode, status]) => ({
    paperCode,
    status,
  })),
});
const notaryWith = (
  status: CarriedStep["status"],
  ...attempts: CarriedStep["attempts"]
): CarriedStep =>
  prev("legalized-papers", "legalized-papers:stage-notary", {
    status,
    completedAt: status === "completed" ? "2026-12-01T09:00:00.000Z" : null,
    attempts,
  });
const notaryOf = (rows: ReturnType<typeof mod.copyRows>) =>
  rows.steps.find((s) => s.stepKey === "legalized-papers:stage-notary");
const originalsDone = () =>
  prev("legalized-papers", "legalized-papers:stage-originals");

test("paper carry-over: Fix needed whose only flagged paper was dropped becomes completed, completing its task", () => {
  const rows = mod.copyRows(legalizedTree([paper("nrc"), paper("household")]), [
    originalsDone(),
    notaryWith(
      "changes_requested",
      paperAttempt(1, "changes_requested", ["nrc", "household", "retired"], {
        nrc: "approved",
        household: "approved",
        retired: "changes_requested",
      }),
    ),
  ]);
  const notary = notaryOf(rows);
  assert.equal(notary?.status, "completed");
  // No date carried: the insert stamps now() on a completed row.
  assert.equal(notary?.completedAt, null);
  assert.equal(
    rows.tasks.find((t) => t.taskKey === "legalized-papers")?.status,
    "completed",
  );
  assert.equal(rows.submissions.length, 1);
});

test("paper carry-over: Fix needed whose flagged paper was dropped, with a new required code, is current", () => {
  const rows = mod.copyRows(legalizedTree(), [
    originalsDone(),
    notaryWith(
      "changes_requested",
      paperAttempt(1, "changes_requested", ["nrc", "household", "retired"], {
        nrc: "approved",
        household: "approved",
        retired: "changes_requested",
      }),
    ),
  ]);
  assert.equal(notaryOf(rows)?.status, "current");
  assert.equal(rows.submissions.length, 1);
});

test("paper carry-over: the latest decision per paper counts, across attempts", () => {
  const tree = legalizedTree([paper("nrc"), paper("household")]);
  const flaggedThenFixed = notaryWith(
    "completed",
    paperAttempt(1, "changes_requested", ["nrc", "household"], {
      nrc: "changes_requested",
      household: "approved",
    }),
    paperAttempt(2, "approved", ["nrc"], { nrc: "approved" }),
  );
  assert.equal(
    notaryOf(mod.copyRows(tree, [originalsDone(), flaggedThenFixed]))?.status,
    "completed",
  );
  // A staff reopen on attempt 1 after attempt 2 closed: its later review wins.
  const reopened = notaryWith(
    "changes_requested",
    paperAttempt(1, "changes_requested", ["nrc", "household"], {
      nrc: "approved",
      household: "approved",
    }),
    paperAttempt(2, "approved", ["household"], { household: "approved" }),
  );
  reopened.attempts[0].reviews.push({
    paperCode: "nrc",
    status: "changes_requested",
  });
  assert.equal(
    notaryOf(mod.copyRows(tree, [originalsDone(), reopened]))?.status,
    "changes_requested",
  );
});

test("paper carry-over: a completed step with a new required code is current again", () => {
  const rows = mod.copyRows(legalizedTree(), [
    originalsDone(),
    notaryWith(
      "completed",
      paperAttempt(1, "approved", ["nrc", "household"], {
        nrc: "approved",
        household: "approved",
      }),
    ),
  ]);
  const notary = notaryOf(rows);
  assert.deepEqual([notary?.status, notary?.completedAt], ["current", null]);
  assert.equal(
    rows.tasks.find((t) => t.taskKey === "legalized-papers")?.status,
    "current",
  );
});

test("paper carry-over: only required papers decide; optional and pending_decision don't block", () => {
  const tree = legalizedTree([
    paper("nrc"),
    { ...paper("extra"), requirement: "optional" },
    { ...paper("maybe"), requirement: "pending_decision" },
    { ...paper("skip"), requirement: "not_required" },
  ]);
  const rows = mod.copyRows(tree, [
    originalsDone(),
    notaryWith(
      "changes_requested",
      paperAttempt(1, "changes_requested", ["nrc", "extra", "skip"], {
        nrc: "approved",
        extra: "changes_requested",
        skip: "changes_requested",
      }),
    ),
  ]);
  assert.equal(notaryOf(rows)?.status, "completed");
});

test("paper carry-over: an open submitted attempt keeps the step submitted, unless all its papers were dropped", () => {
  const open = notaryWith(
    "submitted",
    paperAttempt(1, "changes_requested", ["nrc", "household"], {
      nrc: "changes_requested",
      household: "approved",
    }),
    paperAttempt(2, "submitted", ["nrc"]),
  );
  const rows = mod.copyRows(legalizedTree(), [originalsDone(), open]);
  assert.equal(notaryOf(rows)?.status, "submitted");
  assert.equal(rows.submissions.length, 2);
  const tree = legalizedTree([paper("household")]);
  const orphaned = mod.copyRows(tree, [originalsDone(), open]);
  assert.equal(notaryOf(orphaned)?.status, "completed");
  // An attempt left with no papers isn't copied: nothing could ever close it.
  assert.deepEqual(
    orphaned.submissions.map((s) => [s.attempt, s.papers.length]),
    [[1, 1]],
  );
  assert.ok(orphaned.submissions.every((s) => s.papers.length > 0));
});

test("paper carry-over: when every code of every attempt is dropped, no attempt is copied and the step recomputes", () => {
  const sent = notaryWith(
    "submitted",
    paperAttempt(1, "submitted", ["retired"]),
  );
  // Nothing required remains decided: the step starts by the 05.1 rule.
  const rows = mod.copyRows(legalizedTree([paper("police")]), [
    originalsDone(),
    sent,
  ]);
  assert.equal(rows.submissions.length, 0);
  assert.equal(notaryOf(rows)?.status, "current");
  // Only optional papers left: nothing required, and still no attempt.
  const optional = mod.copyRows(
    legalizedTree([{ ...paper("police"), requirement: "optional" }]),
    [originalsDone(), sent],
  );
  assert.equal(optional.submissions.length, 0);
  assert.equal(notaryOf(optional)?.status, "current");
});

test("paper carry-over: a paper step with no paper attempts starts fresh unless staff completed it", () => {
  for (const status of ["changes_requested", "submitted"] as const) {
    const rows = mod.copyRows(legalizedTree(), [
      // An attempt-scope attempt never lands on a paper step.
      { ...notaryFixNeeded(), status, attempts: [], attempt: approved() },
    ]);
    assert.equal(
      rows.steps.find((s) => s.stepKey === "legalized-papers:stage-notary")
        ?.status,
      "locked",
      status,
    );
    assert.equal(rows.submissions.length, 0);
  }
  const recorded = mod.copyRows(legalizedTree(), [
    prev("legalized-papers", "legalized-papers:stage-originals"),
  ]);
  assert.equal(
    recorded.steps.find((s) => s.stepKey === "legalized-papers:stage-originals")
      ?.status,
    "completed",
  );
});

test("attempt-scope carry-over is unchanged: latest attempt only as attempt 1, no papers; changes_requested starts fresh", () => {
  const rows = mod.copyRows(passportTree(), [submittedPassport()]);
  assert.deepEqual(
    rows.submissions.map((s) => [s.attempt, s.papers, s.carriedFromId]),
    [[1, [], PREV_ATTEMPT]],
  );
  const fixNeeded = mod.copyRows(passportTree(), [
    { ...submittedPassport(), status: "changes_requested" },
  ]);
  assert.equal(fixNeeded.submissions.length, 0);
});

test("paper carry-over: the previous rows passed in are left as they were", () => {
  const carried = [notaryFixNeeded()];
  const before = structuredClone(carried);
  mod.copyRows(legalizedTree(), carried);
  assert.deepEqual(carried, before);
});

test("paper carry-over (08.3): an open attempt whose remaining papers are all decided is closed by rule 2; the step status follows", () => {
  // Attempt 1 is still open only because `retired` is undecided; the new template drops `retired`.
  const open = (reviews: { paperCode: string; status: "approved" | "changes_requested" }[]) => {
    const step = notaryFixNeeded();
    return {
      ...step,
      status: "submitted" as const,
      attempts: [{ ...step.attempts[0], status: "submitted" as const, reviews }],
    };
  };
  const notaryOf = (rows: ReturnType<typeof mod.copyRows>) => {
    const notary = rows.steps.find((s) => s.stepKey === "legalized-papers:stage-notary");
    assert.ok(notary);
    return {
      status: notary.status,
      attempts: rows.submissions
        .filter((s) => s.taskStepId === notary.id)
        .map((s) => s.status),
    };
  };
  const approvedBoth = [
    { paperCode: "nrc", status: "approved" as const },
    { paperCode: "household", status: "approved" as const },
  ];
  // Every required paper approved → attempt approved, step completed.
  assert.deepEqual(
    notaryOf(mod.copyRows(legalizedTree([paper("nrc"), paper("household")]), [open(approvedBoth)])),
    { status: "completed", attempts: ["approved"] },
  );
  // A Fix among them → attempt and step changes_requested.
  assert.deepEqual(
    notaryOf(
      mod.copyRows(legalizedTree([paper("nrc"), paper("household")]), [
        open([approvedBoth[0], { paperCode: "household", status: "changes_requested" }]),
      ]),
    ),
    { status: "changes_requested", attempts: ["changes_requested"] },
  );
  // A paper still undecided keeps the attempt open and the step submitted.
  assert.deepEqual(
    notaryOf(mod.copyRows(legalizedTree([paper("nrc"), paper("household")]), [open([approvedBoth[0]])])),
    { status: "submitted", attempts: ["submitted"] },
  );
});
