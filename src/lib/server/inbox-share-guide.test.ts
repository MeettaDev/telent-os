import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ActionGateway, CardMessage, StoredCard } from "./chat-actions";
import type { ShareGuideStore } from "./inbox-share-guide";

// Share a guide (13.5): shareGuide with a fake store and a fake Stream. The SQL store is checked on
// Neon in chat-content.db.test.ts (rolled back).
let mod: typeof import("./inbox-share-guide");
let actions: typeof import("./chat-actions");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./inbox-share-guide");
  actions = await import("./chat-actions");
});

const SECRET = "test-secret";
const requestId = "4f3e2d1c-0b9a-4876-9543-210fedcba987";
const guideId = "8a7b6c5d-4e3f-4a1b-9c8d-7e6f5a4b3c2d";
const guide = {
  title: { en: "How to legalize your papers", mm: "" },
  summary: { en: "Where to go, what to bring.", mm: "စာရွက်စာတမ်း" },
  archived: false,
};

let sent: { channelId: string; card: CardMessage }[];
let stored: Map<string, StoredCard>;
let failSend: unknown;
let missingChannel: boolean;
let ensured: number[];
let guides: Map<string, typeof guide>;
let students: Map<number, "active" | "deactivated">;

beforeEach(() => {
  sent = [];
  stored = new Map();
  failSend = null;
  missingChannel = false;
  ensured = [];
  guides = new Map([[guideId, guide]]);
  students = new Map([[7, "active"]]);
});

const store: ShareGuideStore = {
  student: async (id) => students.get(id) ?? null,
  guide: async (id) => guides.get(id) ?? null,
};
const gateway: ActionGateway = {
  async sendCard(channelId, card) {
    if (failSend) throw failSend;
    if (missingChannel) throw Object.assign(new Error("channel not found"), { code: 16 });
    if (stored.has(card.id)) return "duplicate";
    sent.push({ channelId, card });
    stored.set(card.id, { cid: `student_chat:${channelId}`, userId: card.userId, createdAt: 0, deleted: false, text: card.text, action: card.action });
    return "sent";
  },
  getCard: async (id) => stored.get(id) ?? null,
  softDelete: async () => {},
};
const deps = (staff: { userId: number } | null = { userId: 12 }) => ({
  getStaff: async () => staff,
  store,
  gateway: () => gateway,
  ensureChannel: async (studentId: number) => {
    ensured.push(studentId);
    missingChannel = false;
    return { channelId: `student-${studentId}` };
  },
  secret: () => SECRET,
  log: () => {},
});
const input = (over: object = {}) => ({ studentId: 7, guideId, note: "Have a look before Friday", requestId, ...over });

test("the message id is action-guide-<requestId> plus 32 hex of HMAC-SHA256", () => {
  const id = actions.chatActionMessageId(requestId, SECRET, "guide");
  assert.match(id, new RegExp(`^action-guide-${requestId}-[0-9a-f]{32}$`));
  assert.notEqual(id, actions.chatActionMessageId(requestId, "other", "guide"));
  // The 13.4 id is unchanged.
  assert.equal(
    actions.chatActionMessageId("0b7c2f2e-8d1a-4c3e-9f00-1234567890ab", SECRET),
    "action-file-0b7c2f2e-8d1a-4c3e-9f00-1234567890ab-1a56fd0a91f8e81607b6d87c7cc764e5",
  );
});

test("posts the guide card as the staff member: note as text, title and summary as shared", async () => {
  const result = await mod.createShareGuide(deps())(input());
  const messageId = actions.chatActionMessageId(requestId, SECRET, "guide");
  assert.deepEqual(result, { ok: true, messageId });
  assert.deepEqual(sent, [
    {
      channelId: "student-7",
      card: {
        id: messageId,
        text: "Have a look before Friday",
        userId: "12",
        action: {
          kind: "guide",
          requestId,
          guideId,
          title: { en: "How to legalize your papers" },
          summary: { en: "Where to go, what to bring.", mm: "စာရွက်စာတမ်း" },
        },
      },
    },
  ]);
});

test("a blank note sends the default 📘 <title> line", async () => {
  await mod.createShareGuide(deps())(input({ note: "  " }));
  assert.equal(sent[0].card.text, "📘 How to legalize your papers");
});

