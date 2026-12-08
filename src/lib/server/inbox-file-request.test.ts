import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ActionGateway, CardMessage, StoredCard } from "./chat-actions";
import type { FileRows, FileRequestStore } from "./inbox-file-request";

// Ask for a file (13.4): the requestable-files read, askForFile and undoFileRequest. The SQL store
// and Stream are fakes here; the SQL is checked against Neon in a rolled-back probe.
let mod: typeof import("./inbox-file-request");
let actions: typeof import("./chat-actions");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./inbox-file-request");
  actions = await import("./chat-actions");
});

const SECRET = "test-secret";
const NOW = Date.parse("2026-12-07T05:00:00.000Z"); // 11:30 Yangon, 2026-12-07
const t = (en: string) => ({ en, mm: `${en} mm` });
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const requestId = "0b7c2f2e-8d1a-4c3e-9f00-1234567890ab";

const T_PASS = id(1), T_LEG = id(2), T_PHOTO = id(3), T_VISA = id(4), T_FORM = id(5), T_TOPIK = id(6);
const S_PASS = id(11), S_ORIG = id(12), S_NOTARY = id(13), S_PHOTO = id(14), S_TB = id(15), S_VISA = id(16);
const S_FORM = id(17), S_TOPIK = id(18);
const P_YOUR = id(22), P_FATHER = id(23), P_HOUSE = id(24), P_NOTARY = id(25);
const P_TB = id(27), P_FORM = id(28), P_TOPIK = id(29);

const paper = (pid: string, stepId: string, taskId: string, code: string, requirement = "required") => ({
  id: pid,
  stepId,
  taskId,
  code,
  requirement,
  config: { title: t(code) },
});
const step = (sid: string, taskId: string, stepKey: string, status: string, extra: Partial<NonNullable<FileRows["checklist"]>["steps"][number]> = {}) => ({
  id: sid,
  taskId,
  stepKey,
  kind: "upload",
  status,
  dueAt: null,
  title: t(`step ${stepKey}`),
  opensAt: null,
  prerequisites: [],
  ...extra,
});

function fixture(): FileRows {
  return {
    today: "2026-12-07",
    studentActive: true,
    currentStage: "documents",
    plan: { school: null, course: null, level: null },
    checklist: {
      tasks: [
        { id: T_PASS, taskKey: "passport-copy", stage: "documents", status: "completed", title: t("Passport copy"), prerequisites: [] },
        { id: T_LEG, taskKey: "legalized-papers", stage: "documents", status: "current", title: t("Legalized papers"), prerequisites: [] },
        { id: T_PHOTO, taskKey: "photo-x2", stage: "documents", status: "current", title: t("Photos"), prerequisites: [] },
        { id: T_TOPIK, taskKey: "topik", stage: "documents", status: "current", title: t("TOPIK"), prerequisites: [] },
        { id: T_FORM, taskKey: "application-form", stage: "application", status: "current", title: t("Application form"), prerequisites: [] },
        { id: T_VISA, taskKey: "visa-application", stage: "visa", status: "locked", title: t("Visa"), prerequisites: [{ key: "acceptance-tuition", state: "completed" }] },
      ],
      steps: [
        step(S_PASS, T_PASS, "passport-copy:upload", "completed"),
        step(S_ORIG, T_LEG, "legalized-papers:stage-originals", "changes_requested", { dueAt: "2026-12-09T17:29:59.000Z" }),
        step(S_NOTARY, T_LEG, "legalized-papers:stage-notary", "locked", {
          prerequisites: [{ key: "legalized-papers:stage-originals", state: "completed" }],
        }),
        step(S_PHOTO, T_PHOTO, "photo-x2:upload", "current"),
        step(S_TOPIK, T_TOPIK, "topik:upload", "current", { opensAt: "scoreReleaseAt" }),
        step(S_FORM, T_FORM, "application-form:upload", "current"),
        step(S_TB, T_VISA, "tb-test", "locked", { kind: "task" }),
        step(S_VISA, T_VISA, "visa-papers", "locked", { prerequisites: [{ key: "tb-test", state: "completed" }] }),
      ],
      papers: [
        paper(P_YOUR, S_ORIG, T_LEG, "your-nrc"),
        paper(P_FATHER, S_ORIG, T_LEG, "fathers-nrc"),
        paper(P_HOUSE, S_ORIG, T_LEG, "household-list", "not_required"),
        paper(P_NOTARY, S_NOTARY, T_LEG, "your-nrc"),
        paper(P_TOPIK, S_TOPIK, T_TOPIK, "topik"),
        paper(P_FORM, S_FORM, T_FORM, "form"),
        paper(P_TB, S_VISA, T_VISA, "tb"),
      ],
      session: { testDate: "2026-11-15", scoreReleaseOn: "2026-12-20" },
      attempts: {
        // Attempt scope: the review carries no paper code.
        [S_PASS]: [{ attempt: 1, status: "approved", submittedAt: "2026-11-01T00:00:00.000Z", papers: [], reviews: [{ paperCode: null, status: "approved" }] }],
        [S_ORIG]: [
          {
            attempt: 1,
            status: "changes_requested",
            submittedAt: "2026-12-01T04:10:00.000Z",
            papers: ["your-nrc", "fathers-nrc"],
            reviews: [
              { paperCode: "your-nrc", status: "approved" },
              { paperCode: "fathers-nrc", status: "changes_requested" },
            ],
          },
        ],
        [S_FORM]: [{ attempt: 1, status: "submitted", submittedAt: "2026-12-06T00:00:00.000Z", papers: ["form"], reviews: [] }],
      },
      derived: {},
    },
  };
}

