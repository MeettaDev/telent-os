import assert from "node:assert/strict";
import { test } from "node:test";
import { buildThreadItems, buildThreadMessages, lastSeenStaffId, isAlreadyExists, sendVerdict, type StreamMessageLike } from "./messages";

const student: StreamMessageLike = { id: "s1", text: "Hi", type: "regular", created_at: "2026-08-10T09:00:00Z", user: { id: "9" } };
const staff: StreamMessageLike = {
  id: "m1",
  text: "Hello",
  type: "regular",
  created_at: "2026-08-11T02:00:00Z",
  user: { id: "3" },
  message_text_updated_at: "2026-08-11T02:05:00Z",
  reaction_groups: { love: { count: 1 }, other: { count: 4 } },
  own_reactions: [{ type: "love" }],
};

test("senders, edited, reactions and Seen", () => {
  const messages = buildThreadMessages([student, staff], [], "3", "9", Date.parse("2026-08-12T00:00:00Z"));
  assert.equal(messages[0].fromStudent, true);
  assert.equal(messages[1].mine, true);
  assert.equal(messages[1].edited, true);
  assert.deepEqual(messages[1].reactions, [{ emoji: "❤️", count: 1, mine: true }]);
  assert.equal(lastSeenStaffId(messages), "m1");
});

test("system messages never show Seen; deleted and blank are handled", () => {
  const system = { ...staff, id: "w", user: { id: "meetta" } };
  const gone = { ...student, id: "d", type: "deleted", text: "" };
  const blank = { ...student, id: "b", text: " " };
  const messages = buildThreadMessages([system, gone, blank], [], "3", "9", Date.now());
  assert.equal(messages.length, 2);
  assert.equal(lastSeenStaffId(messages), undefined);
  assert.equal(messages[1].deleted, true);
});

test("unsent entries follow and vanish once Stream has them", () => {
  const entry = { id: "u1", text: "Yo", at: new Date("2026-08-12T10:00:00Z"), failed: false };
  assert.equal(buildThreadMessages([student], [entry], "3", "9", 0)[1].state, "sending");
  assert.equal(buildThreadMessages([student, { ...staff, id: "u1" }], [entry], "3", "9", 0).length, 2);
});

test("quotes follow live text and deletion", () => {
  const reply = { ...staff, id: "r", quoted_message_id: "s1", quoted_message: student };
  const live = buildThreadMessages([student, reply], [], "3", "9", 0)[1];
  assert.deepEqual(live.quote, { id: "s1", senderId: "9", text: "Hi", deleted: false });
  const gone = buildThreadMessages([{ ...student, type: "deleted", text: "" }, reply], [], "3", "9", 0)[1];
  assert.equal(gone.quote?.deleted, true);
});

test("date items start each day", () => {
  const items = buildThreadItems(buildThreadMessages([student, staff], [], "3", "9", 0));
  assert.deepEqual(items.map((i) => i.kind), ["date", "message", "date", "message"]);
});

test('only a Stream "already exists" code 4 counts as Sent', () => {
  assert.equal(isAlreadyExists({ code: 4, message: 'a message with this ID already exists' }), true);
  assert.equal(isAlreadyExists({ code: 4, message: 'text is too long' }), false);
  assert.equal(isAlreadyExists({ code: 17, message: 'already exists' }), false);
  assert.equal(isAlreadyExists(null), false);
});

test('a failed send is Sent, waits for the network, or is Not sent', () => {
  assert.equal(sendVerdict({ code: 4, message: 'already exists' }, false), "sent");
  assert.equal(sendVerdict({ code: 4, message: 'invalid input' }, false), "failed");
  assert.equal(sendVerdict(new Error('network'), true), "wait");
  assert.equal(sendVerdict(new Error('network'), false), "failed");
  assert.equal(sendVerdict({ status: 500 }, true), "failed");
});
