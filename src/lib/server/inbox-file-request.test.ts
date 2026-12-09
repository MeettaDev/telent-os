import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ActionGateway, CardMessage, StoredCard } from "./chat-actions";
import type { FileRows, FileRequestStore } from "./inbox-file-request";
import { fixture, id, NOW, P_FATHER, P_YOUR, requestId, S_FORM, S_NOTARY, S_ORIG, S_PHOTO, SECRET, t, T_LEG } from "./inbox-file-request.fixtures";

// Ask for a file (13.4): the requestable-files read, askForFile and undoFileRequest. The SQL store
// and Stream are fakes here; the SQL is checked against Neon in a rolled-back probe.
let mod: typeof import("./inbox-file-request");
let actions: typeof import("./chat-actions");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./inbox-file-request");
  actions = await import("./chat-actions");
});

// --- the route ---

let staff: { userId: number } | null;
let rowsFor: Map<number, FileRows>;
let dueWrites: { studentId: number; stepId: string; dueAt: string }[];
let restores: { studentId: number; stepId: string; expected: string; previous: string | null }[];
let cards: Map<string, StoredCard>;
let sent: { channelId: string; card: CardMessage }[];
let deleted: string[];
let channels: Set<string>;
let ensured: number[];
let streamDown: boolean;
let sendDown: boolean;
let lookupMisses: number;
let restoreFails: number;
/** 16.1: the student is deactivated by the time restoreDue holds the journey lock (a racing delete). */
let closedUnderLock: boolean;
let now: number;

beforeEach(() => {
  staff = { userId: 12 };
  rowsFor = new Map([[7, fixture()]]);
  dueWrites = [];
  restores = [];
  cards = new Map();
  sent = [];
  deleted = [];
  channels = new Set(["student-7"]);
  ensured = [];
  streamDown = false;
  sendDown = false;
  lookupMisses = 0;
  restoreFails = 0;
  closedUnderLock = false;
  now = NOW;
});

const store: FileRequestStore = {
  read: async (studentId) => rowsFor.get(studentId) ?? null,
  locked: async (studentId, fn) =>
    fn(rowsFor.get(studentId) ?? null, async (stepId, dueAt) => {
      dueWrites.push({ studentId, stepId, dueAt });
      const c = rowsFor.get(studentId)?.checklist;
      if (c) c.steps = c.steps.map((s) => (s.id === stepId ? { ...s, dueAt } : s));
    }),
  restoreDue: async (studentId, stepId, expected, previous, options) => {
    if (options?.refuseDeactivated && (closedUnderLock || rowsFor.get(studentId)?.studentActive === false)) {
      const { StudentDeactivatedError } = await import("./student-deactivated");
      throw new StudentDeactivatedError();
    }
    if (restoreFails > 0) {
      restoreFails -= 1;
      throw new Error("connection lost");
    }
    restores.push({ studentId, stepId, expected, previous });
    return true;
  },
};

const gateway: ActionGateway = {
  async sendCard(channelId, card) {
    if (streamDown || sendDown) throw Object.assign(new Error("down"), { name: "StreamError", code: -1 });
    if (!channels.has(channelId)) throw Object.assign(new Error("missing"), { name: "StreamError", code: 16 });
    sent.push({ channelId, card });
    if (cards.has(card.id)) return "duplicate";
    cards.set(card.id, { cid: `student_chat:${channelId}`, userId: card.userId, createdAt: now, deleted: false, text: card.text, action: card.action });
    return "sent";
  },
  async getCard(cardId) {
    if (streamDown) throw Object.assign(new Error("down"), { name: "StreamError", code: -1 });
    if (lookupMisses > 0) {
      lookupMisses -= 1;
      return null;
    }
    return cards.get(cardId) ?? null;
  },
  async softDelete(cardId) {
    if (streamDown) throw Object.assign(new Error("down"), { name: "StreamError", code: -1 });
    const card = cards.get(cardId);
    if (card) card.deleted = true;
    deleted.push(cardId);
  },
};