test("a retry with the same requestId posts nothing twice and answers ok", async () => {
  const share = mod.createShareGuide(deps());
  const first = await share(input());
  const again = await share(input());
  assert.deepEqual(again, first);
  assert.equal(sent.length, 1);
});

test("a requestId already used for another guide, student or author, or a deleted card, is INVALID", async () => {
  await mod.createShareGuide(deps())(input());
  const other = "11111111-2222-4333-8444-555555555555";
  guides.set(other, guide);
  students.set(8, "active");
  assert.deepEqual(await mod.createShareGuide(deps())(input({ guideId: other })), { ok: false, code: "INVALID" });
  assert.deepEqual(await mod.createShareGuide(deps())(input({ studentId: 8 })), { ok: false, code: "INVALID" });
  assert.deepEqual(await mod.createShareGuide(deps({ userId: 13 }))(input()), { ok: false, code: "INVALID" });
  const id = actions.chatActionMessageId(requestId, SECRET, "guide");
  const card = stored.get(id);
  assert.ok(card);
  stored.set(id, { ...card, deleted: true });
  assert.deepEqual(await mod.createShareGuide(deps())(input()), { ok: false, code: "INVALID" });
  assert.equal(sent.length, 1);
});

test("a missing channel is ensured and the send retried once", async () => {
  missingChannel = true;
  const result = await mod.createShareGuide(deps())(input());
  assert.equal(result.ok, true);
  assert.deepEqual(ensured, [7]);
  assert.equal(sent.length, 1);
});

test("Stream failing is CHAT_FAILED", async () => {
  failSend = new Error("boom");
  assert.deepEqual(await mod.createShareGuide(deps())(input()), { ok: false, code: "CHAT_FAILED" });
});

test("refusals: no staff, bad input, unknown student or guide, archived guide; nothing sent", async () => {
  assert.deepEqual(await mod.createShareGuide(deps(null))(input()), { ok: false, code: "FORBIDDEN" });
  for (const bad of [
    { studentId: 0 },
    { studentId: "7" },
    { studentId: 2 ** 31 },
    { guideId: "nope" },
    { requestId: "nope" },
    { note: "x".repeat(1001) },
    { note: undefined },
    { note: "a\u0000b" },
    { note: "half \uD800 pair" },
    { extra: 1 },
  ])
    assert.deepEqual(await mod.createShareGuide(deps())(input(bad)), { ok: false, code: "INVALID" }, JSON.stringify(bad));
  assert.deepEqual(await mod.createShareGuide(deps())(input({ studentId: 99 })), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(
    await mod.createShareGuide(deps())(input({ guideId: "11111111-2222-4333-8444-555555555555" })),
    { ok: false, code: "NOT_FOUND" },
  );
  guides.set(guideId, { ...guide, archived: true });
  assert.deepEqual(await mod.createShareGuide(deps())(input()), { ok: false, code: "ARCHIVED" });
  assert.equal(sent.length, 0);
});

test("a deactivated student is STUDENT_DEACTIVATED: no card, no channel created", async () => {
  students.set(7, "deactivated");
  missingChannel = true;
  assert.deepEqual(await mod.createShareGuide(deps())(input()), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.equal(sent.length, 0);
  assert.deepEqual(ensured, []);
});

test("a retry after the guide was archived still finds its live card: ok, nothing sent again", async () => {
  const first = await mod.createShareGuide(deps())(input());
  guides.set(guideId, { ...guide, archived: true });
  assert.deepEqual(await mod.createShareGuide(deps())(input()), first);
  guides.delete(guideId);
  assert.deepEqual(await mod.createShareGuide(deps())(input()), first);
  assert.equal(sent.length, 1);
});

test("a blank Myanmar title or summary is left out of the card (shows English)", async () => {
  guides.set(guideId, { ...guide, title: { en: "T", mm: "   " }, summary: { en: "S", mm: "\n " } });
  await mod.createShareGuide(deps())(input());
  const action = sent[0].card.action;
  assert.ok(action.kind === "guide");
  assert.deepEqual([action.title, action.summary], [{ en: "T" }, { en: "S" }]);
});
