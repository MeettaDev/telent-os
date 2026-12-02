import assert from "node:assert/strict";
import { test } from "node:test";
import {
  currentStageOf,
  laterStage,
  prerequisitesMet,
  settle,
  type Checklist,
  type ChecklistStep,
  type ChecklistTask,
} from "./checklist-status";

const needs = (...keys: string[]) =>
  keys.map((key) => ({ key, state: "completed" }));

function task(key: string, over: Partial<ChecklistTask> = {}): ChecklistTask {
  return {
    id: key,
    key,
    stage: "documents",
    required: true,
    completion: "children",
    prerequisites: [],
    status: "current",
    ...over,
  };
}
function step(key: string, over: Partial<ChecklistStep> = {}): ChecklistStep {
  return {
    id: key,
    taskId: "passport-copy",
    key,
    parentId: null,
    required: true,
    completion: "review",
    prerequisites: [],
    status: "current",
    ...over,
  };
}
const statusOf = (list: Checklist, id: string) =>
  [...list.tasks, ...list.steps].find((r) => r.id === id)?.status;

test("prerequisitesMet: completed or left out of the copy counts as met", () => {
  const present = new Set(["a", "b"]);
  assert.equal(
    prerequisitesMet(needs("a", "x"), new Set(["a"]), present),
    true,
  );
  assert.equal(
    prerequisitesMet(needs("a", "b"), new Set(["a"]), present),
    false,
  );
  assert.equal(prerequisitesMet([], new Set(), present), true);
});

test("currentStageOf: first stage with an open required task; study when none", () => {
  assert.equal(
    currentStageOf([
      { stage: "consultation", required: true, status: "completed" },
      { stage: "visa", required: true, status: "locked" },
      { stage: "documents", required: true, status: "current" },
      { stage: "application", required: false, status: "current" },
    ]),
    "documents",
  );
  assert.equal(
    currentStageOf([
      { stage: "documents", required: true, status: "completed" },
    ]),
    "study",
  );
});

test("laterStage: never moves back", () => {
  assert.equal(laterStage("application", "documents"), "application");
  assert.equal(laterStage("documents", "application"), "application");
});

// Student 13's shape: Passport approved completes its task; university-application waits on more.
const approvedList = (): Checklist => ({
  tasks: [
    task("plan", { stage: "consultation", status: "completed" }),
    task("passport-copy", {
      status: "submitted",
      prerequisites: needs("plan"),
    }),
    task("photo-x2", { prerequisites: needs("plan") }),
    task("university-application", {
      stage: "application",
      status: "locked",
      prerequisites: needs("plan", "passport-copy", "photo-x2"),
    }),
    task("after-passport", {
      stage: "application",
      status: "locked",
      prerequisites: needs("passport-copy"),
    }),
  ],
  steps: [
    step("plan:done", { taskId: "plan", status: "completed" }),
    step("passport-copy:upload", { status: "completed" }),
    step("photo-x2:upload", { taskId: "photo-x2" }),
    step("ua:form", { taskId: "university-application", status: "locked" }),
    step("ap:first", { taskId: "after-passport", status: "locked" }),
    step("ap:second", {
      taskId: "after-passport",
      status: "locked",
      prerequisites: needs("ap:first"),
    }),
  ],
});

test("settle approve: the task completes, tasks whose prerequisites are met open, others stay locked", () => {
  const after = settle(approvedList(), "passport-copy:upload", {
    unlock: true,
  });
  assert.equal(statusOf(after, "passport-copy"), "completed");
  assert.equal(statusOf(after, "university-application"), "locked");
  assert.equal(statusOf(after, "ua:form"), "locked");
  assert.equal(statusOf(after, "after-passport"), "current");
  assert.equal(statusOf(after, "ap:first"), "current");
  // A step still waiting on a sibling stays locked.
  assert.equal(statusOf(after, "ap:second"), "locked");
});

test("settle fix: the task goes back to current, nothing unlocks", () => {
  const list = approvedList();
  list.steps[1].status = "changes_requested";
  const after = settle(list, "passport-copy:upload", { unlock: false });
  assert.equal(statusOf(after, "passport-copy"), "current");
  assert.equal(statusOf(after, "after-passport"), "locked");
});

test("settle reopen: a completed task goes back to current; what it unlocked stays open", () => {
  const list = settle(approvedList(), "passport-copy:upload", { unlock: true });
  const reopened = {
    ...list,
    steps: list.steps.map((s) =>
      s.id === "passport-copy:upload"
        ? { ...s, status: "changes_requested" as const }
        : s,
    ),
  };
  const after = settle(reopened, "passport-copy:upload", { unlock: false });
  assert.equal(statusOf(after, "passport-copy"), "current");
  assert.equal(statusOf(after, "after-passport"), "current");
  assert.equal(statusOf(after, "ap:first"), "current");
});

test("settle: a 'children' parent step rolls up before its task; optional children don't block", () => {
  const list: Checklist = {
    tasks: [task("t", { status: "current" })],
    steps: [
      step("parent", { taskId: "t", completion: "children" }),
      step("child-a", { taskId: "t", parentId: "parent", status: "completed" }),
      step("child-b", { taskId: "t", parentId: "parent", required: false }),
    ],
  };
  const after = settle(list, "child-a", { unlock: false });
  assert.equal(statusOf(after, "parent"), "completed");
  assert.equal(statusOf(after, "t"), "completed");
});

test("settle: a task with every required step completed or submitted, one submitted, is submitted", () => {
  const list: Checklist = {
    tasks: [task("t")],
    steps: [
      step("a", { taskId: "t", status: "completed" }),
      step("b", { taskId: "t", status: "submitted" }),
    ],
  };
  assert.equal(statusOf(settle(list, "a", { unlock: true }), "t"), "submitted");
});

test("settle: a task with no required steps or completion 'none' keeps its status", () => {
  const list: Checklist = {
    tasks: [
      task("none", { completion: "none", status: "locked" }),
      task("empty", { status: "current" }),
    ],
    steps: [
      step("n", { taskId: "none", status: "completed" }),
      step("e", { taskId: "empty", required: false, status: "completed" }),
    ],
  };
  assert.equal(
    statusOf(settle(list, "n", { unlock: false }), "none"),
    "locked",
  );
  assert.equal(
    statusOf(settle(list, "e", { unlock: false }), "empty"),
    "current",
  );
});

test("settle: does not mutate its input", () => {
  const list = approvedList();
  const copy = structuredClone(list);
  settle(list, "passport-copy:upload", { unlock: true });
  assert.deepEqual(list, copy);
});
