import assert from "node:assert/strict";
import { test } from "node:test";
import {
  stagesOf,
  templateTreeSchema,
  type AddItemInput,
  type TemplateTree,
} from "@/features/task-templates/tree-schema";
import { sampleTree, text } from "@/features/task-templates/tree-test-utils";
import * as edits from "./task-template-edits";

// The pure tree edits, without a session or a writer (task-template-draft.test.ts covers the wiring).

const item = (input: Partial<AddItemInput> = {}) => ({
  stage: "documents" as const,
  kind: "upload" as const,
  actor: "student" as const,
  required: true,
  title: text("Medical check"),
  version: 1,
  ...input,
});
const sub = (itemId: string, en: string) => ({
  itemId,
  kind: "confirmation" as const,
  actor: "student" as const,
  required: false,
  title: text(en),
  version: 1,
});
const orders = (tree: TemplateTree) =>
  tree.tasks.flatMap((task) => [
    `${task.key}=${task.sortOrder}`,
    ...task.steps.flatMap((step) => [
      `${step.key}=${step.sortOrder}`,
      ...step.papers.map((p) => `${step.key}/${p.code}=${p.config.order}`),
    ]),
  ]);
const changed = (before: string[], after: string[]) =>
  after.filter((value, i) => value !== before[i]);

