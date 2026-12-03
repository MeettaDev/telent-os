import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { AttachmentGateway, StoredMessage } from "./chat-attachments";

// Staff delete of their own attachment message (13.2) over a fake Stream. The node-sdk adapter is
// checked against the dev Stream app during UAT.
let mod: typeof import("./chat-attachments");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./chat-attachments");
});

const ME = 7;
let staff: { userId: number } | null;
let messages: Map<string, StoredMessage>;
let calls: string[];
let failOn: string | null;
let logged: string[];

const photo = { type: "image", image_url: "https://asia-southeast1.gcp.stream-io-cdn.com/1/attachments/a.jpg?sig=1" };
const pdf = { type: "file", asset_url: "https://asia-southeast1.gcp.stream-io-cdn.com/1/attachments/b.pdf?sig=2", title: "b.pdf" };
// Not on Stream's CDN: never sent to Stream's delete endpoints.
const foreign = { type: "file", asset_url: "https://evil.test/x.pdf", title: "x.pdf" };
const linkPreview = { type: "image", image_url: "https://example.com/og.png", og_scrape_url: "https://example.com" };

const stored = (id: string, userId: string, attachments: StoredMessage["attachments"]): StoredMessage => ({
  id,
  cid: "student_chat:student-10",
  userId,
  deleted: false,
  attachments,
});

beforeEach(() => {
  staff = { userId: ME };
  calls = [];
  failOn = null;
  logged = [];
  messages = new Map([
    ["own-files", stored("own-files", "7", [photo, foreign, pdf])],
    ["own-text", stored("own-text", "7", [])],
    ["own-link", stored("own-link", "7", [linkPreview])],
    ["own-foreign", stored("own-foreign", "7", [foreign])],
    ["other-staff", stored("other-staff", "8", [photo])],
    ["student", stored("student", "10", [photo])],
    ["other-type", { ...stored("other-type", "7", [photo]), cid: "messaging:student-10" }],
    ["not-student", { ...stored("not-student", "7", [photo]), cid: "student_chat:team" }],
    ["other-deleted", { ...stored("other-deleted", "8", [photo]), deleted: true }],
  ]);
});

const gateway: AttachmentGateway = {
  async getMessage(id) {
    calls.push(`getMessage ${id}`);
    if (failOn === "getMessage") throw Object.assign(new Error("down"), { code: 99 });
    return messages.get(id) ?? null;
  },
  async deleteUpload(channelId, upload) {
    calls.push(`deleteUpload ${channelId} ${upload.kind} ${upload.url}`);
    if (failOn === "deleteUpload") throw Object.assign(new Error("down"), { code: 99 });
  },
  async softDeleteMessage(id) {
    calls.push(`softDeleteMessage ${id}`);
    if (failOn === "softDeleteMessage") throw Object.assign(new Error("down"), { code: 99 });
    const message = messages.get(id);
    // Stream keeps a soft-deleted message (type `deleted`) with its attachment list.
    if (message) messages.set(id, { ...message, deleted: true });
  },
};

const run = (messageId: unknown) =>
  mod.createDeleteStaffAttachmentMessage({ getStaff: async () => staff, gateway: () => gateway, log: (line) => logged.push(line) })(
    messageId,
  );

test("signed out or deactivated (no staff session): forbidden, Stream untouched", async () => {
  staff = null;
  assert.deepEqual(await run("own-files"), { ok: false, code: "forbidden" });
  assert.deepEqual(calls, []);
});

test("bad id: notFound without a Stream call", async () => {
  for (const id of ["", 42, null, "a b", "x".repeat(256), "../x"]) {
    assert.deepEqual(await run(id), { ok: false, code: "notFound" }, String(id));
  }
  assert.deepEqual(calls, []);
});

test("missing message, another staff member's, the student's, or outside student_chat: notFound, nothing deleted", async () => {
  for (const id of ["gone", "other-staff", "student", "other-type", "not-student", "other-deleted"]) {
    assert.deepEqual(await run(id), { ok: false, code: "notFound" }, id);
  }
  assert.ok(calls.every((c) => c.startsWith("getMessage")));
});

test("own text-only message (a link preview or a non-Stream link is not an upload): noAttachment, nothing deleted", async () => {
  assert.deepEqual(await run("own-text"), { ok: false, code: "noAttachment" });
  assert.deepEqual(await run("own-link"), { ok: false, code: "noAttachment" });
  assert.deepEqual(await run("own-foreign"), { ok: false, code: "noAttachment" });
  assert.ok(calls.every((c) => c.startsWith("getMessage")));
});

test("own attachment message: its Stream CDN files removed from the channel first, then the message soft-deleted", async () => {
  assert.deepEqual(await run("own-files"), { ok: true });
  assert.deepEqual(calls, [
    "getMessage own-files",
    `deleteUpload student-10 image ${photo.image_url}`,
    `deleteUpload student-10 file ${pdf.asset_url}`,
    "softDeleteMessage own-files",
  ]);
  assert.equal(messages.get("own-files")?.deleted, true, "\"Message deleted\" stays after a reload");
});

test("a repeat on the caller's own already-deleted message (lost response): ok, files removed again, no second delete", async () => {
  await run("own-files");
  calls = [];
  assert.deepEqual(await run("own-files"), { ok: true });
  assert.deepEqual(calls, [
    "getMessage own-files",
    `deleteUpload student-10 image ${photo.image_url}`,
    `deleteUpload student-10 file ${pdf.asset_url}`,
  ]);
});

test("a file removal fails: the message is not deleted, unavailable, logged with ids only; a retry finishes the job", async () => {
  failOn = "deleteUpload";
  assert.deepEqual(await run("own-files"), { ok: false, code: "unavailable" });
  assert.equal(logged.length, 1);
  assert.match(logged[0], /^chat\.delete_attachment_failed message=own-files by=7 error=Error code=99$/);
  assert.ok(!calls.some((c) => c.startsWith("softDeleteMessage")));
  assert.equal(messages.get("own-files")?.deleted, false);
  failOn = null;
  assert.deepEqual(await run("own-files"), { ok: true });
  assert.equal(messages.get("own-files")?.deleted, true);

  // The delete itself fails after the files are gone: unavailable; the retry (files already gone) finishes.
  messages.set("own-files", stored("own-files", "7", [photo]));
  failOn = "softDeleteMessage";
  assert.deepEqual(await run("own-files"), { ok: false, code: "unavailable" });
  failOn = null;
  assert.deepEqual(await run("own-files"), { ok: true });
  assert.equal(messages.get("own-files")?.deleted, true);

  failOn = "getMessage";
  assert.deepEqual(await run("own-text"), { ok: false, code: "unavailable" });
});

test("isNotFound: Stream's HTTP 404 or its code 16 (\"doesn't exist\"); anything else is a real failure", () => {
  assert.equal(mod.isNotFound(Object.assign(new Error("x"), { metadata: { responseCode: 404 } })), true);
  assert.equal(mod.isNotFound(Object.assign(new Error("x"), { code: 16, metadata: { responseCode: 400 } })), true);
  assert.equal(mod.isNotFound(Object.assign(new Error("x"), { code: 4, metadata: { responseCode: 400 } })), false);
  assert.equal(mod.isNotFound(Object.assign(new Error("x"), { metadata: { responseCode: 500 } })), false);
  assert.equal(mod.isNotFound(new Error("network")), false);
  assert.equal(mod.isNotFound(null), false);
});
