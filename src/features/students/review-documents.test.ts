import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isDecidable,
  readableStepKeys,
  reviewDocumentOfStep,
  reviewDocumentOfTask,
  reviewStepKeys,
  taskRowDocuments,
  taskRowStepKeys,
} from "./review-documents";

test("reviewDocumentOfStep: lookup by step key across 07–11", () => {
  assert.equal(reviewDocumentOfStep("topik:upload"), "topik");
  assert.equal(reviewDocumentOfStep("bank-balance:upload"), "bank-balance");
  assert.equal(reviewDocumentOfStep("legalized-papers:stage-mofa"), "legalized-papers");
  assert.equal(reviewDocumentOfStep("tb-test"), "tb-test");
  assert.equal(reviewDocumentOfStep("embassy-submit"), "embassy-receipt");
  // Registration slips and the tuition receipt are never reviewed.
  assert.equal(reviewDocumentOfStep("topik:register"), null);
  assert.equal(reviewDocumentOfStep("tuition-receipt"), null);
});

test("reviewStepKeys leaves out decide:false; readable keys keep it", () => {
  assert.equal(isDecidable("embassy-receipt"), false);
  assert.ok(!reviewStepKeys.includes("embassy-submit"));
  assert.ok(readableStepKeys.includes("embassy-submit"));
  for (const k of ["topik:upload", "bank-balance:upload", "self-introduction", "study-plan", "tb-test", "visa-papers"])
    assert.ok(reviewStepKeys.includes(k), k);
  assert.ok(!reviewStepKeys.includes("topik:register"));
});

test("task rows: writing pieces are not on the application row; visa row has TB and papers", () => {
  assert.deepEqual(taskRowDocuments("university-application"), []);
  assert.equal(reviewDocumentOfTask("university-application"), null);
  assert.deepEqual(taskRowDocuments("visa-application"), ["tb-test", "visa-papers", "embassy-receipt"]);
  assert.ok(!taskRowStepKeys.includes("embassy-submit"));
  assert.ok(!taskRowStepKeys.includes("study-plan"));
  assert.equal(reviewDocumentOfTask("passport-copy"), "passport");
});

test("12.1 arrival files: read-only attempt pages, never counted as waiting", () => {
  const pages = { "book-flight": "arrival-ticket", "school-check-in": "arrival-contract", "alien-registration": "arrival-arc" } as const;
  for (const [stepKey, id] of Object.entries(pages)) {
    assert.equal(reviewDocumentOfStep(stepKey), id);
    assert.equal(isDecidable(id), false);
    assert.ok(readableStepKeys.includes(stepKey), stepKey);
    assert.ok(!reviewStepKeys.includes(stepKey), stepKey);
  }
});