test("generated keys always fit the key schema (≤ 100), and a clash still gets -2", () => {
  const tree = sampleTree();
  const long = "a".repeat(30) + " " + "b".repeat(40);
  const task = edits.addItem(tree, item({ title: text(long) }));
  assert.ok(typeof task !== "string");
  assert.equal(task.id.length, 60);
  const title = "c".repeat(30) + " " + "d".repeat(40);
  const first = edits.addSubItem(tree, sub(task.id, title));
  const second = edits.addSubItem(tree, sub(task.id, title));
  assert.ok(typeof first !== "string" && typeof second !== "string");
  assert.ok(first.id.length <= 100 && second.id.length <= 100);
  assert.equal(second.id, `${first.id}-2`);
  assert.match(first.id, /^[a-z0-9]+(?:[-:][a-z0-9]+)*$/);
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

test("addSubItem refuses a protected item: Documents task, single item, or step", () => {
  const tree = sampleTree();
  for (const itemId of ["passport-copy", "application-submit"])
    assert.equal(edits.addSubItem(tree, sub(itemId, "More")), "PROTECTED");
  assert.equal(tree.tasks[0].steps.length, 1);
});

test("moveNode and movePaper swap two order values only", () => {
  const tree = sampleTree();
  tree.tasks[0].sortOrder = 5;
  edits.addItem(tree, item({ title: text("One") }));
  edits.addItem(tree, item({ title: text("Two") }));
  // Documents: passport-copy 5, one 6, two 7.
  let before = orders(tree);
  assert.deepEqual(
    edits.moveNode(tree, { target: { taskKey: "two" }, direction: "up" }),
    {},
  );
  assert.deepEqual(changed(before, orders(tree)), ["one=7", "two=6"]);
  const step = { taskKey: "passport-copy", stepKey: "passport-copy:upload" };
  const paper = {
    title: text("Extra"),
    group: null,
    requirement: "optional" as const,
    slots: [],
    minimumFiles: 1,
    requiresFreshIssueDate: false,
    reuseEarlierEvidence: false,
  };
  edits.addPaper(tree, { step, paper });
  edits.addPaper(tree, { step, paper });
  before = orders(tree);
  assert.deepEqual(
    edits.movePaper(tree, {
      target: { ...step, code: "extra-2" },
      direction: "up",
    }),
    {},
  );
  assert.deepEqual(changed(before, orders(tree)), [
    "passport-copy:upload/extra=3",
    "passport-copy:upload/extra-2=2",
  ]);
});

test("moveNode on a tie renumbers the siblings so the move still happens", () => {
  const tree = sampleTree();
  edits.addItem(tree, item({ title: text("One") }));
  // "one" ties passport-copy and sorts first by key.
  tree.tasks[2].sortOrder = tree.tasks[0].sortOrder;
  assert.deepEqual(
    edits.moveNode(tree, {
      target: { taskKey: "passport-copy" },
      direction: "up",
    }),
    {},
  );
  assert.ok(tree.tasks[0].sortOrder < tree.tasks[2].sortOrder);
});

test("deleteNode codes: PROTECTED, LAST_ITEM, REFERENCED", () => {
  const tree = sampleTree();
  assert.equal(
    edits.deleteNode(tree, { taskKey: "passport-copy" }),
    "PROTECTED",
  );
  // The application stage's task has one top-level step; give it a new one and point at it.
  const added = edits.addItem(
    tree,
    item({ stage: "application", title: text("Portfolio") }),
  );
  assert.ok(typeof added !== "string");
  tree.tasks[1].prerequisites.push({ key: "portfolio", state: "completed" });
  assert.equal(
    edits.deleteNode(tree, {
      taskKey: "university-application",
      stepKey: "portfolio",
    }),
    "REFERENCED",
  );
  const lone = sampleTree();
  lone.tasks[1].steps = [{ ...lone.tasks[1].steps[0], key: "lone" }];
  lone.tasks[1].steps[0].parentKey = null;
  assert.equal(
    edits.deleteNode(lone, {
      taskKey: "university-application",
      stepKey: "lone",
    }),
    "LAST_ITEM",
  );
});

// ---- 18.4 Applies to ----

/** The sample plus a Documents task with two top-level steps. */
function withTopik() {
  const tree = sampleTree();
  const topik = structuredClone(tree.tasks[0]);
  topik.key = "topik";
  topik.steps = [
    { ...topik.steps[0], key: "topik:study", papers: [] },
    { ...topik.steps[0], key: "topik:take", sortOrder: 2, papers: [] },
  ];
  tree.tasks.push(topik);
  return templateTreeSchema.parse(tree);
}
const d2 = [{ routeId: "d2" }, { routeId: "d4" }, { routeId: "d2" }];

test("setApplies on a Documents item writes onto every top-level step (deduped); single items too", () => {
  const tree = withTopik();
  assert.deepEqual(
    edits.setApplies(tree, { target: { taskKey: "topik" }, applies: d2 }),
    {},
  );
  for (const step of tree.tasks[2].steps)
    assert.deepEqual(step.applicability, [
      { routeId: "d2" },
      { routeId: "d4" },
    ]);
  // Each step gets its own copy.
  assert.notEqual(
    tree.tasks[2].steps[0].applicability,
    tree.tasks[2].steps[1].applicability,
  );
  const single = { taskKey: "passport-copy", stepKey: "passport-copy:upload" };
  assert.deepEqual(
    edits.setApplies(tree, { target: single, applies: [{ visaId: "D-4" }] }),
    {},
  );
  assert.deepEqual(tree.tasks[0].steps[0].applicability, [{ visaId: "D-4" }]);
  assert.deepEqual(edits.setApplies(tree, { target: single, applies: [] }), {});
  assert.deepEqual(tree.tasks[0].steps[0].applicability, []);
});

test("setApplies elsewhere writes the item's step; a sub-item target is INVALID; unknown is NOT_FOUND", () => {
  const tree = withTopik();
  const item = {
    taskKey: "university-application",
    stepKey: "application-submit",
  };
  assert.deepEqual(
    edits.setApplies(tree, { target: item, applies: [{ universityId: "3" }] }),
    {},
  );
  assert.deepEqual(tree.tasks[1].steps[0].applicability, [
    { universityId: "3" },
  ]);
  assert.equal(
    edits.setApplies(tree, {
      target: {
        taskKey: "university-application",
        stepKey: "school-interview",
      },
      applies: [],
    }),
    "INVALID",
  );
  assert.equal(
    edits.setApplies(tree, {
      target: { taskKey: "topik", stepKey: "topik:study" },
      applies: [],
    }),
    "INVALID",
  );
  assert.equal(
    edits.setApplies(tree, { target: { taskKey: "nope" }, applies: [] }),
    "NOT_FOUND",
  );
});

test("setPaperApplies narrows one paper, protected or not", () => {
  const tree = withTopik();
  const target = {
    taskKey: "passport-copy",
    stepKey: "passport-copy:upload",
    code: "passport",
  };
  assert.deepEqual(
    edits.setPaperApplies(tree, { target, applies: [{ routeId: "d2" }] }),
    {},
  );
  assert.deepEqual(tree.tasks[0].steps[0].papers[0].applicability, [
    { routeId: "d2" },
  ]);
  assert.equal(
    edits.setPaperApplies(tree, {
      target: { ...target, code: "nope" },
      applies: [],
    }),
    "NOT_FOUND",
  );
});

test("addItem sets its conditions; addSubItem in Documents copies the item's conditions", () => {
  const tree = withTopik();
  const added = edits.addItem(tree, item({ applies: [{ routeId: "d2" }] }));
  assert.ok(typeof added === "object");
  const task = tree.tasks.find((t) => t.key === added.id);
  assert.deepEqual(task?.steps[0].applicability, [{ routeId: "d2" }]);
  const elsewhere = edits.addItem(
    tree,
    item({ stage: "application", applies: [{ visaId: "D-2" }] }),
  );
  assert.ok(typeof elsewhere === "object");
  assert.deepEqual(
    tree.tasks[1].steps.find((s) => s.key === elsewhere.id)?.applicability,
    [{ visaId: "D-2" }],
  );
  const subAdded = edits.addSubItem(tree, sub(added.id, "Second step"));
  assert.ok(typeof subAdded === "object");
  assert.deepEqual(
    task?.steps.find((s) => s.key === subAdded.id)?.applicability,
    [{ routeId: "d2" }],
  );
  // Elsewhere a sub-item follows its parent through the tree: its own list stays [].
  const child = edits.addSubItem(tree, sub(elsewhere.id, "Child"));
  assert.ok(typeof child === "object");
  assert.deepEqual(
    tree.tasks[1].steps.find((s) => s.key === child.id)?.applicability,
    [],
  );
});

// ---- 35.2 drag: moveNode toIndex, moveToStage ----

test("moveNode toIndex: drops the item at that position among its own siblings; out of range is INVALID", () => {
  const tree = sampleTree();
  for (const en of ["One", "Two", "Three"])
    edits.addItem(tree, item({ title: text(en) }));
  const documents = () =>
    tree.tasks
      .filter((t) => t.stage === "documents")
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((t) => t.key);
  assert.deepEqual(documents(), ["passport-copy", "one", "two", "three"]);
  assert.deepEqual(
    edits.moveNode(tree, { target: { taskKey: "three" }, toIndex: 1 }),
    {},
  );
  assert.deepEqual(documents(), ["passport-copy", "three", "one", "two"]);
  assert.deepEqual(
    edits.moveNode(tree, { target: { taskKey: "passport-copy" }, toIndex: 3 }),
    {},
  );
  assert.deepEqual(documents(), ["three", "one", "two", "passport-copy"]);
  assert.equal(
    edits.moveNode(tree, { target: { taskKey: "one" }, toIndex: 4 }),
    "INVALID",
  );
  // Sub-items: within their own item only.
  edits.addItem(tree, item({ stage: "application", title: text("Portfolio") }));
  edits.addSubItem(tree, sub("portfolio", "Second"));
  edits.addSubItem(tree, sub("portfolio", "First"));
  assert.deepEqual(
    edits.moveNode(tree, {
      target: { taskKey: "university-application", stepKey: "first" },
      toIndex: 0,
    }),
    {},
  );
  const children = tree.tasks[1].steps
    .filter((s) => s.parentKey === "portfolio")
    .sort((x, y) => x.sortOrder - y.sortOrder)
    .map((s) => s.key);
  assert.deepEqual(children, ["first", "second"]);
  assert.equal(
    edits.moveNode(tree, {
      target: { taskKey: "university-application", stepKey: "first" },
      toIndex: 2,
    }),
    "INVALID",
  );
});

/** The sample plus a protected Visa task, so there are two step stages. */
function withVisa() {
  const tree = sampleTree();
  tree.tasks.push({
    ...structuredClone(tree.tasks[1]),
    key: "visa-application",
    stage: "visa",
    prerequisites: [],
    steps: [
      {
        ...structuredClone(tree.tasks[1].steps[1]),
        key: "visa-number",
        parentKey: null,
        sortOrder: 4,
        prerequisites: [],
      },
    ],
  });
  return templateTreeSchema.parse(tree);
}
const taskOf = (tree: TemplateTree, key: string) =>
  tree.tasks.find((t) => t.key === key);
const stepOf = (tree: TemplateTree, key: string) =>
  tree.tasks.flatMap((t) => t.steps).find((s) => s.key === key);

test("moveToStage Documents → step stage: the single item's step becomes the target task's last top-level step", () => {
  const tree = withVisa();
  const added = edits.addItem(
    tree,
    item({ title: text("Medical"), applies: [{ routeId: "d2" }] }),
  );
  assert.ok(typeof added === "object");
  const stepKey = taskOf(tree, added.id)?.steps[0].key ?? "";
  assert.deepEqual(
    edits.moveToStage(tree, { target: { taskKey: added.id }, stage: "visa" }),
    { id: stepKey },
  );
  assert.equal(taskOf(tree, added.id), undefined);
  const visa = taskOf(tree, "visa-application");
  const moved = visa?.steps.find((s) => s.key === stepKey);
  assert.equal(moved?.parentKey, null);
  assert.equal(moved?.sortOrder, 5);
  assert.deepEqual(moved?.applicability, [{ routeId: "d2" }]);
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

/** A staff item "portfolio" with two sub-items in the protected Application task. */
function withPortfolio() {
  const tree = withVisa();
  edits.addItem(
    tree,
    item({
      stage: "application",
      title: text("Portfolio"),
      applies: [{ routeId: "d2" }, { visaId: "D-4" }],
    }),
  );
  edits.addSubItem(tree, sub("portfolio", "Draft"));
  edits.addSubItem(tree, sub("portfolio", "Final"));
  // Gaps and an order out of insertion order: the move renumbers.
  const app = taskOf(tree, "university-application");
  for (const s of app?.steps ?? [])
    if (s.key === "draft") s.sortOrder = 7;
    else if (s.key === "final") s.sortOrder = 3;
  return tree;
}

test("moveToStage step stage → Documents: a single item becomes a task keyed from its English title; one with sub-items is CANT_MOVE", () => {
  const tree = withPortfolio();
  tree.tasks[0].sortOrder = 4;
  const portfolio = {
    taskKey: "university-application",
    stepKey: "portfolio",
  };
  // Only single items cross between the two storage kinds (as when leaving Documents).
  const before = JSON.stringify(tree);
  assert.equal(
    edits.moveToStage(tree, { target: portfolio, stage: "documents" }),
    "CANT_MOVE",
  );
  assert.equal(JSON.stringify(tree), before);
  const art = edits.addItem(
    tree,
    item({
      stage: "application",
      title: text("Art portfolio"),
      applies: [{ routeId: "d2" }, { visaId: "D-4" }],
    }),
  );
  assert.deepEqual(art, { id: "art-portfolio" });
  const result = edits.moveToStage(
    tree,
    {
      target: { taskKey: "university-application", stepKey: "art-portfolio" },
      stage: "documents",
    },
    new Set(["art-portfolio-2"]),
  );
  // The slug is the step's own key, and "art-portfolio-2" was published before.
  assert.deepEqual(result, { id: "art-portfolio-3" });
  const task = taskOf(tree, "art-portfolio-3");
  assert.equal(task?.stage, "documents");
  assert.equal(task?.sortOrder, 5);
  assert.deepEqual(task?.content.title, text("Art portfolio"));
  assert.deepEqual(
    task?.steps.map((s) => [s.key, s.parentKey, s.sortOrder, s.applicability]),
    [["art-portfolio", null, 0, [{ routeId: "d2" }, { visaId: "D-4" }]]],
  );
  assert.equal(stepOf(tree, "art-portfolio") === task?.steps[0], true);
  assert.equal(
    taskOf(tree, "university-application")?.steps.some(
      (s) => s.key === "art-portfolio",
    ),
    false,
  );
  // A retitled step: the key comes from the title, not the step key.
  const renamed = withVisa();
  edits.addItem(renamed, item({ stage: "visa", title: text("Medical") }));
  stepOf(renamed, "medical")!.content.title = text("Health check");
  assert.deepEqual(
    edits.moveToStage(renamed, {
      target: { taskKey: "visa-application", stepKey: "medical" },
      stage: "documents",
    }),
    { id: "health-check" },
  );
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
  assert.equal(templateTreeSchema.safeParse(renamed).success, true);
});

test("moveToStage between step stages: the step and its sub-items change task, keys and applies kept, sub-items 0..n-1", () => {
  const tree = withPortfolio();
  assert.deepEqual(
    edits.moveToStage(tree, {
      target: { taskKey: "university-application", stepKey: "portfolio" },
      stage: "visa",
    }),
    { id: "portfolio" },
  );
  const visa = taskOf(tree, "visa-application");
  assert.deepEqual(
    visa?.steps.map((s) => [s.key, s.parentKey, s.sortOrder]),
    [
      ["visa-number", null, 4],
      ["portfolio", null, 5],
      ["final", "portfolio", 0],
      ["draft", "portfolio", 1],
    ],
  );
  assert.deepEqual(stepOf(tree, "portfolio")?.applicability, [
    { routeId: "d2" },
    { visaId: "D-4" },
  ]);
  assert.deepEqual(stepOf(tree, "final")?.applicability, []);
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

test("moveToStage refusals: CANT_MOVE, PROTECTED (on the item, not its task), UNKNOWN_STAGE, REFERENCED, LAST_ITEM, NOT_FOUND", () => {
  const tree = withPortfolio();
  const portfolio = { taskKey: "university-application", stepKey: "portfolio" };
  const move = (target: { taskKey: string; stepKey?: string }, stage: string) =>
    edits.moveToStage(tree, { target, stage });
  // A sub-item, elsewhere and in Documents.
  assert.equal(
    move({ taskKey: "university-application", stepKey: "draft" }, "visa"),
    "CANT_MOVE",
  );
  const topik = edits.addItem(tree, item({ title: text("Topik prep") }));
  assert.ok(typeof topik === "object");
  edits.addSubItem(tree, sub(topik.id, "Second"));
  const topikStep = taskOf(tree, topik.id)?.steps[0].key ?? "";
  assert.equal(
    move({ taskKey: topik.id, stepKey: topikStep }, "visa"),
    "CANT_MOVE",
  );
  // A Documents item with sub-items doesn't leave Documents.
  assert.equal(move({ taskKey: topik.id }, "visa"), "CANT_MOVE");
  // Consultation is never a target; the own stage isn't either; a stage task isn't an item.
  assert.equal(move(portfolio, "consultation"), "CANT_MOVE");
  assert.equal(move(portfolio, "application"), "CANT_MOVE");
  assert.equal(
    move({ taskKey: "university-application" }, "visa"),
    "CANT_MOVE",
  );
  assert.equal(move(portfolio, "stage-nope"), "UNKNOWN_STAGE");
  // Protected: the item's key or a protected sub-item (a protected paper sits on a protected step); Documents too.
  assert.equal(
    move(
      { taskKey: "university-application", stepKey: "application-submit" },
      "visa",
    ),
    "PROTECTED",
  );
  assert.equal(move({ taskKey: "passport-copy" }, "visa"), "PROTECTED");
  const locked = withPortfolio();
  stepOf(locked, "draft")!.key = "self-introduction";
  assert.equal(
    edits.moveToStage(locked, { target: portfolio, stage: "visa" }),
    "PROTECTED",
  );
  // NOT_FOUND: unknown item; a step stage without a task.
  assert.equal(move({ taskKey: "nope" }, "visa"), "NOT_FOUND");
  assert.equal(move(portfolio, "arrival"), "NOT_FOUND");

  // REFERENCED: the Documents task key vanishes while a prerequisite names it.
  const referenced = withVisa();
  const medical = edits.addItem(referenced, item({ title: text("Medical") }));
  assert.ok(typeof medical === "object");
  taskOf(referenced, "visa-application")!.prerequisites.push({
    key: medical.id,
    state: "completed",
  });
  assert.equal(
    edits.moveToStage(referenced, {
      target: { taskKey: medical.id },
      stage: "visa",
    }),
    "REFERENCED",
  );
  // LAST_ITEM: a step stage's task keeps one top-level step.
  const last = withVisa();
  const extra = edits.addItem(
    last,
    item({ stage: "visa", title: text("Extra") }),
  );
  assert.ok(typeof extra === "object");
  taskOf(last, "visa-application")!.steps = taskOf(
    last,
    "visa-application",
  )!.steps.filter((s) => s.key === extra.id);
  assert.equal(
    edits.moveToStage(last, {
      target: { taskKey: "visa-application", stepKey: extra.id },
      stage: "application",
    }),
    "LAST_ITEM",
  );
  assert.equal(
    edits.moveToStage(last, {
      target: { taskKey: "visa-application", stepKey: extra.id },
      stage: "documents",
    }),
    "LAST_ITEM",
  );
});

// ---- 35.3 staff stages store each item as its own task (like Documents) ----

/** withVisa plus an empty staff stage "stage-language" after Documents. */
function withStaffStage() {
  const tree = withVisa();
  tree.stages = [
    "consultation",
    "documents",
    "stage-language",
    "application",
    "visa",
    "arrival",
    "study",
  ].map((key) =>
    key.startsWith("stage-")
      ? { key, custom: { title: text("Language"), icon: "book-open" as const } }
      : { key, custom: null },
  );
  return templateTreeSchema.parse(tree);
}

test("staff stage items behave like Documents items: a task each, sub-items are its steps, Applies-to on every top-level step", () => {
  const tree = withStaffStage();
  const added = edits.addItem(
    tree,
    item({
      stage: "stage-language",
      title: text("Korean class"),
      applies: [{ routeId: "d2" }],
    }),
  );
  assert.deepEqual(added, { id: "korean-class" });
  const task = taskOf(tree, "korean-class");
  assert.equal(task?.stage, "stage-language");
  assert.equal(task?.steps.length, 1);
  const subAdded = edits.addSubItem(tree, sub("korean-class", "Book"));
  assert.ok(typeof subAdded === "object");
  assert.deepEqual(stepOf(tree, subAdded.id)?.applicability, [
    { routeId: "d2" },
  ]);
  assert.equal(stepOf(tree, subAdded.id)?.parentKey, null);
  assert.deepEqual(
    edits.setApplies(tree, {
      target: { taskKey: "korean-class" },
      applies: [],
    }),
    {},
  );
  assert.equal(
    edits.setApplies(tree, {
      target: { taskKey: "korean-class", stepKey: subAdded.id },
      applies: [],
    }),
    "INVALID",
  );
  // Its last sub-item deletes the whole task (no LAST_ITEM: an empty staff stage has no tasks).
  assert.deepEqual(
    edits.deleteNode(tree, { taskKey: "korean-class", stepKey: subAdded.id }),
    {},
  );
  assert.deepEqual(edits.deleteNode(tree, { taskKey: "korean-class" }), {});
  assert.equal(taskOf(tree, "korean-class"), undefined);
  assert.equal(
    edits.addItem(tree, item({ stage: "stage-gone" })),
    "UNKNOWN_STAGE",
  );
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

test("moveToStage with staff stages: Documents ↔ staff stage keeps the task; step stage → staff stage mints a task; unknown stage key", () => {
  const tree = withStaffStage();
  const medical = edits.addItem(tree, item({ title: text("Medical") }));
  assert.ok(typeof medical === "object");
  edits.addSubItem(tree, sub(medical.id, "Clinic"));
  // Task-per-item to task-per-item: sub-items allowed, the task changes stage.
  assert.deepEqual(
    edits.moveToStage(tree, {
      target: { taskKey: medical.id },
      stage: "stage-language",
    }),
    { id: medical.id },
  );
  assert.equal(taskOf(tree, medical.id)?.stage, "stage-language");
  assert.equal(taskOf(tree, medical.id)?.steps.length, 2);
  // Sub-items can't leave a staff stage for a step stage either.
  assert.equal(
    edits.moveToStage(tree, { target: { taskKey: medical.id }, stage: "visa" }),
    "CANT_MOVE",
  );
  const portfolio = withPortfolio();
  portfolio.stages = withStaffStage().stages;
  assert.equal(
    edits.moveToStage(portfolio, {
      target: { taskKey: "university-application", stepKey: "portfolio" },
      stage: "stage-language",
    }),
    "CANT_MOVE",
  );
  edits.addItem(
    portfolio,
    item({ stage: "application", title: text("Essay") }),
  );
  assert.deepEqual(
    edits.moveToStage(portfolio, {
      target: { taskKey: "university-application", stepKey: "essay" },
      stage: "stage-language",
    }),
    { id: "essay-2" },
  );
  assert.equal(taskOf(portfolio, "essay-2")?.stage, "stage-language");
  assert.equal(
    edits.moveToStage(tree, {
      target: { taskKey: medical.id },
      stage: "stage-other",
    }),
    "UNKNOWN_STAGE",
  );
  assert.equal(templateTreeSchema.safeParse(portfolio).success, true);
});

test("moveToStage (35.2 security): nothing leaves Consultation; a task with prerequisites or config doesn't leave a task-per-item stage for a step stage", () => {
  const tree = withVisa();
  tree.tasks.push({
    ...structuredClone(tree.tasks[1]),
    key: "consultation",
    stage: "consultation",
    prerequisites: [],
    steps: [
      {
        ...structuredClone(tree.tasks[1].steps[1]),
        key: "staff-call",
        parentKey: null,
        prerequisites: [],
      },
    ],
  });
  edits.addItem(tree, item({ stage: "consultation", title: text("Intro") }));
  assert.equal(
    edits.moveToStage(tree, {
      target: { taskKey: "consultation", stepKey: "intro" },
      stage: "documents",
    }),
    "CANT_MOVE",
  );
  const pre = edits.addItem(tree, item({ title: text("Pre") }));
  assert.ok(typeof pre === "object");
  taskOf(tree, pre.id)?.prerequisites.push({
    key: "passport-copy",
    state: "completed",
  });
  assert.equal(
    edits.moveToStage(tree, { target: { taskKey: pre.id }, stage: "visa" }),
    "CANT_MOVE",
  );
  const configured = edits.addItem(tree, item({ title: text("Long") }));
  assert.ok(typeof configured === "object");
  const task = taskOf(tree, configured.id);
  assert.ok(task);
  task.config = { duration: "long_term" };
  assert.equal(
    edits.moveToStage(tree, {
      target: { taskKey: configured.id },
      stage: "visa",
    }),
    "CANT_MOVE",
  );
});

const keysOf = (tree: TemplateTree) => (tree.stages ?? []).map((s) => s.key);

test("35.5 addStage: a new key skips every key an earlier revision used (a deleted stage's key never returns)", () => {
  const tree = sampleTree();
  const published = new Set(["stage-lang", "stage-lang-2", "passport-copy"]);
  assert.deepEqual(edits.addStage(tree, { title: text("Lang"), icon: "house" }, published), { id: "stage-lang-3" });
});

test("addStage: key stage-<slug> from English, unique in the list (-2), goes last, writes the full list on an old tree; TOO_MANY_STAGES", () => {
  const tree = sampleTree();
  assert.equal(tree.stages, undefined);
  assert.deepEqual(
    edits.addStage(tree, {
      title: text("Language course!"),
      icon: "book-open",
    }),
    { id: "stage-language-course" },
  );
  assert.deepEqual(keysOf(tree), [
    "consultation",
    "documents",
    "application",
    "visa",
    "arrival",
    "study",
    "stage-language-course",
  ]);
  assert.deepEqual(stagesOf(tree).at(-1)?.custom, {
    title: text("Language course!"),
    icon: "book-open",
  });
  assert.deepEqual(
    edits.addStage(tree, { title: text("language  COURSE"), icon: "plane" }),
    { id: "stage-language-course-2" },
  );
  // Renamed, its old title can be added again (keys never change).
  edits.updateStage(tree, {
    stage: "stage-language-course",
    title: text("Korean"),
    icon: "plane",
  });
  assert.deepEqual(
    edits.addStage(tree, { title: text("Language course"), icon: "plane" }),
    { id: "stage-language-course-3" },
  );
  // A title with no a-z/0-9 still gets a key.
  assert.deepEqual(
    edits.addStage(tree, { title: { en: "ကျောင်း", mm: "" }, icon: "house" }),
    {
      id: "stage-item",
    },
  );
  assert.deepEqual(
    edits.addStage(tree, { title: { en: "ဘာသာ", mm: "" }, icon: "house" }),
    { id: "stage-item-2" },
  );
  for (let i = 0; i < 1; i++)
    assert.ok(
      typeof edits.addStage(tree, { title: text(`S${i}`), icon: "house" }) ===
        "object",
    );
  assert.equal(keysOf(tree).length, 12);
  assert.equal(
    edits.addStage(tree, { title: text("One more"), icon: "house" }),
    "TOO_MANY_STAGES",
  );
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

test("updateStage: a staff stage's title and icon; built-ins are PROTECTED; UNKNOWN_STAGE", () => {
  const tree = withStaffStage();
  assert.deepEqual(
    edits.updateStage(tree, {
      stage: "stage-language",
      title: text("Korean"),
      icon: "calendar",
    }),
    {},
  );
  assert.deepEqual(tree.stages?.[2], {
    key: "stage-language",
    custom: { title: text("Korean"), icon: "calendar" },
  });
  assert.equal(
    edits.updateStage(tree, { stage: "visa", title: text("X"), icon: "plane" }),
    "PROTECTED",
  );
  assert.equal(
    edits.updateStage(tree, {
      stage: "stage-nope",
      title: text("X"),
      icon: "plane",
    }),
    "UNKNOWN_STAGE",
  );
});

test("deleteStage: only an empty staff stage; STAGE_NOT_EMPTY, PROTECTED, UNKNOWN_STAGE", () => {
  const tree = withStaffStage();
  edits.addItem(tree, item({ stage: "stage-language", title: text("Class") }));
  assert.equal(
    edits.deleteStage(tree, { stage: "stage-language" }),
    "STAGE_NOT_EMPTY",
  );
  assert.equal(edits.deleteStage(tree, { stage: "arrival" }), "PROTECTED");
  assert.equal(
    edits.deleteStage(tree, { stage: "stage-nope" }),
    "UNKNOWN_STAGE",
  );
  edits.deleteNode(tree, { taskKey: "class" });
  assert.deepEqual(edits.deleteStage(tree, { stage: "stage-language" }), {});
  assert.equal(keysOf(tree).includes("stage-language"), false);
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

test("moveStage: any stage but Consultation to toIndex 1..n-1; CONSULTATION_FIRST; past the end INVALID; old trees get the full list", () => {
  const tree = withStaffStage();
  assert.deepEqual(
    edits.moveStage(tree, { stage: "stage-language", toIndex: 6 }),
    {},
  );
  assert.deepEqual(keysOf(tree), [
    "consultation",
    "documents",
    "application",
    "visa",
    "arrival",
    "study",
    "stage-language",
  ]);
  assert.deepEqual(edits.moveStage(tree, { stage: "visa", toIndex: 1 }), {});
  assert.equal(keysOf(tree)[1], "visa");
  assert.equal(
    edits.moveStage(tree, { stage: "documents", toIndex: 0 }),
    "CONSULTATION_FIRST",
  );
  assert.equal(
    edits.moveStage(tree, { stage: "consultation", toIndex: 2 }),
    "CONSULTATION_FIRST",
  );
  assert.equal(edits.moveStage(tree, { stage: "visa", toIndex: 7 }), "INVALID");
  assert.equal(
    edits.moveStage(tree, { stage: "stage-nope", toIndex: 2 }),
    "UNKNOWN_STAGE",
  );
  const old = sampleTree();
  assert.deepEqual(edits.moveStage(old, { stage: "study", toIndex: 1 }), {});
  assert.deepEqual(keysOf(old), [
    "consultation",
    "study",
    "documents",
    "application",
    "visa",
    "arrival",
  ]);
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

// ---- 39.1 upload guidance ----

const KEY = "template-samples/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.webp";
const plainText = { title: text("Passport copy"), description: null, guidance: [text("PV or PE")] };

test("39.1 saveText: guide on the step (a single item's one step), null removes, undefined keeps; empty parts dropped", () => {
  const tree = sampleTree();
  const target = { taskKey: "passport-copy" };
  const guide = { preparation: text("Open the photo page"), samples: [{ id: "sample-1", label: text("Photo page"), image: { key: KEY } }], waitTips: [] };
  assert.deepEqual(edits.saveText(tree, { target, text: plainText, guide }), {});
  const step = tree.tasks[0].steps[0];
  assert.deepEqual(step.config.guide, { preparation: text("Open the photo page"), samples: guide.samples });
  assert.equal("guide" in tree.tasks[0].config, false);
  edits.saveText(tree, { target, text: plainText });
  assert.deepEqual(step.config.guide?.preparation, text("Open the photo page"));
  edits.saveText(tree, { target, text: plainText, guide: { samples: [], waitTips: [] } });
  assert.equal("guide" in step.config, false);
  edits.saveText(tree, { target, text: plainText, guide });
  edits.saveText(tree, { target, text: plainText, guide: null });
  assert.equal("guide" in step.config, false);
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

test("39.1 saveText: stage What we check only on a paper step; a task with several steps takes no guide", () => {
  const tree = sampleTree();
  const checks = [{ id: "check-1-1", label: text("Names match") }, { id: "check-2", label: text("Clear") }];
  assert.equal(edits.saveText(tree, { target: { taskKey: "passport-copy" }, text: plainText, preparationChecks: checks }), "INVALID");
  tree.tasks[0].steps[0].config.reviewScope = "paper";
  assert.deepEqual(edits.saveText(tree, { target: { taskKey: "passport-copy" }, text: plainText, preparationChecks: checks }), {});
  assert.deepEqual(tree.tasks[0].steps[0].config.preparationChecks, checks);
  // A task with several steps (no step key): its text only.
  const multi = sampleTree();
  multi.tasks[0].steps.push({ ...structuredClone(multi.tasks[0].steps[0]), key: "passport-copy:second" });
  assert.equal(
    edits.saveText(multi, { target: { taskKey: "passport-copy" }, text: plainText, guide: { preparation: text("x") } }),
    "INVALID",
  );
});

const paperFields = {
  title: text("Passport"),
  group: null,
  requirement: "required" as const,
  slots: ["front", "back", "side-3"],
  minimumFiles: 3,
  requiresFreshIssueDate: false,
  reuseEarlierEvidence: false,
};
const target = { taskKey: "passport-copy", stepKey: "passport-copy:upload", code: "passport" };

test("39.1 updatePaper: guide and checks saved; undefined keeps them, null / [] remove them", () => {
  const tree = sampleTree();
  const guide = {
    samples: [
      { id: "front", label: text("Front") },
      { id: "back", label: text("Back"), image: { key: KEY } },
      { id: "side-3", label: text("Stamp page") },
    ],
    waitTips: [text("Two days")],
  };
  const checks = [{ id: "check-1", label: text("Stamp visible") }];
  assert.deepEqual(edits.updatePaper(tree, { target, paper: { ...paperFields, guide, preparationChecks: checks } }), {});
  const config = tree.tasks[0].steps[0].papers[0].config;
  assert.deepEqual(config.guide, guide);
  assert.deepEqual(config.preparationChecks, checks);
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
  edits.updatePaper(tree, { target, paper: paperFields });
  assert.deepEqual(tree.tasks[0].steps[0].papers[0].config.guide, guide);
  assert.deepEqual(tree.tasks[0].steps[0].papers[0].config.preparationChecks, checks);
  // Slots change without the guide: the samples no longer match, so the tree is refused.
  edits.updatePaper(tree, { target, paper: { ...paperFields, slots: ["front", "back"], minimumFiles: 2 } });
  assert.equal(templateTreeSchema.safeParse(tree).success, false);
  edits.updatePaper(tree, { target, paper: { ...paperFields, guide: null, preparationChecks: [] } });
  const cleared = tree.tasks[0].steps[0].papers[0].config;
  assert.equal("guide" in cleared || "preparationChecks" in cleared, false);
});

test("39 titles: saveText and updatePaper keep checkTitle and waitTitle", () => {
  const tree = sampleTree();
  const target1 = { taskKey: "passport-copy" };
  const titles = { checkTitle: text("Before you send"), waitTitle: text("Meanwhile") };
  edits.saveText(tree, { target: target1, text: plainText, guide: titles });
  assert.deepEqual(tree.tasks[0].steps[0].config.guide, titles);
  assert.deepEqual(edits.updatePaper(tree, { target, paper: { ...paperFields, slots: [], minimumFiles: 1, guide: titles } }), {});
  assert.deepEqual(tree.tasks[0].steps[0].papers[0].config.guide, titles);
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

test("39.1 addPaper: guide and checks on a new paper", () => {
  const tree = sampleTree();
  const result = edits.addPaper(tree, {
    step: { taskKey: target.taskKey, stepKey: target.stepKey },
    paper: { ...paperFields, slots: [], minimumFiles: 1, guide: { preparation: text("x") }, preparationChecks: [{ id: "check-1", label: text("y") }] },
  });
  assert.equal(typeof result, "object");
  const added = tree.tasks[0].steps[0].papers.at(-1)!;
  assert.deepEqual(added.config.guide, { preparation: text("x") });
  assert.deepEqual(added.config.preparationChecks, [{ id: "check-1", label: text("y") }]);
});
