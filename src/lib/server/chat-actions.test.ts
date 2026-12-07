import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";

// chat-actions (13.4): the fixed message id and the card text. The node-sdk calls are checked live.
let mod: typeof import("./chat-actions");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./chat-actions");
});

const requestId = "0b7c2f2e-8d1a-4c3e-9f00-1234567890ab";
const title = { en: "Father's NRC", mm: "ဖခင် မှတ်ပုံတင်" };
// 23:59:59 Yangon on Thu 2026-12-10.
const dueAt = "2026-12-10T17:29:59.000Z";

test("the message id is action-file-<requestId> plus 32 hex of HMAC-SHA256 with the Stream secret", () => {
  assert.equal(
    mod.chatActionMessageId(requestId, "test-secret"),
    `action-file-${requestId}-1a56fd0a91f8e81607b6d87c7cc764e5`,
  );
  assert.notEqual(mod.chatActionMessageId(requestId, "other"), mod.chatActionMessageId(requestId, "test-secret"));
});

test("the text is the message as typed, then one line per check", () => {
  assert.equal(
    mod.fileRequestText({ title, dueAt, message: "Please add the back side too  ", checks: ["Names match the NRC", "Both sides on one page"] }),
    "Please add the back side too  \n• Names match the NRC\n• Both sides on one page",
  );
  assert.equal(mod.fileRequestText({ title, dueAt, message: "Hi", checks: [] }), "Hi");
});

test("an empty message gets the English default line with the Yangon due date", () => {
  assert.equal(mod.fileRequestText({ title, dueAt, message: "", checks: [] }), "Please add Father's NRC by Thu, Dec 10.");
  assert.equal(
    mod.fileRequestText({ title, dueAt, message: "   ", checks: ["Clear and not cut off"] }),
    "Please add Father's NRC by Thu, Dec 10.\n• Clear and not cut off",
  );
});
