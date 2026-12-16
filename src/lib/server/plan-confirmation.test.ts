import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { stagesOf, type TemplateTree } from "@/features/task-templates/tree-schema";
import { testEnv } from "./auth-test-utils";
import type {
  CarriedStep,
  CarryFacts,
  ConfirmStore,
  CopyRows,
  JourneyState,
} from "./plan-confirmation";

let mod: typeof import("./plan-confirmation");
/** copyRows with the tree's own stage order (as confirmPlan passes the published tree's). */
const copy = (tree: TemplateTree, ...rest: CopyRest) => mod.copyRows(tree, stagesOf(tree).map((s) => s.key), ...rest);
type CopyRest = Parameters<typeof import("./plan-confirmation").copyRows> extends [unknown, unknown, ...infer R] ? R : never;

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
  const rows = copy(tree);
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
  assert.throws(() => copy(tree), /form-preview/);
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
/** 09.0: the carry rules' facts on a replacement (same program, no records by default). */
const sameProgramFacts: CarryFacts = {
  previousProgramId: "yonsei-language",
  planTopik: null,
  programMinTopik: null,
  routeMinTopik: null,
  programKrw: null,
  routeCapitalKrw: null,
  routeRegionalKrw: null,
  region: null,
  mmkPerKrw: null,
  scoreLevel: null,
  reportMmk: null,
  outcomes: {},
  skipped: [],
};
let carryFacts: CarryFacts = sameProgramFacts;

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
        async carryFacts() {
          order.push("carryFacts");
          return carryFacts;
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
    currentStage: "consultation",
    currentStageKey: null,
  };
  tree = published();
  writes = [];
  failWrite = false;
  order = [];
  carriedSteps = [];
  carryFacts = sameProgramFacts;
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
      stages: null,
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
  assert.deepEqual(rows.currentStage, { stage: "documents", stageKey: null });
});

