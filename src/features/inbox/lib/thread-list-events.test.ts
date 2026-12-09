import assert from "node:assert/strict";
import { test } from "node:test";
import { refreshesThreadList } from "./thread-list-events";

const student = { id: "7", role: "user" };

test("a student's or a staff member's new, edited or deleted message refreshes the thread list", () => {
  for (const type of ["message.new", "message.updated", "message.deleted", "notification.message_new"])
    assert.equal(refreshesThreadList({ type, message: { user: student } }), true, type);
  // Another staff member's reply ends Waiting for everyone.
  assert.equal(refreshesThreadList({ type: "message.new", message: { user: { id: "12", role: "staff" } } }), true);
  assert.equal(refreshesThreadList({ type: "reaction.new", message: { user: student } }), false);
  assert.equal(refreshesThreadList({ type: "message.new" }), false);
});

test("the `meetta` user (event lines, the welcome), meetta_event cards and other roles do not", () => {
  assert.equal(refreshesThreadList({ type: "message.new", message: { user: { id: "13", role: "admin" } } }), false);
  // The welcome: a plain `meetta` message.
  assert.equal(refreshesThreadList({ type: "message.new", message: { user: { id: "meetta", role: "user" } } }), false);
  assert.equal(refreshesThreadList({ type: "message.new", message: { user: { id: "meetta", role: "staff" } } }), false);
  assert.equal(
    refreshesThreadList({ type: "message.new", message: { user: { id: "meetta", role: "admin" }, custom: { meetta_event: { kind: "plan_sent" } } } }),
    false,
  );
  assert.equal(refreshesThreadList({ type: "message.new", message: { user: null } }), false);
});
