import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChecklistStep, LatestAttempt } from "@/features/students/types/checklist";
import { stageSubtitle, staffTurn } from "./stage-task-subtitle";

const step = (papers: number): ChecklistStep => ({
  id: "s", stepKey: "k", kind: "task", actor: "student", status: "current", dueAt: null, completedAt: null,
  content: { title: { en: "t", mm: "" } },
  papers: Array.from({ length: papers }, () => ({ paperCode: "p", requirement: "required" as never })),
  steps: [],
});
const attempt = (status: LatestAttempt["status"]): LatestAttempt => ({
  stepKey: "k", documentId: "d", attempt: 1, submittedAt: "2026-12-01T00:00:00Z", status, decidedBy: null, decidedAt: null,
});
const base = { group: "todo", status: "current" };

test("a current task whose staff record the steps shows step progress, not Not sent yet", () => {
  assert.equal(stageSubtitle({ ...base, attempt: null, steps: [step(0)] }), "progress");
});

test("a current task that waits for the student's papers keeps Not sent yet", () => {
  assert.equal(stageSubtitle({ ...base, attempt: null, steps: [step(2)] }), "notSent");
});

test("a reviewable task keeps Sent, Sent back and approved", () => {
  assert.equal(stageSubtitle({ ...base, group: "checking", attempt: attempt("submitted"), steps: [] }), "sent");
  assert.equal(stageSubtitle({ ...base, attempt: attempt("changes_requested"), steps: [] }), "sentBack");
  assert.equal(stageSubtitle({ group: "done", status: "completed", attempt: attempt("approved"), steps: [] }), "approved");
});

const node = (
  actor: ChecklistStep["actor"],
  status: ChecklistStep["status"],
  steps: ChecklistStep[] = [],
): ChecklistStep => ({ ...step(0), actor, status, steps });

test("staffTurn: Meetta's turn when every open step is staff's or the school's", () => {
  // Application sent: staff record it.
  assert.equal(staffTurn([node("student", "completed"), node("meetta", "current")]), true);
  // Waiting for the school's result.
  assert.equal(staffTurn([node("university", "current")]), true);
});

test("staffTurn: the student's turn while any open step is theirs", () => {
  assert.equal(staffTurn([node("student", "current")]), false);
  // Tuition: receipt (student) and invoice (staff) both open.
  assert.equal(staffTurn([node("student", "current", [node("student", "current"), node("meetta", "current")])]), false);
});

test("staffTurn: a current parent defers to its open children; nothing open is no one's turn", () => {
  // Receipt sent, certificate to record: only the staff child is open.
  assert.equal(staffTurn([node("student", "current", [node("student", "completed"), node("meetta", "current")])]), true);
  // A completed parent's leftover open children don't count.
  assert.equal(staffTurn([node("meetta", "completed", [node("meetta", "current")]), node("student", "current")]), false);
  assert.equal(staffTurn([node("student", "completed")]), false);
});