const byCode = <F extends { paperCode: string; taskStepId: string }>(files: F[], stepId: string, code: string) =>
  files.find((f) => f.taskStepId === stepId && f.paperCode === code);

test("states, reasons, current and order follow the checklist and review rules", () => {
  const page = mod.requestableFiles(fixture());
  assert.equal(page.noChecklist, false);
  assert.equal(page.today, "2026-12-07");
  const { files } = page;
  // Selectable needs_fix first, then selectable to_send, then the rest in checklist order.
  assert.deepEqual(
    files.map((f) => `${f.paperCode}@${f.taskStepId === S_NOTARY ? "notary" : f.stage}`),
    ["fathers-nrc@documents", "photo-x2:upload@documents", "passport-copy:upload@documents", "your-nrc@documents", "household-list@documents", "your-nrc@notary", "topik@documents", "form@application", "tb@visa"],
  );
  assert.deepEqual(byCode(files, S_ORIG, "fathers-nrc"), {
    taskId: T_LEG,
    taskStepId: S_ORIG,
    paperId: P_FATHER,
    paperCode: "fathers-nrc",
    title: t("fathers-nrc"),
    taskTitle: t("Legalized papers"),
    stepTitle: t("step legalized-papers:stage-originals"),
    stage: "documents",
    paperIndex: 2,
    paperCount: 2,
    state: "needs_fix",
    reason: null,
    current: true,
    stepDueAt: "2026-12-09T17:29:59.000Z",
    sentAt: "2026-12-01T04:10:00.000Z",
  });
  // An upload step without paper rows is one file: paperCode = step_key, paperId null, the step's title.
  assert.equal(byCode(files, S_PHOTO, "photo-x2:upload")?.state, "to_send");
  assert.equal(byCode(files, S_PHOTO, "photo-x2:upload")?.current, true);
  const passport = byCode(files, S_PASS, "passport-copy:upload");
  assert.deepEqual(
    passport && { paperId: passport.paperId, title: passport.title, n: `${passport.paperIndex}/${passport.paperCount}`, sentAt: passport.sentAt },
    { paperId: null, title: t("step passport-copy:upload"), n: "1/1", sentAt: "2026-11-01T00:00:00.000Z" },
  );
  assert.deepEqual(passport?.reason, { kind: "approved" });
  assert.equal(passport?.state, "approved");
  assert.deepEqual(byCode(files, S_ORIG, "your-nrc")?.reason, { kind: "approved" });
  assert.deepEqual(byCode(files, S_ORIG, "household-list")?.reason, { kind: "not_in_stage" });
  // Counts cover only the papers the student sees; a not-required paper has index 0.
  const house = byCode(files, S_ORIG, "household-list");
  assert.equal(`${house?.paperIndex}/${house?.paperCount}`, "0/2");
  assert.deepEqual(byCode(files, S_NOTARY, "your-nrc")?.reason, {
    kind: "locked",
    opensAfter: t("step legalized-papers:stage-originals"),
  });
  assert.equal(byCode(files, S_NOTARY, "your-nrc")?.state, "locked");
  assert.deepEqual(byCode(files, S_TOPIK, "topik")?.reason, { kind: "opens_on", date: "2026-12-20" });
  assert.deepEqual(byCode(files, S_FORM, "form")?.reason, { kind: "checking" });
  assert.equal(byCode(files, S_FORM, "form")?.current, false);
  assert.deepEqual(byCode(files, S_VISA, "tb")?.reason, { kind: "locked", opensAfter: t("step tb-test") });
});