const deps = () => ({
  getStaff: async () => staff,
  store,
  gateway: () => gateway,
  ensureChannel: async (studentId: number) => {
    ensured.push(studentId);
    channels.add(`student-${studentId}`);
    return { channelId: `student-${studentId}` };
  },
  secret: () => SECRET,
  now: () => now,
  log: () => {},
});

test("GET requestable-files: 401 without staff, 404 bad id or non-student, else the page with no-store", async () => {
  staff = null;
  assert.equal((await mod.requestableFilesResponse("7", deps())).status, 401);
  staff = { userId: 12 };
  assert.equal((await mod.requestableFilesResponse("x7", deps())).status, 404);
  assert.equal((await mod.requestableFilesResponse("8", deps())).status, 404);
  const ok = await mod.requestableFilesResponse("7", deps());
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  const body = (await ok.json()) as { files: { paperCode: string }[] };
  assert.equal(body.files[0].paperCode, "fathers-nrc");
});

// --- askForFile ---

const ask = (over: Record<string, unknown> = {}) => ({
  studentId: 7,
  taskStepId: S_ORIG,
  paperCode: "fathers-nrc",
  dueDate: "2026-12-10",
  message: "Please add the back side too",
  checks: ["Both sides on one page"],
  requestId,
  ...over,
});
const messageId = () => actions.chatActionMessageId(requestId, SECRET);

test("askForFile sets the step due date to 23:59:59 Yangon, then posts the staff card", async () => {
  const askForFile = mod.createAskForFile(deps());
  const result = await askForFile(ask());
  assert.deepEqual(result, { ok: true, requestId, messageId: messageId(), dueAt: "2026-12-10T17:29:59.000Z" });
  assert.deepEqual(dueWrites, [{ studentId: 7, stepId: S_ORIG, dueAt: "2026-12-10T17:29:59.000Z" }]);
  assert.deepEqual(sent, [
    {
      channelId: "student-7",
      card: {
        id: messageId(),
        userId: "12",
        text: "Please add the back side too\n• Both sides on one page",
        action: {
          kind: "file_request",
          requestId,
          taskId: T_LEG,
          taskStepId: S_ORIG,
          paperId: P_FATHER,
          paperCode: "fathers-nrc",
          title: t("fathers-nrc"),
          dueAt: "2026-12-10T17:29:59.000Z",
          previousDueAt: "2026-12-09T17:29:59.000Z",
        },
      },
    },
  ]);
});

test("askForFile on an upload step without paper rows posts paperId null", async () => {
  const result = await mod.createAskForFile(deps())(ask({ taskStepId: S_PHOTO, paperCode: "photo-x2:upload", paperId: null, message: "", checks: [] }));
  assert.equal(result.ok, true);
  const action = sent[0].card.action;
  assert.ok(action.kind === "file_request");
  assert.equal(action.paperId, null);
  assert.equal(action.paperCode, "photo-x2:upload");
  assert.equal(sent[0].card.text, "Please add step photo-x2:upload by Thu, Dec 10.");
  assert.deepEqual(dueWrites, [{ studentId: 7, stepId: S_PHOTO, dueAt: "2026-12-10T17:29:59.000Z" }]);
});

test("askForFile refuses without staff and on invalid input", async () => {
  staff = null;
  assert.deepEqual(await mod.createAskForFile(deps())(ask()), { ok: false, code: "FORBIDDEN" });
  staff = { userId: 12 };
  const askForFile = mod.createAskForFile(deps());
  for (const bad of [
    { dueDate: "2026-12-07" }, // today
    { dueDate: "2027-02-06" }, // 61 days
    { dueDate: "2026-02-30" },
    { message: "x".repeat(501) },
    { checks: ["a", "b", "c", "d"] },
    { checks: ["x".repeat(121)] },
    { requestId: "nope" },
    { taskStepId: "nope" },
    { studentId: 0 },
  ]) {
    assert.deepEqual(await askForFile(ask(bad)), { ok: false, code: "INVALID" }, JSON.stringify(bad));
  }
  assert.equal((await askForFile(ask({ dueDate: "2026-12-08", paperId: P_FATHER }))).ok, true);
  assert.equal(dueWrites.length, 1);
});

