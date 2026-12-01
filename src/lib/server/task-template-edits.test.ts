import assert from "node:assert/strict";
import { test } from "node:test";
import {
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
