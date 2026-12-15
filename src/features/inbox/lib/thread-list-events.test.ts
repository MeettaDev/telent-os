import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { QueryClient } from "@tanstack/react-query";
import { cancelChatRefresh, clearThreadUnread, isMyRead, refreshesThreadList, scheduleChatRefresh } from "./thread-list-events";

const student = { id: "7", role: "user" };

test("a student's or a staff member's new, edited or deleted message refreshes the thread list", () => {
  for (const type of ["message.new", "message.updated", "message.deleted", "notification.message_new"])
    assert.equal(refreshesThreadList({ type, message: { user: student } }), true, type);
  // Another staff member's reply ends Waiting for everyone.
  assert.equal(refreshesThreadList({ type: "message.new", message: { user: { id: "12", role: "staff" } } }), true);
  // A student's reaction never changes Waiting; a staff member's ends it.
  assert.equal(refreshesThreadList({ type: "reaction.new", user: student, message: { user: student } }), false);
  for (const type of ["reaction.new", "reaction.updated", "reaction.deleted"])
    assert.equal(refreshesThreadList({ type, user: { id: "12", role: "staff" }, message: { user: student } }), true, type);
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

test("only my own read events count as a read in another tab", () => {
  assert.equal(isMyRead({ type: "notification.mark_read", user: { id: "5" } }, "5"), true);
  assert.equal(isMyRead({ type: "message.read", user: { id: "5" } }, "5"), true);
  assert.equal(isMyRead({ type: "message.read", user: { id: "6" } }, "5"), false);
  assert.equal(isMyRead({ type: "message.new", user: { id: "5" } }, "5"), false);
});

test("clearThreadUnread zeroes one student's row in every page and leaves the rest", () => {
  const data = {
    pages: [
      { threads: [{ studentId: 1, unread: 3 }, { studentId: 2, unread: 2 }] },
      { threads: [{ studentId: 1, unread: 3 }] },
    ],
  };
  const next = clearThreadUnread(data, 1);
  assert.deepEqual(next?.pages.map((p) => p.threads.map((t) => t.unread)), [[0, 2], [0]]);
  assert.equal(next?.pages[0].threads[1], data.pages[0].threads[1]);
  assert.equal(clearThreadUnread(undefined, 1), undefined);
});

test("scheduleChatRefresh coalesces a burst but flushes within 5 s under steady events", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    let calls = 0;
    const client = { invalidateQueries: () => ((calls += 1), Promise.resolve()) } as unknown as QueryClient;
    scheduleChatRefresh(client);
    scheduleChatRefresh(client);
    mock.timers.tick(1500);
    await Promise.resolve();
    assert.equal(calls, 3, "one burst = one refresh of the three keys");
    // An event every second never lets the 1.5 s trailing timer fire; the cap does.
    for (let i = 0; i < 5; i += 1) {
      scheduleChatRefresh(client);
      mock.timers.tick(1000);
    }
    await Promise.resolve();
    assert.equal(calls, 6, "flushed at 5 s");
  } finally {
    cancelChatRefresh();
    mock.timers.reset();
  }
});
