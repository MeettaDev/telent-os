import assert from "node:assert/strict";
import { test } from "node:test";
import { staffUploadFailure } from "./staff-upload-failure";

test("a mismatch or a missing file on complete restarts the upload", () => {
  assert.equal(staffUploadFailure("UPLOAD_MISMATCH", true).action, "restart");
  assert.equal(staffUploadFailure("NOT_FOUND", true).action, "restart");
});

test("NOT_FOUND on create stops: the step is gone", () => {
  assert.deepEqual(staffUploadFailure("NOT_FOUND", false), { action: "stop", message: "stale" });
});

test("UNAVAILABLE offers a retry", () => {
  assert.deepEqual(staffUploadFailure("UNAVAILABLE", false), { action: "retry", message: "retry" });
});

test("16.1: a deactivated student stops with the shared closed-account copy", () => {
  assert.deepEqual(staffUploadFailure("STUDENT_DEACTIVATED", false), { action: "stop", message: "studentDeactivated" });
  assert.deepEqual(staffUploadFailure("STUDENT_DEACTIVATED", true), { action: "stop", message: "studentDeactivated" });
});
