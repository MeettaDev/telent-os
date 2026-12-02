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
