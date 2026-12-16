import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ChecklistStep,
  ChecklistTask,
  WorkflowStatus,
} from "../types/checklist";
import {
  actionsFor,
  canRemind,
  groupStageTasks,
  hasLongTermStep,
  openUploadDocument,
  stageDueDates,
  taskGroup,
} from "./stage-tasks";

const text = (en: string) => ({ en, mm: "" });
const step = (
  id: string,
  status: WorkflowStatus = "locked",
  kind: ChecklistStep["kind"] = "upload",
  steps: ChecklistStep[] = [],
): ChecklistStep => ({
  id,
  stepKey: id,
  kind,
  actor: "student",
  status,
  dueAt: null,
  completedAt: null,
  content: { title: text(id) },
  papers: [],
  opensOn: null,
  steps,
});
const task = (
  id: string,
  status: WorkflowStatus,
  patch: Partial<ChecklistTask> = {},
): ChecklistTask => ({
  id,
  taskKey: id,
  stage: "documents",
  status,
  dueAt: null,
  completedAt: null,
  content: { title: text(id) },
  steps: [],
  latestAttempt: null,
  skip: null,
  ...patch,
});

describe("taskGroup", () => {
  it("maps every status", () => {
    assert.equal(taskGroup(task("a", "submitted")), "checking");
    assert.equal(taskGroup(task("a", "current")), "todo");
    assert.equal(taskGroup(task("a", "changes_requested")), "todo");
    assert.equal(taskGroup(task("a", "locked")), "later");
    assert.equal(taskGroup(task("a", "completed")), "done");
  });
  it("a current task whose newest attempt is submitted is Checking", () => {
    const attempt = (status: "submitted" | "approved" | "changes_requested") => ({
      stepKey: "passport-copy:upload",
      documentId: "passport",
      attempt: 1,
      submittedAt: "2026-12-02T10:00:00.000Z",
      status,
      decidedBy: null,
      decidedAt: null,
    });
    const group = (
      status: WorkflowStatus,
      latestAttempt: ChecklistTask["latestAttempt"],
    ) => taskGroup(task("a", status, { latestAttempt }));
    assert.equal(group("current", attempt("submitted")), "checking");
    assert.equal(group("changes_requested", attempt("submitted")), "checking");
    assert.equal(group("current", attempt("approved")), "todo");
    assert.equal(group("current", attempt("changes_requested")), "todo");
    assert.equal(group("current", null), "todo");
  });
  it("an active task with a goal check-in step is Long-term, at any depth", () => {
    const goal = [step("s", "current", "goal_check_in")];
    const nested = [
      step("s", "current", "task", [step("t", "locked", "goal_check_in")]),
    ];
    assert.equal(taskGroup(task("a", "current", { steps: goal })), "longTerm");
    assert.equal(
      taskGroup(task("a", "changes_requested", { steps: nested })),
      "longTerm",
    );
  });
  it("09.0: an external milestone alone is not Long-term (Application, Visa keep their stage)", () => {
    const steps = [step("visa-result", "locked", "external_milestone")];
    assert.equal(taskGroup(task("visa-application", "current", { steps })), "todo");
    assert.equal(
      taskGroup(task("university-application", "submitted", { steps })),
      "checking",
    );
    assert.equal(hasLongTermStep(steps), false);
  });
  it("a locked or completed task is never Long-term; Long-term wins over Checking", () => {
    const steps = [step("s", "locked", "goal_check_in")];
    assert.equal(taskGroup(task("a", "locked", { steps })), "later");
    assert.equal(taskGroup(task("a", "completed", { steps })), "done");
    assert.equal(taskGroup(task("a", "submitted")), "checking");
    assert.equal(taskGroup(task("a", "submitted", { steps })), "longTerm");
    assert.equal(
      taskGroup(
        task("a", "submitted", {
          steps: [step("s", "current", "goal_check_in")],
        }),
      ),
      "longTerm",
    );
  });
  it("TOPIK and Bank balance are Long-term by task key, whatever their steps", () => {
    const steps = [step("s", "current", "confirmation")];
    for (const key of [
      "topik",
      "bank-balance",
      "topik-level-3",
      "bank-balance-48m",
    ])
      for (const status of [
        "current",
        "changes_requested",
        "submitted",
      ] as const)
        assert.equal(
          taskGroup(task(key, status, { taskKey: key, steps })),
          "longTerm",
        );
  });
  it("a completed TOPIK is Done, a locked one is Later", () => {
    assert.equal(
      taskGroup(task("t", "completed", { taskKey: "topik" })),
      "done",
    );
    assert.equal(
      taskGroup(task("t", "locked", { taskKey: "bank-balance" })),
      "later",
    );
  });
  it("matches the key exactly or by a dash prefix, not by similar text", () => {
    for (const key of [
      "topikal",
      "my-topik",
      "bank-balances",
      "bank",
      "passport-copy",
    ])
      assert.equal(taskGroup(task(key, "current", { taskKey: key })), "todo");
  });
  it("other kinds are not long-term", () => {
    assert.equal(
      hasLongTermStep([step("s", "current", "confirmation")]),
      false,
    );
  });
});

