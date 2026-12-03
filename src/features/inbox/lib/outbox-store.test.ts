import assert from "node:assert/strict";
import { test } from "node:test";
import type { StreamChat } from "stream-chat";
import { isUploadRefused } from "./messages";
import { createOutboxStore, flushOutbox, sendOutboxEntry } from "./outbox-store";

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

test("a message with files uploads only the missing ones, then sends once with all attachments", async () => {
  const store = createOutboxStore();
  const done = { type: "file" as const, asset_url: "u1", title: "a.pdf", custom: { mime_type: "application/pdf", file_size: 1 } };
  const mk = (id: string, name: string, uploaded?: typeof done) => ({ id, name, size: 1, kind: "file" as const, file: new File(["x"], name), progress: uploaded ? 1 : 0, uploaded });
  store.set("c", [{ id: "m", text: "", at: new Date(0), failed: false, files: [mk("f1", "a.pdf", done), mk("f2", "b.pdf")] }]);
  const sent: unknown[] = [];
  const uploads: string[] = [];
  const channel = {
    uploadFile: async ({ file }: { file: File }) => (uploads.push(file.name), { file: "u2" }),
    uploadImage: async () => ({ file: "x" }),
    sendMessage: async (body: unknown) => (sent.push(body), { message: {} }),
  };
  const client = { networkConnection: { isOnline: true }, channel: () => channel } as unknown as StreamChat;
  await flushOutbox(client, store, "c");
  assert.deepEqual(uploads, ["b.pdf"]);
  assert.equal(sent.length, 1);
  const message = (sent[0] as { message: { id: string; attachments: { asset_url: string }[] } }).message;
  assert.deepEqual([message.id, message.attachments.map((a) => a.asset_url)], ["m", ["u1", "u2"]]);
  assert.equal(store.get("c").length, 0);
});

test("a failed upload marks the message Not sent and keeps the files that finished", async () => {
  const store = createOutboxStore();
  const mk = (id: string, name: string) => ({ id, name, size: 1, kind: "file" as const, file: new File(["x"], name), progress: 0 });
  store.set("c", [{ id: "m", text: "", at: new Date(0), failed: false, files: [mk("f1", "a.pdf"), mk("f2", "b.pdf")] }]);
  const channel = {
    uploadFile: async ({ file }: { file: File }) => {
      if (file.name === "b.pdf") throw new Error("boom");
      return { file: "u1" };
    },
    sendMessage: async () => ({ message: {} }),
  };
  const client = { networkConnection: { isOnline: true }, channel: () => channel } as unknown as StreamChat;
  await flushOutbox(client, store, "c");
  const [entry] = store.get("c");
  assert.equal(entry.failed, true);
  assert.deepEqual(entry.files?.map((f) => Boolean(f.uploaded)), [true, false]);
});

test("offline: text waits, but a message with files is Not sent (never auto-sends)", async () => {
  const store = createOutboxStore();
  const file = { id: "f", name: "a.pdf", size: 1, kind: "file" as const, file: new File(["x"], "a.pdf"), progress: 0 };
  store.set("c", [{ id: "t", text: "t", at: new Date(0), failed: false }, { id: "m", text: "", at: new Date(0), failed: false, files: [file] }]);
  await flushOutbox(fakeClient(async () => ({}), false), store, "c");
  assert.deepEqual(store.get("c").map((e) => [e.id, e.failed]), [["t", false], ["m", false]]);
  store.set("c", [{ id: "m", text: "", at: new Date(0), failed: false, files: [file] }]);
  await flushOutbox(fakeClient(async () => ({}), false), store, "c");
  assert.deepEqual(store.get("c").map((e) => [e.id, e.failed]), [["m", true]]);
});

test("a file Stream refuses (400, code 4) is marked refused and never retried; a network error is not", async () => {
  const store = createOutboxStore();
  const mk = (id: string, name: string) => ({ id, name, size: 1, kind: "file" as const, file: new File(["x"], name), progress: 0 });
  const upload = (error: unknown) => async () => Promise.reject(error);
  const channel = (error: unknown) =>
    ({ uploadFile: upload(error), uploadImage: upload(error), sendMessage: async () => ({ message: {} }) }) as unknown as Parameters<typeof sendOutboxEntry>[0];
  const refused = { id: "m", text: "", at: new Date(0), failed: false, files: [mk("f1", "fake.pdf")] };
  store.set("c", [refused]);
  await assert.rejects(sendOutboxEntry(channel({ code: 4, status: 400, message: "bad file" }), store, "c", refused));
  assert.equal(store.get("c")[0].files?.[0].refused, true);

  const flaky = { id: "n", text: "", at: new Date(0), failed: false, files: [mk("f2", "ok.pdf")] };
  store.set("c", [flaky]);
  await assert.rejects(sendOutboxEntry(channel(new Error("network")), store, "c", flaky));
  assert.equal(store.get("c")[0].files?.[0].refused, undefined);
  assert.equal(isUploadRefused({ status: 503 }), false);
  assert.equal(isUploadRefused({ status: 400 }), true);
});
