import assert from "node:assert/strict";
import { test } from "node:test";
import { requestIdFor } from "./application-form";

test("the lost request id is kept only for identical values", () => {
  const lost = { id: "a", signature: "s1" };
  assert.equal(requestIdFor(lost, "s1", () => "b"), "a");
  assert.equal(requestIdFor(lost, "s2", () => "b"), "b");
  assert.equal(requestIdFor(null, "s1", () => "b"), "b");
});
