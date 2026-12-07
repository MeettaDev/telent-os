import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChecklistStep, LatestAttempt } from "@/features/students/types/checklist";
import { stageSubtitle } from "./stage-task-subtitle";

const step = (papers: number): ChecklistStep => ({
  id: "s", stepKey: "k", kind: "task", status: "current", dueAt: null, completedAt: null,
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