test("askForFile: a step of another student or an unknown paper is NOT_FOUND; a stale paper is NOT_REQUESTABLE", async () => {
  rowsFor.set(9, { ...fixture(), checklist: { ...fixture().checklist!, steps: [], papers: [] } });
  const askForFile = mod.createAskForFile(deps());
  assert.deepEqual(await askForFile(ask({ studentId: 9 })), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await askForFile(ask({ studentId: 8 })), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await askForFile(ask({ paperCode: "nope" })), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await askForFile(ask({ paperId: P_YOUR })), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await askForFile(ask({ paperCode: "your-nrc" })), { ok: false, code: "NOT_REQUESTABLE" });
  assert.deepEqual(await askForFile(ask({ taskStepId: S_NOTARY, paperCode: "your-nrc", requestId: id(90) })), {
    ok: false,
    code: "NOT_REQUESTABLE",
  });
  assert.deepEqual(await askForFile(ask({ taskStepId: S_FORM, paperCode: "form", requestId: id(91) })), {
    ok: false,
    code: "NOT_REQUESTABLE",
  });
  assert.deepEqual(dueWrites, []);
  assert.deepEqual(sent, []);
});

test("askForFile: the same requestId again returns the same result and writes nothing; another payload is REQUEST_REUSED", async () => {
  const askForFile = mod.createAskForFile(deps());
  const first = await askForFile(ask());
  assert.deepEqual(await askForFile(ask()), first);
  assert.equal(dueWrites.length, 1);
  assert.equal(sent.length, 1);
  assert.deepEqual(await askForFile(ask({ dueDate: "2026-12-11" })), { ok: false, code: "REQUEST_REUSED" });
  assert.deepEqual(await askForFile(ask({ message: "other" })), { ok: false, code: "REQUEST_REUSED" });
  staff = { userId: 13 };
  assert.deepEqual(await mod.createAskForFile(deps())(ask()), { ok: false, code: "REQUEST_REUSED" });
  assert.equal(dueWrites.length, 1);
});

test("askForFile: Stream unreachable before the write → CHAT_FAILED with dueAt null, nothing written", async () => {
  streamDown = true;
  assert.deepEqual(await mod.createAskForFile(deps())(ask()), { ok: false, code: "CHAT_FAILED", dueAt: null });
  assert.deepEqual(dueWrites, []);
  assert.deepEqual(sent, []);
});

test("askForFile: a duplicate id on send is judged again: a deleted card is UNDONE, another payload REQUEST_REUSED; the date goes back", async () => {
  const d = deps();
  await mod.createAskForFile(d)(ask());
  await mod.createUndoFileRequest(d)({ requestId });
  // The lookup misses (a race), the send finds the id taken by the undone card.
  lookupMisses = 1;
  assert.deepEqual(await mod.createAskForFile(d)(ask()), { ok: false, code: "UNDONE" });
  assert.equal(dueWrites.length, 2);
  assert.deepEqual(restores.at(-1), { studentId: 7, stepId: S_ORIG, expected: "2026-12-10T17:29:59.000Z", previous: "2026-12-10T17:29:59.000Z" });

  cards.clear();
  restores = [];
  await mod.createAskForFile(d)(ask({ requestId: id(95) }));
  lookupMisses = 1;
  assert.deepEqual(await mod.createAskForFile(d)(ask({ requestId: id(95), message: "other" })), { ok: false, code: "REQUEST_REUSED" });
  assert.equal(restores.length, 1);
});

