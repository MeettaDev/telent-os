import assert from "node:assert/strict";
import { test } from "node:test";
import type { StreamChat } from "stream-chat";
import { createOutboxStore, flushOutbox } from "./outbox-store";

const entry = (id: string) => ({ id, text: id, at: new Date(0), failed: false });

function fakeClient(send: () => Promise<unknown>, isOnline = true) {
  return {
    networkConnection: { isOnline },
    channel: () => ({ sendMessage: send }),
  } as unknown as StreamChat;
}

test("clear (run when the staff id changes) empties every channel and tells subscribers", () => {
  const store = createOutboxStore();
  let heard = 0;
  store.subscribe(() => (heard += 1));
  store.set("student-1", [entry("a")]);
  store.set("student-2", [entry("b")]);
  assert.deepEqual(store.channelIds(), ["student-1", "student-2"]);
  store.clear();
  assert.deepEqual(store.channelIds(), []);
  assert.equal(store.get("student-1").length, 0);
  assert.equal(heard, 3);
});

test("flushOutbox sends a closed thread's message and drops it", async () => {
  const store = createOutboxStore();
  store.set("student-1", [entry("a")]);
  await flushOutbox(fakeClient(async () => ({})), store, "student-1");
  assert.equal(store.get("student-1").length, 0);
});

test("a duplicate counts as Sent, any other failure becomes Not sent, offline waits", async () => {
  const store = createOutboxStore();
  store.set("c", [entry("a")]);
  await flushOutbox(fakeClient(() => Promise.reject({ code: 4, message: "id already exists" })), store, "c");
  assert.equal(store.get("c").length, 0);

  store.set("c", [entry("b")]);
  await flushOutbox(fakeClient(() => Promise.reject({ code: 4, message: "text too long" })), store, "c");
  assert.equal(store.get("c")[0].failed, true);

  store.set("c", [entry("d")]);
  await flushOutbox(fakeClient(() => Promise.reject(new Error("net")), false), store, "c");
  assert.deepEqual(store.get("c").map((e) => [e.id, e.failed]), [["d", false]]);
});