test("a not-current stage paper that is sendable is selectable but not current", () => {
  const rows = fixture();
  rows.currentStage = "application";
  const files = mod.requestableFiles(rows).files;
  assert.equal(byCode(files, S_PHOTO, "photo-x2:upload")?.current, false);
  assert.equal(byCode(files, S_PHOTO, "photo-x2:upload")?.reason, null);
});

test("an unsent paper on a completed step is not in the stage (state stays to_send)", () => {
  const rows = fixture();
  const c = rows.checklist!;
  c.steps = c.steps.map((x) => (x.id === S_PHOTO ? { ...x, status: "completed" } : x));
  const photo = byCode(mod.requestableFiles(rows).files, S_PHOTO, "photo-x2:upload");
  assert.deepEqual(photo && { state: photo.state, reason: photo.reason, current: photo.current }, {
    state: "to_send",
    reason: { kind: "not_in_stage" },
    current: false,
  });
});

test("visa papers take the derived status", () => {
  const rows = fixture();
  const c = rows.checklist!;
  c.tasks = c.tasks.map((x) => (x.id === T_VISA ? { ...x, status: "current" } : x));
  c.steps = c.steps.map((x) => (x.id === S_VISA ? { ...x, status: "current" } : x));
  c.derived[S_VISA] = { tb: "approved" };
  assert.deepEqual(byCode(mod.requestableFiles(rows).files, S_VISA, "tb")?.reason, { kind: "approved" });
  c.derived[S_VISA] = { tb: "to_do" };
  assert.equal(byCode(mod.requestableFiles(rows).files, S_VISA, "tb")?.reason, null);
});

test("no active checklist: no files, noChecklist", () => {
  const rows = { ...fixture(), checklist: null };
  assert.deepEqual(mod.requestableFiles(rows), { files: [], noChecklist: true, studentDeactivated: false, today: "2026-12-07" });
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

test("16.1 sqlFileRequestStore.restoreDue with refuseDeactivated: journey lock, then the users row FOR SHARE, no UPDATE", async () => {
  const seen: string[] = [];
  const run = async (query: { sql: string }) => {
    seen.push(query.sql);
    if (/FROM users WHERE id/.test(query.sql)) return [{ deactivated: true }];
    return [];
  };
  const store = mod.sqlFileRequestStore(run, (fn) => fn(run));
  const { StudentDeactivatedError } = await import("./student-deactivated");
  await assert.rejects(store.restoreDue(7, "s", "2026-12-10T17:29:59.000Z", null, { refuseDeactivated: true }), StudentDeactivatedError);
  assert.match(seen[0], /FOR UPDATE OF j/);
  assert.match(seen[1], /FROM users WHERE id/);
  assert.ok(!seen.some((q) => /UPDATE task_steps/.test(q)));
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