describe("groupStageTasks", () => {
  it("orders groups, hides empty ones and keeps only the stage", () => {
    const tasks = [
      task("done", "completed"),
      task("later", "locked"),
      task("todo", "current"),
      task("check", "submitted"),
      task("other", "current", { stage: "visa" }),
    ];
    assert.deepEqual(
      groupStageTasks(tasks, "documents").map((g) => [
        g.group,
        g.rows.map((r) => r.id),
      ]),
      [
        ["checking", ["check"]],
        ["todo", ["todo"]],
        ["later", ["later"]],
        ["done", ["done"]],
      ],
    );
  });
  it("an empty stage has no groups", () => {
    assert.deepEqual(groupStageTasks([task("a", "current")], "visa"), []);
    assert.deepEqual(groupStageTasks([], "documents"), []);
  });
  it("counts completed top-level steps, not sub-steps", () => {
    const [group] = groupStageTasks(
      [
        task("a", "current", {
          steps: [
            step("1", "completed", "upload", [step("1a", "completed")]),
            step("2", "current"),
            step("3", "locked"),
          ],
        }),
      ],
      "documents",
    );
    assert.equal(group.rows[0].stepsDone, 1);
    assert.equal(group.rows[0].stepsTotal, 3);
    assert.deepEqual(
      group.rows[0].steps.map((s) => s.status),
      ["completed", "current", "locked"],
    );
  });
});

describe("stageDueDates", () => {
  it("takes the latest due date per stage", () => {
    assert.deepEqual(
      stageDueDates([
        task("a", "current", { dueAt: "2026-10-03T00:00:00Z" }),
        task("b", "current", { dueAt: "2026-12-20T00:00:00Z" }),
        task("c", "current", { dueAt: null }),
        task("d", "locked", { stage: "visa", dueAt: "2027-02-15T00:00:00Z" }),
      ]),
      { documents: "2026-12-20T00:00:00Z", visa: "2027-02-15T00:00:00Z" },
    );
  });
  it("is empty without due dates", () => {
    assert.deepEqual(stageDueDates([task("a", "current")]), {});
  });
});

describe("canRemind", () => {
  const sent = {
    stepKey: "passport-copy:upload",
    documentId: "passport",
    attempt: 1,
    submittedAt: "2026-12-02T10:00:00.000Z",
    status: "changes_requested" as const,
    decidedBy: null,
    decidedAt: null,
  };
  it("a To do task with no attempt yet", () => {
    assert.equal(canRemind(task("a", "current")), true);
    assert.equal(canRemind(task("a", "changes_requested")), true);
  });
  it("not once an attempt exists, nor outside To do", () => {
    assert.equal(canRemind(task("a", "current", { latestAttempt: sent })), false);
    assert.equal(canRemind(task("a", "submitted")), false);
    assert.equal(canRemind(task("a", "locked")), false);
    assert.equal(canRemind(task("a", "completed")), false);
    assert.equal(canRemind(task("topik", "current")), false);
  });
});

describe("actionsFor (28.1 pills)", () => {
  const attempt = (status: "submitted" | "changes_requested" | "approved") => ({
    stepKey: "topik:upload",
    documentId: "topik",
    attempt: 1,
    submittedAt: "2026-12-01T00:00:00.000Z",
    status,
    decidedBy: null,
    decidedAt: null,
  });
  const lt = (status: WorkflowStatus, skipped: boolean, sent?: ReturnType<typeof attempt>) =>
    task("topik", status, {
      skip: { lastEventId: null, skipped: skipped ? { at: "2026-12-15T00:00:00.000Z", byName: "May" } : null },
      latestAttempt: sent ?? null,
    });
  it("no attempt: Skip, or Undo once skipped", () => {
    assert.deepEqual(actionsFor(lt("current", false), false), ["skip"]);
    assert.deepEqual(actionsFor(lt("current", true), false), ["undoSkip"]);
  });
  it("a send that waits or was sent back keeps Open review beside the pill", () => {
    assert.deepEqual(actionsFor(lt("submitted", false, attempt("submitted")), false), ["openReview", "skip"]);
    assert.deepEqual(
      actionsFor(lt("changes_requested", false, attempt("changes_requested")), false),
      ["openReview", "skip"],
    );
    assert.deepEqual(actionsFor(lt("submitted", true, attempt("submitted")), false), ["openReview", "undoSkip"]);
  });
  it("a completed task has no skip pill; a deactivated student has nothing", () => {
    assert.ok(!actionsFor(lt("completed", false), false).includes("skip"));
    assert.ok(!actionsFor(lt("completed", true), false).includes("undoSkip"));
    assert.deepEqual(actionsFor(lt("current", false), true), []);
    assert.deepEqual(actionsFor(lt("current", true), true), []);
    assert.deepEqual(actionsFor(lt("submitted", true, attempt("submitted")), true), ["openReview"]); // Open review is not a write: read-only keeps it
  });
});

describe("36.1 Q7: Open review with no attempt", () => {
  const passport = (status: WorkflowStatus) =>
    task("passport-copy", status, { steps: [step("passport-copy:upload", status)] });
  it("an in-scope upload step that is current or changes_requested", () => {
    assert.deepEqual(actionsFor(passport("current"), false), ["openReview", "remind"]);
    assert.deepEqual(actionsFor(passport("changes_requested"), false), ["openReview", "remind"]);
    assert.equal(openUploadDocument(passport("current")), "passport");
  });
  it("not locked, submitted or completed, nor a step outside the scope", () => {
    for (const status of ["locked", "submitted", "completed"] as const)
      assert.equal(openUploadDocument(passport(status)), null);
    assert.equal(openUploadDocument(task("other", "current", { steps: [step("other:upload", "current")] })), null);
  });
  it("TOPIK: the upload step, found among its sub-steps", () => {
    const topik = task("topik", "current", { steps: [step("topik:study", "completed", "task", [step("topik:upload", "current")])] });
    assert.equal(openUploadDocument(topik), "topik");
  });
});