test("confirmPlan: with no open required task the current stage is the last visible one (35.5)", async () => {
  // An optional open task doesn't hold the stage back.
  tree = {
    revision: 6,
    tasks: [
      consultation,
      task("extra", [step("extra:upload")], { required: false }),
    ],
  };
  await mod.confirmPlan(input(), store);
  assert.deepEqual(writes[0].currentStage, { stage: "documents", stageKey: null });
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
  assert.deepEqual(writes[0].currentStage, { stage: "application", stageKey: null });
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
      currentStage: "consultation",
      currentStageKey: null,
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

test("confirmPlan: a corrupt published tree is TEMPLATE_INVALID before writing (35.5)", async () => {
  tree = { revision: 6, tasks: "nope" };
  assert.deepEqual(await mod.confirmPlan(input(), store), { ok: false, code: "TEMPLATE_INVALID" });
  // A task in a stage the list lacks, a duplicate stage, a staff stage without its title.
  const bad = [
    { ...staged(), tasks: [consultation, task("lang", [step("lang:a")], { stage: "stage-gone" })] },
    { ...staged(), stages: [...staged().stages!, { key: "documents", custom: null }] },
    { ...staged(), stages: staged().stages!.map((s) => (s.key === "stage-lang" ? { ...s, custom: null } : s)) },
  ];
  for (const t of bad) {
    tree = t;
    assert.deepEqual(await mod.confirmPlan(input(), store), { ok: false, code: "TEMPLATE_INVALID" });
  }
  assert.equal(writes.length, 0);
});

// ---- 35.5: staff stages and the stage order ----

/** Consultation, Visa moved before Documents, a staff stage after Documents holding a required task. */
const STAFF_ORDER = ["consultation", "visa", "documents", "stage-lang", "application", "arrival", "study"];
const staged = (): TemplateTree => ({
  revision: 6,
  stages: STAFF_ORDER.map((key) =>
    key === "stage-lang"
      ? { key, custom: { title: text("Language course"), icon: "book-open" as const } }
      : { key, custom: null },
  ),
  tasks: [
    consultation,
    task("passport", [step("passport:upload")], { required: false }),
    task("lang", [step("lang:class")], { stage: "stage-lang" }),
    task("application", [step("submit")], { stage: "application" }),
  ],
});

test("35.5 confirmPlan: writes the stages snapshot, copies stage_key with the host, and the current stage follows the order", async () => {
  tree = staged();
  await mod.confirmPlan(input(), store);
  const rows = writes[0];
  assert.deepEqual(
    rows.checklist.stages,
    STAFF_ORDER.map((key) =>
      key === "stage-lang"
        ? { key, title: text("Language course"), icon: "book-open" }
        : { key, title: null, icon: null },
    ),
  );
  const lang = rows.tasks.find((t) => t.taskKey === "lang");
  assert.deepEqual([lang?.stage, lang?.stageKey], ["documents", "stage-lang"]);
  const passport = rows.tasks.find((t) => t.taskKey === "passport");
  assert.deepEqual([passport?.stage, passport?.stageKey], ["documents", null]);
  // Passport is optional: the required Language course task holds the student in its stage.
  assert.deepEqual(rows.currentStage, { stage: "documents", stageKey: "stage-lang" });
});

test("35.5 (review N4) copyRows: a staff-stage tree without its stage list copies with the order passed", () => {
  const tasksOnly: TemplateTree = { ...staged(), stages: undefined };
  const rows = mod.copyRows(tasksOnly, STAFF_ORDER);
  const lang = rows.tasks.find((t) => t.taskKey === "lang");
  assert.deepEqual([lang?.stage, lang?.stageKey], ["documents", "stage-lang"]);
  const application = rows.tasks.find((t) => t.taskKey === "application");
  assert.deepEqual([application?.stage, application?.stageKey], ["application", null]);
});

test("35.5 confirmPlan: a tree without stages writes a NULL snapshot and no stage_key", async () => {
  await mod.confirmPlan(input(), store);
  assert.equal(writes[0].checklist.stages, null);
  assert.ok(writes[0].tasks.every((t) => t.stageKey === null));
});

test("35.5 confirmPlan: never back, by position in the new order", async () => {
  if (state) {
    state.activeChecklistId = "c0000000-0000-4000-8000-000000000001";
    state.currentStage = "application";
  }
  tree = staged();
  await mod.confirmPlan(input(), store);
  // Application sits after the staff stage in the new order: the student stays there.
  assert.deepEqual(writes[0].currentStage, { stage: "application", stageKey: null });
});

test("35.5 confirmPlan: a current staff stage the new order lacks counts at its host's position", async () => {
  if (state) {
    state.activeChecklistId = "c0000000-0000-4000-8000-000000000001";
    state.currentStage = "visa";
    state.currentStageKey = "stage-gone";
  }
  // Default order: Passport holds Documents open; stage-gone counts as its host, Visa, which is later.
  tree = published();
  await mod.confirmPlan(input(), store);
  assert.deepEqual(writes[0].currentStage, { stage: "visa", stageKey: null });
});

test("35.5 confirmPlan: a current staff stage kept in the new order stays when the derived stage is earlier", async () => {
  if (state) {
    state.activeChecklistId = "c0000000-0000-4000-8000-000000000001";
    state.currentStage = "documents";
    state.currentStageKey = "stage-lang";
  }
  const t = staged();
  t.tasks[1].required = true; // Passport (Documents) open and required: earlier than stage-lang.
  tree = t;
  await mod.confirmPlan(input(), store);
  assert.deepEqual(writes[0].currentStage, { stage: "documents", stageKey: "stage-lang" });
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
  const rows = copy(tree, carried);
  return Object.fromEntries([
    ...rows.tasks.map((t) => [t.taskKey, t.status]),
    ...rows.steps.map((s) => [s.stepKey, s.status]),
  ]);
};

test("carry-over: a submitted step keeps its status and dates, and its latest attempt becomes attempt 1", () => {
  const rows = copy(passportTree(), [submittedPassport()]);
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
  const rows = copy(passportTree(), carried);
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
    const rows = copy(passportTree(), carried);
    const upload = rows.steps.find((s) => s.stepKey === "passport:upload");
    assert.deepEqual(
      [upload?.status, upload?.submittedAt, rows.submissions.length],
      ["current", null, 0],
      status,
    );
  }
});

test("carry-over: matched by task key and step key, else (35.2, a moved item) by step key alone; steps the new copy lacks stay behind", () => {
  const leftOut = copy(passportTree(), [
    prev("passport", "left-out-step"),
  ]);
  assert.equal(
    leftOut.steps.find((s) => s.stepKey === "passport:upload")?.status,
    "current",
  );
  assert.equal(leftOut.submissions.length, 0);
  // The same step key under another task key: the item moved stage, so it carries.
  const rows = copy(passportTree(), [
    prev("other-task", "passport:upload"),
  ]);
  assert.equal(
    rows.steps.find((s) => s.stepKey === "passport:upload")?.status,
    "completed",
  );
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
    "carryFacts",
    "write",
  ]);
  assert.equal(
    writes[0].tasks.find((t) => t.taskKey === "passport")?.status,
    "completed",
  );
  assert.deepEqual(writes[0].currentStage, { stage: "application", stageKey: null });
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
  const rows = copy(passportTree(), [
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
  const rows = copy(legalizedTree(), carried);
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
  const rows = copy(legalizedTree(), [notaryFixNeeded()]);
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
  const rows = copy(legalizedTree([paper("nrc"), paper("household")]), [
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
  const rows = copy(legalizedTree(), [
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
    notaryOf(copy(tree, [originalsDone(), flaggedThenFixed]))?.status,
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
    notaryOf(copy(tree, [originalsDone(), reopened]))?.status,
    "changes_requested",
  );
});

test("paper carry-over: a completed step with a new required code is current again", () => {
  const rows = copy(legalizedTree(), [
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
  const rows = copy(tree, [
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

test("paper carry-over (08.4): Legalized takes stageStatus: two open attempts and a required To do paper is current", () => {
  const open = notaryWith(
    "submitted",
    paperAttempt(1, "submitted", ["nrc"]),
    paperAttempt(2, "submitted", ["household"]),
  );
  // police (required) was never sent.
  const rows = copy(legalizedTree(), [originalsDone(), open]);
  assert.equal(notaryOf(rows)?.status, "current");
  assert.deepEqual(rows.submissions.map((s) => s.status), ["submitted", "submitted"]);
  // Every required paper sent: submitted.
  const sent = copy(legalizedTree([paper("nrc"), paper("household")]), [originalsDone(), open]);
  assert.equal(notaryOf(sent)?.status, "submitted");
  // A Fix among them: changes_requested even with another paper open.
  const fix = notaryWith(
    "changes_requested",
    paperAttempt(1, "changes_requested", ["nrc"], { nrc: "changes_requested" }),
    paperAttempt(2, "submitted", ["household"]),
  );
  assert.equal(
    notaryOf(copy(legalizedTree([paper("nrc"), paper("household")]), [originalsDone(), fix]))?.status,
    "changes_requested",
  );
});

test("paper carry-over (08.4 rule 0): a Legalized stage whose previous stage isn't completed stays locked; its attempts carry", () => {
  const open = notaryWith(
    "submitted",
    paperAttempt(1, "changes_requested", ["nrc"], { nrc: "changes_requested" }),
    paperAttempt(2, "submitted", ["household"]),
  );
  // Originals not carried: it starts current, so Notary's prerequisite is unmet.
  const rows = copy(legalizedTree([paper("nrc"), paper("household")]), [open]);
  assert.equal(notaryOf(rows)?.status, "locked");
  assert.equal(rows.submissions.length, 2);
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
  const rows = copy(legalizedTree([paper("nrc"), paper("household")]), [originalsDone(), open]);
  assert.equal(notaryOf(rows)?.status, "submitted");
  assert.equal(rows.submissions.length, 2);
  const tree = legalizedTree([paper("household")]);
  const orphaned = copy(tree, [originalsDone(), open]);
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
  const rows = copy(legalizedTree([paper("police")]), [
    originalsDone(),
    sent,
  ]);
  assert.equal(rows.submissions.length, 0);
  assert.equal(notaryOf(rows)?.status, "current");
  // Only optional papers left: nothing required, and still no attempt.
  const optional = copy(
    legalizedTree([{ ...paper("police"), requirement: "optional" }]),
    [originalsDone(), sent],
  );
  assert.equal(optional.submissions.length, 0);
  assert.equal(notaryOf(optional)?.status, "current");
});

test("paper carry-over: a paper step with no paper attempts starts fresh unless staff completed it", () => {
  for (const status of ["changes_requested", "submitted"] as const) {
    const rows = copy(legalizedTree(), [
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
  const recorded = copy(legalizedTree(), [
    prev("legalized-papers", "legalized-papers:stage-originals"),
  ]);
  assert.equal(
    recorded.steps.find((s) => s.stepKey === "legalized-papers:stage-originals")
      ?.status,
    "completed",
  );
});

test("attempt-scope carry-over is unchanged: latest attempt only as attempt 1, no papers; changes_requested starts fresh", () => {
  const rows = copy(passportTree(), [submittedPassport()]);
  assert.deepEqual(
    rows.submissions.map((s) => [s.attempt, s.papers, s.carriedFromId]),
    [[1, [], PREV_ATTEMPT]],
  );
  const fixNeeded = copy(passportTree(), [
    { ...submittedPassport(), status: "changes_requested" },
  ]);
  assert.equal(fixNeeded.submissions.length, 0);
});

test("paper carry-over: the previous rows passed in are left as they were", () => {
  const carried = [notaryFixNeeded()];
  const before = structuredClone(carried);
  copy(legalizedTree(), carried);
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
    notaryOf(copy(legalizedTree([paper("nrc"), paper("household")]), [originalsDone(), open(approvedBoth)])),
    { status: "completed", attempts: ["approved"] },
  );
  // A Fix among them → attempt and step changes_requested.
  assert.deepEqual(
    notaryOf(
      copy(legalizedTree([paper("nrc"), paper("household")]), [
        originalsDone(),
        open([approvedBoth[0], { paperCode: "household", status: "changes_requested" }]),
      ]),
    ),
    { status: "changes_requested", attempts: ["changes_requested"] },
  );
  // A paper still undecided keeps the attempt open and the step submitted.
  assert.deepEqual(
    notaryOf(copy(legalizedTree([paper("nrc"), paper("household")]), [originalsDone(), open([approvedBoth[0]])])),
    { status: "submitted", attempts: ["submitted"] },
  );
});

// ---------- 09.0 carry rules 1–4 ----------

const s09 = (key: string, sortOrder: number, prereq: string[] = [], over: Partial<Step> = {}) =>
  step(key, { sortOrder, prerequisites: needs(...prereq), completion: "manual", ...over });
const journeyTree = (): TemplateTree => ({
  revision: 7,
  tasks: [
    consultation,
    task("topik", [
      s09("topik:study", 1),
      s09("topik:register", 2, ["topik:study"]),
      s09("topik:test", 3, ["topik:register"]),
      s09("topik:score", 4, ["topik:test"]),
      s09("topik:upload", 5, [], { prerequisites: [{ key: "topik:score", state: "completed", outcome: "target_level_reached" }] }),
    ], { prerequisites: needs("plan-confirmed") }),
    task("bank-balance", [
      s09("bank-balance:plan", 1),
      s09("bank-balance:save", 2, ["bank-balance:plan"]),
      s09("bank-balance:hold", 3, ["bank-balance:save"]),
      s09("bank-balance:certificate", 4, ["bank-balance:hold"]),
      s09("bank-balance:upload", 5, ["bank-balance:hold"]),
    ], { prerequisites: needs("plan-confirmed") }),
    task("university-application", [
      s09("application-submit", 1),
      s09("application-result", 2, ["application-submit"]),
      s09("acceptance-tuition", 3, [], { prerequisites: [{ key: "application-result", state: "completed", outcome: "accepted" }] }),
    ], { stage: "application", prerequisites: needs("plan-confirmed") }),
    task("visa-application", [
      s09("visa-number", 1),
      s09("tb-test", 2, ["visa-number"], { completion: "review" }),
      s09("visa-papers", 3, ["tb-test"]),
    ], {
      stage: "visa",
      prerequisites: [{ key: "acceptance-tuition", state: "completed", outcome: "admission_certificate_received" }],
    }),
  ],
});
const allPrevious = (): CarriedStep[] => [
  ...["topik:study", "topik:register", "topik:test", "topik:score", "topik:upload"].map((k) => prev("topik", k)),
  ...["bank-balance:plan", "bank-balance:save", "bank-balance:hold", "bank-balance:certificate", "bank-balance:upload"].map((k) => prev("bank-balance", k)),
  ...["application-submit", "application-result", "acceptance-tuition"].map((k) => prev("university-application", k)),
  prev("visa-application", "visa-number"),
  prev("visa-application", "tb-test", { attempt: approved() }),
];
const ctx = (over: Partial<import("./plan-confirmation").CarryContext> = {}) => ({
  newProgram: false,
  scoreMet: true,
  saveMet: true,
  outcomeOf: (key: string) =>
    ({ "application-result": "accepted", "acceptance-tuition": "admission_certificate_received", "topik:score": "target_level_reached" })[key] ?? null,
  ...over,
});
const statusOf = (rows: ReturnType<typeof import("./plan-confirmation").copyRows>, key: string) =>
  rows.steps.find((s) => s.stepKey === key)?.status;

test("09.0 same program, targets met: everything carries; visa opens on the admission outcome", () => {
  const rows = copy(journeyTree(), allPrevious(), ctx());
  for (const k of ["topik:upload", "bank-balance:upload", "acceptance-tuition", "tb-test"]) assert.equal(statusOf(rows, k), "completed", k);
  assert.equal(statusOf(rows, "visa-papers"), "current");
  assert.equal(rows.submissions.length, 1);
});

test("09.0 rule 1: a new program copies no application step and no visa step except an approved TB", () => {
  const rows = copy(journeyTree(), allPrevious(), ctx({ newProgram: true, outcomeOf: () => null }));
  assert.equal(statusOf(rows, "application-submit"), "current");
  assert.equal(statusOf(rows, "application-result"), "locked");
  assert.equal(statusOf(rows, "acceptance-tuition"), "locked");
  assert.equal(statusOf(rows, "visa-number"), "locked");
  // TB carries with its attempt even though Visa is locked (rule 4's exception).
  assert.equal(statusOf(rows, "tb-test"), "completed");
  assert.equal(rows.submissions.length, 1);
  // A TB that was not approved does not carry.
  const notApproved = allPrevious().map((p) => (p.stepKey === "tb-test" ? { ...p, status: "submitted" as const } : p));
  const again = copy(journeyTree(), notApproved, ctx({ newProgram: true, outcomeOf: () => null }));
  assert.equal(statusOf(again, "tb-test"), "locked");
  assert.equal(again.submissions.length, 0);
});

test("09.0 rules 2–3: a higher TOPIK target reopens Score and drops Upload; a lower one completes a current Score", () => {
  const rows = copy(journeyTree(), allPrevious(), ctx({ scoreMet: false }));
  assert.equal(statusOf(rows, "topik:test"), "completed");
  assert.equal(statusOf(rows, "topik:score"), "current");
  assert.equal(statusOf(rows, "topik:upload"), "locked");
  const current = allPrevious().map((p) =>
    p.stepKey === "topik:score" ? { ...p, status: "current" as const, completedAt: null } : p.stepKey === "topik:upload" ? { ...p, status: "locked" as const } : p,
  );
  const lower = copy(journeyTree(), current, ctx({ scoreMet: true }));
  assert.equal(statusOf(lower, "topik:score"), "completed");
  assert.equal(statusOf(lower, "topik:upload"), "current");
});

test("09.0 rules 2–3: Save below the new bank target is current and Hold, Certificate, Upload don't carry", () => {
  const rows = copy(journeyTree(), allPrevious(), ctx({ saveMet: false }));
  assert.equal(statusOf(rows, "bank-balance:plan"), "completed");
  assert.equal(statusOf(rows, "bank-balance:save"), "current");
  for (const k of ["bank-balance:hold", "bank-balance:certificate", "bank-balance:upload"]) assert.equal(statusOf(rows, k), "locked", k);
});

test("09.0 rule 4: a task whose prerequisites are unmet carries nothing, except an approved TB (N10, any program)", () => {
  // Same program but the admission outcome is gone (e.g. the result was corrected).
  const rows = copy(journeyTree(), allPrevious(), ctx({
    outcomeOf: (key) => (key === "application-result" ? "accepted" : null),
  }));
  assert.equal(statusOf(rows, "acceptance-tuition"), "completed");
  assert.equal(statusOf(rows, "visa-number"), "locked");
  assert.equal(statusOf(rows, "tb-test"), "completed");
  const tb = rows.steps.find((s) => s.stepKey === "tb-test");
  assert.deepEqual(rows.submissions.map((x) => x.taskStepId), [tb?.id]);
});

test("09.0 carryContextOf: new program, targets from the new checklist, TOPIK outcome derived", () => {
  const facts = {
    previousProgramId: "a", planTopik: "Level 4", programMinTopik: 2, routeMinTopik: 2,
    programKrw: 16_000_000, routeCapitalKrw: null, routeRegionalKrw: null, region: "regional", mmkPerKrw: 3,
    scoreLevel: 3, reportMmk: 48_000_000, outcomes: { "application-result": "accepted" }, skipped: [],
  };
  const c = mod.carryContextOf(facts, "b");
  assert.equal(c.newProgram, true);
  assert.equal(c.scoreMet, false);
  assert.equal(c.outcomeOf("topik:score"), "below_target");
  assert.equal(c.saveMet, true);
  assert.equal(c.outcomeOf("application-result"), "accepted");
  assert.equal(mod.carryContextOf({ ...facts, reportMmk: 47_999_999 }, "a").saveMet, false);
  assert.equal(mod.carryContextOf({ ...facts, reportMmk: null }, "a").saveMet, false);
});

// ---------- 09.0 Security B4 on the copy: parent support keeps the decision saved at send ----------

const bankPapers = (): Paper[] => [
  { ...paper("bank-certificate"), requirement: "required" },
  { ...paper("bank-statement"), requirement: "required" },
  {
    ...paper("parent-support"),
    requirement: "pending_decision",
    config: { ...paper("parent-support").config, requiredWhenAccountOwner: ["father", "mother"] },
  },
];
const bankUploadTree = (): TemplateTree => ({
  revision: 7,
  tasks: [
    consultation,
    task(
      "bank-balance",
      [step("bank-balance:upload", { config: { reviewScope: "paper" }, papers: bankPapers() })],
      { prerequisites: needs("plan-confirmed") },
    ),
  ],
});
const bankUpload = (
  status: CarriedStep["status"],
  saved: { requirement: "required" | "not_required"; reason: string },
  ...attempts: CarriedStep["attempts"]
): CarriedStep =>
  prev("bank-balance", "bank-balance:upload", {
    status,
    completedAt: status === "completed" ? "2026-12-01T09:00:00.000Z" : null,
    attempts,
    papers: [
      { code: "bank-certificate", requirement: "required", reason: null },
      { code: "bank-statement", requirement: "required", reason: null },
      { code: "parent-support", requirement: saved.requirement, reason: saved.reason },
    ],
  });
const parentSupportRow = (rows: ReturnType<typeof mod.copyRows>) =>
  rows.papers.find((p) => p.paperCode === "parent-support");
const BANK_CODES = ["bank-certificate", "bank-statement", "parent-support"];

test("09.0 B4 carry: owner father, Fix needed only on parent-support stays changes_requested with the saved decision", () => {
  const rows = copy(bankUploadTree(), [
    bankUpload(
      "changes_requested",
      { requirement: "required", reason: "bank_report:r1:father" },
      paperAttempt(1, "changes_requested", BANK_CODES, {
        "bank-certificate": "approved",
        "bank-statement": "approved",
        "parent-support": "changes_requested",
      }),
    ),
  ]);
  assert.equal(statusOf(rows, "bank-balance:upload"), "changes_requested");
  assert.deepEqual(
    [parentSupportRow(rows)?.requirement, parentSupportRow(rows)?.requirementReason],
    ["required", "bank_report:r1:father"],
  );
});

test("09.0 B4 carry: owner father, Checking keeps parent-support required; approving only the bank papers doesn't complete", async () => {
  const { stageComplete } = await import("./evidence-review-papers");
  const rows = copy(bankUploadTree(), [
    bankUpload(
      "submitted",
      { requirement: "required", reason: "bank_report:r1:father" },
      paperAttempt(1, "submitted", BANK_CODES),
    ),
  ]);
  assert.equal(statusOf(rows, "bank-balance:upload"), "submitted");
  assert.equal(parentSupportRow(rows)?.requirement, "required");
  const upload = rows.steps.find((s) => s.stepKey === "bank-balance:upload");
  const copied = rows.papers
    .filter((p) => p.taskStepId === upload?.id)
    .map((p) => ({ code: p.paperCode, requirement: p.requirement }));
  const history = [
    {
      attempt: 1,
      status: "submitted" as const,
      papers: BANK_CODES,
      reviews: [
        { paperCode: "bank-certificate", status: "approved" as const },
        { paperCode: "bank-statement", status: "approved" as const },
      ],
    },
  ];
  assert.equal(stageComplete(copied, history), false);
});

test("09.0 B4 carry: owner mine, saved not_required stays; the two bank papers complete the step", () => {
  const rows = copy(bankUploadTree(), [
    bankUpload(
      "completed",
      { requirement: "not_required", reason: "bank_report:r1:mine" },
      paperAttempt(1, "approved", ["bank-certificate", "bank-statement"], {
        "bank-certificate": "approved",
        "bank-statement": "approved",
      }),
    ),
  ]);
  assert.equal(statusOf(rows, "bank-balance:upload"), "completed");
  assert.deepEqual(
    [parentSupportRow(rows)?.requirement, parentSupportRow(rows)?.requirementReason],
    ["not_required", "bank_report:r1:mine"],
  );
});

// ---------- 09.0 paper attempts carry only where the rules let the step carry ----------

/** journeyTree with visa-papers and bank-balance:upload as paper-scope steps holding the bank papers. */
const paperJourneyTree = (): TemplateTree => {
  const tree = journeyTree();
  return {
    ...tree,
    tasks: tree.tasks.map((t) => ({
      ...t,
      steps: t.steps.map((s) =>
        s.key === "visa-papers" || s.key === "bank-balance:upload"
          ? { ...s, config: { ...s.config, reviewScope: "paper" as const }, papers: bankPapers() }
          : s,
      ),
    })),
  };
};
const approvedPapers = (taskKey: string, stepKey: string) =>
  prev(taskKey, stepKey, {
    attempts: [
      paperAttempt(1, "approved", BANK_CODES, {
        "bank-certificate": "approved",
        "bank-statement": "approved",
        "parent-support": "approved",
      }),
    ],
    papers: [
      { code: "bank-certificate", requirement: "required", reason: null },
      { code: "bank-statement", requirement: "required", reason: null },
      { code: "parent-support", requirement: "required", reason: "bank_report:r1:father" },
    ],
  });
const withPaperSteps = () => [
  ...allPrevious().map((p) =>
    p.stepKey === "bank-balance:upload" ? approvedPapers("bank-balance", "bank-balance:upload") : p,
  ),
  approvedPapers("visa-application", "visa-papers"),
];
const freshStep = (rows: ReturnType<typeof mod.copyRows>, key: string) => {
  const s = rows.steps.find((x) => x.stepKey === key);
  return {
    status: s?.status,
    submissions: rows.submissions.filter((x) => x.taskStepId === s?.id).length,
    papers: rows.papers
      .filter((p) => p.taskStepId === s?.id)
      .map((p) => [p.paperCode, p.requirement, p.requirementReason]),
  };
};
const TEMPLATE_PAPERS = [
  ["bank-certificate", "required", null],
  ["bank-statement", "required", null],
  ["parent-support", "pending_decision", null],
];

test("09.0 rule 1 (paper scope): a new program carries no visa-papers attempts or saved papers", () => {
  const rows = copy(paperJourneyTree(), withPaperSteps(), ctx({ newProgram: true }));
  assert.deepEqual(freshStep(rows, "visa-papers"), {
    status: "locked",
    submissions: 0,
    papers: TEMPLATE_PAPERS,
  });
});

test("09.0 rule 3 (paper scope): Save below the new target carries no Upload attempts or saved papers", () => {
  const rows = copy(paperJourneyTree(), withPaperSteps(), ctx({ saveMet: false }));
  assert.deepEqual(freshStep(rows, "bank-balance:upload"), {
    status: "locked",
    submissions: 0,
    papers: TEMPLATE_PAPERS,
  });
});

test("09.0 same program, target met (paper scope): the paper attempts and saved papers still carry", () => {
  const rows = copy(paperJourneyTree(), withPaperSteps(), ctx());
  for (const key of ["bank-balance:upload", "visa-papers"]) {
    const s = freshStep(rows, key);
    assert.equal(s.status, "completed", key);
    assert.equal(s.submissions, 1, key);
    assert.deepEqual(s.papers.at(-1), ["parent-support", "required", "bank_report:r1:father"], key);
  }
});

// ---------- 09.0 edge-case review: B1 and N3 ----------

test("09.0 B1: a Score locked after a retake doesn't copy as completed even when the latest level meets the target", () => {
  // What a retake leaves (TOPIK_RETAKE_LOCKS): Register current; Test, Score, Upload locked. Upload
  // keeps its Fix-needed certificate attempt in history (Q22), which must not be copied.
  const fixNeeded = approved();
  assert.ok(fixNeeded);
  const previous = allPrevious().map((p) => {
    if (p.stepKey === "topik:register") return { ...p, status: "current" as const, completedAt: null };
    if (p.stepKey === "topik:upload")
      return { ...p, status: "locked" as const, completedAt: null, attempt: { ...fixNeeded, status: "changes_requested" as const } };
    if (p.stepKey === "topik:test" || p.stepKey === "topik:score")
      return { ...p, status: "locked" as const, completedAt: null };
    return p;
  });
  const rows = copy(journeyTree(), previous, ctx({ scoreMet: true }));
  assert.equal(statusOf(rows, "topik:register"), "current");
  assert.equal(statusOf(rows, "topik:test"), "locked");
  assert.equal(statusOf(rows, "topik:score"), "locked");
  assert.equal(statusOf(rows, "topik:upload"), "locked");
  const upload = rows.steps.find((s) => s.stepKey === "topik:upload");
  assert.ok(upload);
  assert.equal(rows.submissions.filter((x) => x.taskStepId === upload.id).length, 0);
});

test("09.0 B1: a Save locked behind Plan doesn't copy as completed even when the report meets the target", () => {
  const previous = allPrevious().map((p) =>
    p.taskKey === "bank-balance" ? { ...p, status: p.stepKey === "bank-balance:plan" ? ("current" as const) : ("locked" as const), completedAt: null } : p,
  );
  const rows = copy(journeyTree(), previous, ctx({ saveMet: true }));
  assert.equal(statusOf(rows, "bank-balance:plan"), "current");
  assert.notEqual(statusOf(rows, "bank-balance:save"), "completed");
});

test("09.0 N3: with no MMK rate the target is unknown and Save and the later bank steps carry as they were", () => {
  const facts = {
    previousProgramId: "a", planTopik: null, programMinTopik: null, routeMinTopik: null,
    programKrw: 20_000_000, routeCapitalKrw: null, routeRegionalKrw: null, region: "capital",
    mmkPerKrw: null, scoreLevel: null, reportMmk: 1, outcomes: {}, skipped: [],
  };
  assert.equal(mod.carryContextOf(facts, "a").saveMet, null);
  // Source none needs no rate: met.
  assert.equal(mod.carryContextOf({ ...facts, programKrw: 0 }, "a").saveMet, true);
  const rows = copy(journeyTree(), allPrevious(), ctx({ saveMet: null }));
  for (const k of ["bank-balance:save", "bank-balance:hold", "bank-balance:certificate", "bank-balance:upload"])
    assert.equal(statusOf(rows, k), "completed", k);
});

// ---------- 28.1 Skip for now ----------

const topikGateTree = (): TemplateTree => ({
  revision: 6,
  tasks: [
    consultation,
    task("topik", [step("topik:study"), step("topik:register", { prerequisites: needs("topik:study") })], {
      prerequisites: needs("plan-confirmed"),
    }),
    task("university-application", [step("application-submit")], { stage: "application", prerequisites: needs("topik") }),
  ],
});

test("28.1 copyRows: a skipped task key counts as met, so the task waiting on it starts current and carries", () => {
  const tree = journeyTree();
  const app = tree.tasks.find((t) => t.key === "university-application");
  if (app) app.prerequisites = needs("topik", "bank-balance");
  const previous = allPrevious().map((p) =>
    p.taskKey === "topik" && p.stepKey !== "topik:study" ? { ...p, status: "locked" as const, completedAt: null } : p,
  );
  const unskipped = copy(tree, previous, ctx());
  assert.equal(unskipped.tasks.find((t) => t.taskKey === "university-application")?.status, "locked");
  const rows = copy(tree, previous, ctx({ skipped: new Set(["topik"]) }));
  assert.equal(rows.tasks.find((t) => t.taskKey === "topik")?.status, "current");
  assert.equal(rows.tasks.find((t) => t.taskKey === "university-application")?.status, "completed");
  assert.equal(statusOf(rows, "application-submit"), "completed");
});

test("28.1 carryContextOf passes the journey's skipped keys through", () => {
  assert.deepEqual([...(mod.carryContextOf({ ...sameProgramFacts, skipped: ["topik"] }, "x").skipped ?? [])], ["topik"]);
});

test("28.1 confirmPlan: a replacement keeps a skipped TOPIK skipped (University application current) and the stage", async () => {
  if (state) {
    state.activeChecklistId = "c0000000-0000-4000-8000-000000000001";
    state.currentStage = "application";
  }
  tree = topikGateTree();
  carryFacts = { ...sameProgramFacts, skipped: ["topik"] };
  await mod.confirmPlan(input(), store);
  assert.equal(writes[0].tasks.find((t) => t.taskKey === "topik")?.status, "current");
  assert.equal(writes[0].tasks.find((t) => t.taskKey === "university-application")?.status, "current");
  assert.deepEqual(writes[0].currentStage, { stage: "application", stageKey: null });
});

test("28.1 confirmPlan: the stage never moves back (an open Documents task on the new copy)", async () => {
  if (state) {
    state.activeChecklistId = "c0000000-0000-4000-8000-000000000001";
    state.currentStage = "visa";
  }
  tree = topikGateTree();
  await mod.confirmPlan(input(), store);
  assert.equal(writes[0].tasks.find((t) => t.taskKey === "university-application")?.status, "locked");
  assert.deepEqual(writes[0].currentStage, { stage: "visa", stageKey: null });
});

test("28.1 confirmPlan: a first confirm still takes the derived stage", async () => {
  tree = topikGateTree();
  carryFacts = { ...sameProgramFacts, skipped: ["topik"] };
  await mod.confirmPlan(input(), store);
  assert.deepEqual(writes[0].currentStage, { stage: "documents", stageKey: null });
});

test("28.1 confirmPlan: a replacement that adds a required Documents task leaves the stage at Application", async () => {
  if (state) {
    state.activeChecklistId = "c0000000-0000-4000-8000-000000000001";
    state.currentStage = "application";
  }
  // Passport (Documents, required) is new on this copy and starts open: nothing carries.
  tree = passportTree();
  carriedSteps = [];
  await mod.confirmPlan(input(), store);
  assert.equal(writes[0].tasks.find((t) => t.taskKey === "passport")?.status, "current");
  assert.deepEqual(writes[0].currentStage, { stage: "application", stageKey: null });
});

test("28.2: the plan-replacement Save re-check reads the latest report that is not removed", async () => {
  const seen: string[] = [];
  const run = async (q: { sql: string }) => {
    seen.push(q.sql.replace(/\s+/g, " "));
    return [];
  };
  await mod.sqlConfirmTx(run as never).carryFacts("j-1", "00000000-0000-4000-8000-000000000001", {
    universityProgramId: null, routeId: "r-1",
  } as never).catch(() => undefined);
  const text = seen.find((t) => t.includes("AS \"reportMmk\"")) ?? "";
  assert.match(text, /FROM bank_balance_reports b WHERE b\.journey_id = \? AND b\.removed_at IS NULL ORDER BY b\.reported_at DESC, b\.id DESC LIMIT 1\) AS "reportMmk"/);
});

// ---- 35.2: an item moved between stages changes task key, never step key ----

test("carry-over (35.2): a step moved to another task (Documents ↔ a step stage) keeps its status and attempt; a vanished key carries nothing", () => {
  // passport:upload moved from the Documents task "passport" into the Application task.
  const moved: TemplateTree = {
    revision: 7,
    tasks: [
      consultation,
      task("passport", [step("passport:check")], {
        prerequisites: needs("plan-confirmed"),
      }),
      task(
        "application",
        [step("apply"), step("passport:upload", { sortOrder: 2 })],
        {
          stage: "application",
          prerequisites: needs("passport"),
        },
      ),
    ],
  };
  const done = prev("passport", "passport:upload", { attempt: approved() });
  const rows = copy(moved, [done]);
  const upload = rows.steps.find((s) => s.stepKey === "passport:upload");
  const application = rows.tasks.find((t) => t.taskKey === "application");
  assert.equal(upload?.status, "completed");
  assert.equal(upload?.completedAt, "2026-12-01T09:00:00.000Z");
  assert.equal(upload?.taskId, application?.id);
  assert.equal(rows.submissions.length, 1);
  assert.equal(rows.submissions[0].carriedFromId, PREV_ATTEMPT);
  assert.equal(rows.submissions[0].taskStepId, upload?.id);
  assert.equal(rows.submissions[0].status, "approved");

  // The other way: "apply" leaves Application for a new Documents task "apply-2".
  const back: TemplateTree = {
    revision: 8,
    tasks: [
      consultation,
      task("passport", [step("passport:upload")], {
        prerequisites: needs("plan-confirmed"),
      }),
      task("application", [step("app-other")], {
        stage: "application",
        prerequisites: needs("passport"),
      }),
      task("apply-2", [step("apply")], {
        prerequisites: needs("plan-confirmed"),
      }),
    ],
  };
  const statuses = carriedStatuses(back, [
    prev("application", "apply", { attempt: approved() }),
  ]);
  assert.equal(statuses.apply, "completed");
  assert.equal(statuses["apply-2"], "completed");

  // Same task key still wins when it exists; a step key that's gone carries nothing.
  const gone = copy(passportTree(), [
    prev("passport", "passport:gone", { attempt: approved() }),
  ]);
  assert.equal(gone.submissions.length, 0);
  assert.equal(
    gone.steps.find((s) => s.stepKey === "passport:upload")?.status,
    "current",
  );
});

test("carry-over (35.2): a step moved out of a program-scoped task carries nothing under a new program; under the same program it carries", () => {
  // A staff step "portfolio" moved from university-application into the Arrival task.
  const tree: TemplateTree = {
    revision: 9,
    tasks: [
      consultation,
      task("university-application", [step("apply")], { stage: "application" }),
      task("arrival", [step("book-flight"), step("portfolio", { sortOrder: 2 })], {
        stage: "arrival",
      }),
    ],
  };
  const previous = [
    prev("university-application", "portfolio", { attempt: approved() }),
  ];
  const portfolio = (newProgram: boolean) => {
    const rows = copy(tree, previous, ctx({ newProgram }));
    return {
      status: rows.steps.find((s) => s.stepKey === "portfolio")?.status,
      submissions: rows.submissions.length,
    };
  };
  assert.deepEqual(portfolio(true), { status: "current", submissions: 0 });
  assert.deepEqual(portfolio(false), { status: "completed", submissions: 1 });
});
