import assert from "node:assert/strict";
import { test } from "node:test";
import { attachmentsOf, buildThreadItems, buildThreadMessages, lastSeenStaffId, isAlreadyExists, runPlace, sendVerdict, type StreamMessageLike } from "./messages";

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
  latest_reactions: [{ type: "love", user_id: "3" }, { type: "like", user_id: "9" }],
};

test("senders, edited, reactions and Seen", () => {
  const messages = buildThreadMessages([student, staff], [], "3", "9", Date.parse("2026-08-12T00:00:00Z"));
  assert.equal(messages[0].fromStudent, true);
  assert.equal(messages[1].mine, true);
  assert.equal(messages[1].edited, true);
  assert.deepEqual(messages[1].reactions, [{ emoji: "❤️", count: 1, mine: true, users: [] }]);
  const both = buildThreadMessages([{ ...staff, reaction_groups: { like: { count: 2 } } }], [], "3", "9", 0);
  assert.deepEqual(both[0].reactions, [{ emoji: "👍", count: 2, mine: false, users: ["9"] }]);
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
  assert.deepEqual(live.quote, { id: "s1", senderId: "9", text: "Hi", deleted: false, images: 0, files: 0 });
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

test("attachment-only messages show; images and files are read from Stream's attachments; deleted ones drop them", () => {
  const photo: StreamMessageLike = {
    id: "p1",
    text: "",
    type: "regular",
    created_at: "2026-08-10T09:00:00Z",
    user: { id: "9" },
    attachments: [
      { type: "image", image_url: "https://x.stream-io-cdn.com/a.jpg", fallback: "a.jpg" },
      { type: "file", asset_url: "https://x.stream-io-cdn.com/b.pdf", title: "b.pdf", custom: { file_size: 2048, mime_type: "application/pdf" } },
      { type: "image", og_scrape_url: "https://example.com" },
      { type: "file", asset_url: "javascript:alert(1)", title: "evil.pdf" },
      { type: "image", image_url: "https://evil.example/a.jpg" },
    ],
  };
  const [shown] = buildThreadMessages([photo], [], "3", "9", 0);
  assert.equal(shown.images.length, 1);
  assert.deepEqual([shown.files[0].name, shown.files[0].size, shown.files[0].index], ["b.pdf", 2048, 1]);
  const [gone] = buildThreadMessages([{ ...photo, type: "deleted" }], [], "3", "9", 0);
  assert.equal(gone.images.length + gone.files.length, 0);
  assert.equal(buildThreadMessages([{ ...photo, attachments: [] }], [], "3", "9", 0).length, 0);
});

test("attachmentsOf: hostile or foreign links never become images or files", () => {
  const hostile = [
    "javascript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "http://x.stream-io-cdn.com/a.pdf",
    "https://evil.test/a.pdf",
    "https://stream-io-cdn.com.evil.com/a.pdf",
    "https://user@evil.com/a.pdf",
  ];
  const message: StreamMessageLike = {
    id: "h1",
    text: "",
    type: "regular",
    created_at: "2026-08-10T09:00:00Z",
    user: { id: "9" },
    attachments: hostile.flatMap((url) => [
      { type: "image", image_url: url },
      { type: "image", asset_url: url },
      { type: "file", asset_url: url, title: "x.pdf" },
    ]),
  };
  assert.deepEqual(attachmentsOf(message), { images: [], files: [] });
});

test("an unsent message with files shows its uploads and state", () => {
  const file = { id: "f1", name: "a.pdf", size: 5, kind: "file" as const, file: new File(["x"], "a.pdf"), progress: 0.4 };
  const entry = { id: "e1", text: "", at: new Date(0), failed: true, files: [file] };
  const [m] = buildThreadMessages([], [entry], "3", "9", 0);
  assert.deepEqual(m.uploads.map((u) => [u.name, u.status, u.progress]), [["a.pdf", "failed", 0.4]]);
});

test("bubbles from one sender within 2 minutes stack as a run; another sender or a gap breaks it", () => {
  const at = (minute: number) => `2026-08-10T09:${String(minute).padStart(2, "0")}:00Z`;
  const msg = (id: string, user: string, minute: number, extra: Partial<StreamMessageLike> = {}): StreamMessageLike => ({
    id, text: id, type: "regular", created_at: at(minute), user: { id: user }, ...extra,
  });
  const messages = buildThreadMessages(
    [msg("a", "9", 0), msg("b", "9", 1), msg("c", "9", 2), msg("d", "3", 2), msg("e", "4", 3), msg("f", "4", 9)],
    [], "3", "9", 0,
  );
  const places = messages.map((m) => runPlace(messages, m.id));
  assert.deepEqual(places, [
    { joinAbove: false, joinBelow: true },
    { joinAbove: true, joinBelow: true },
    { joinAbove: true, joinBelow: false },
    { joinAbove: false, joinBelow: false },
    { joinAbove: false, joinBelow: false },
    { joinAbove: false, joinBelow: false },
  ]);
});