test("askForFile: a deactivated student is STUDENT_DEACTIVATED, nothing written; the read says so", async () => {
  rowsFor.get(7)!.studentActive = false;
  assert.deepEqual(await mod.createAskForFile(deps())(ask()), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.deepEqual(dueWrites, []);
  assert.equal(mod.requestableFiles(rowsFor.get(7)!).studentDeactivated, true);
});

test("askForFile: send fails after the write → CHAT_FAILED with the date set; the retry posts the card", async () => {
  const askForFile = mod.createAskForFile(deps());
  sendDown = true;
  assert.deepEqual(await askForFile(ask()), { ok: false, code: "CHAT_FAILED", dueAt: "2026-12-10T17:29:59.000Z" });
  assert.equal(dueWrites.length, 1);
  sendDown = false;
  assert.equal((await askForFile(ask())).ok, true);
  assert.equal(sent.length, 1);
});

test("askForFile: a missing channel is ensured and the card sent once more", async () => {
  channels.clear();
  assert.equal((await mod.createAskForFile(deps())(ask())).ok, true);
  assert.deepEqual(ensured, [7]);
  assert.equal(sent.length, 1);
});

test("askForFile after Undo is UNDONE and writes nothing", async () => {
  const d = deps();
  await mod.createAskForFile(d)(ask());
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: true });
  assert.deepEqual(await mod.createAskForFile(d)(ask()), { ok: false, code: "UNDONE" });
  assert.equal(dueWrites.length, 1);
});

// --- undoFileRequest ---

test("undo within 15 s soft-deletes the card and restores the previous due date if unchanged", async () => {
  const d = deps();
  await mod.createAskForFile(d)(ask());
  now += 14_000;
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: true });
  assert.deepEqual(deleted, [messageId()]);
  assert.deepEqual(restores, [
    { studentId: 7, stepId: S_ORIG, expected: "2026-12-10T17:29:59.000Z", previous: "2026-12-09T17:29:59.000Z" },
  ]);
  // A repeat after a lost response: ok, nothing deleted twice; the restore is compare-and-set, so it runs again.
  now += 10_000;
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: true });
  assert.deepEqual(deleted, [messageId()]);
  assert.equal(restores.length, 2);
});

test("16.1 undo on a deactivated student: STUDENT_DEACTIVATED before the card is deleted; nothing restored", async () => {
  const d = deps();
  await mod.createAskForFile(d)(ask());
  rowsFor.get(7)!.studentActive = false;
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.deepEqual(deleted, []);
  assert.deepEqual(restores, []);
});

test("16.1 undo racing a delete: the restore refuses under the journey lock; the date stays", async () => {
  const d = deps();
  await mod.createAskForFile(d)(ask());
  closedUnderLock = true;
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.deepEqual(restores, []);
});

test("undo: the restore failing once answers CHAT_FAILED; the retry restores the previous date", async () => {
  const d = deps();
  await mod.createAskForFile(d)(ask());
  restoreFails = 1;
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: false, code: "CHAT_FAILED" });
  assert.deepEqual(restores, []);
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: true });
  assert.deepEqual(restores, [
    { studentId: 7, stepId: S_ORIG, expected: "2026-12-10T17:29:59.000Z", previous: "2026-12-09T17:29:59.000Z" },
  ]);
});

test("undo: another staff member or an unknown request is NOT_FOUND; after 15 s TOO_LATE; Stream down CHAT_FAILED", async () => {
  const d = deps();
  await mod.createAskForFile(d)(ask());
  staff = { userId: 13 };
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: false, code: "NOT_FOUND" });
  staff = null;
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: false, code: "FORBIDDEN" });
  staff = { userId: 12 };
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId: id(99) }), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId: "x" }), { ok: false, code: "NOT_FOUND" });
  streamDown = true;
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: false, code: "CHAT_FAILED" });
  streamDown = false;
  now += 15_001;
  assert.deepEqual(await mod.createUndoFileRequest(d)({ requestId }), { ok: false, code: "TOO_LATE" });
  assert.deepEqual(deleted, []);
  assert.deepEqual(restores, []);
});
