import assert from "node:assert/strict";
import { test } from "node:test";
import { showsAction } from "./shows-action";

test("no action shows nothing", () => {
  assert.equal(showsAction(false, null), false);
  assert.equal(showsAction(true, null), false);
});

test("an editable card shows every action", () => {
  assert.equal(showsAction(false, { kind: "recordResult" }), true);
  assert.equal(showsAction(false, { kind: "view", href: "/x" }), true);
});

test("a read-only card keeps link actions and drops the rest", () => {
  assert.equal(showsAction(true, { kind: "view", href: "/x" }), true);
  assert.equal(showsAction(true, { kind: "recordResult" }), false);
  assert.equal(showsAction(true, { label: "Add", href: undefined }), false);
});
