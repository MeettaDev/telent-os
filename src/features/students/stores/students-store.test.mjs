import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: (key) => storage.delete(key),
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(
      specifier.startsWith("@/")
        ? new URL("../../../" + specifier.slice(2) + ".ts", import.meta.url)
            .href
        : specifier,
      context,
    );
  },
});
const { useStudentsStore: store } = await import("./students-store.ts");
const { createWorkspace, documentRows } =
  await import("../mocks/students-data.ts");
const { waitingCount } = await import("../../inbox/mocks/inbox-data.ts");
hooks.deregister();
const id = "MM-2026-0150";

beforeEach(() => {
  storage.clear();
  store.setState({ ...createWorkspace(), hydrated: false });
});

test("Sending back one paper saves the correction and preserves other approvals", async () => {
  const group = "legalized";
  const key = id + ":" + group;
  const { decidePaper, reviews } = store.getState();
  const [paper, ...otherPapers] = reviews[key];
  const fix = {
    version: paper.version,
    reason: "other",
    message: "  Please resend both sides.  ",
    author: "Hsu Wai",
    nextCheck: "2026-11-11",
  };
  const sendBack = (request) =>
    decidePaper(id, group, paper.id, "fix", "Father’s NRC", request);

  assert.equal(sendBack({ ...fix, version: paper.version - 1 }), false);
  assert.equal(sendBack({ ...fix, message: "   " }), false);
  assert.equal(sendBack({ ...fix, reason: ["missingBack", "blurry"] }), false);
  assert.equal(store.getState().messages[id], undefined);
  assert.equal(sendBack(fix), true);
  assert.equal(sendBack(fix), false);
  await store.persist.rehydrate();

  const state = store.getState();
  const [saved, ...unchanged] = state.reviews[key];
  assert.equal(saved.status, "fix");
  assert.equal(saved.fixMessage, "Please resend both sides.");
  assert.deepEqual(saved.reasons, ["other"]);
  assert.deepEqual(unchanged, otherPapers);
  assert.equal(state.documents[key], "fix");
  const student = state.students.find((item) => item.id === id);
  assert.equal(student.turn, "student");
  assert.equal(student.nextCheck, fix.nextCheck);
  assert.equal(state.messages[id].length, 1);
  assert.deepEqual(state.messages[id][0].action, {
    kind: "file",
    document: group,
    paper: paper.id,
    date: fix.nextCheck,
  });
  assert.equal(state.messages[id][0].text, saved.fixMessage);
  assert.match(state.history[id][0].detail, /Hsu Wai · v2/);
});

test("Inbox replies and action cards persist and clear waiting threads", async () => {
  assert.equal(waitingCount(store.getState().messages), 4);
  store.getState().sendMessage(id, "  Thanks for the update.  ", "Hsu Wai");
  assert.equal(waitingCount(store.getState().messages), 3);
  assert.equal(store.getState().messages[id][0].text, "Thanks for the update.");
  const file = { kind: "file", document: "application", date: "2026-11-09" };
  const call = { kind: "call", date: "2026-11-10", time: "10:30" };
  const guide = { kind: "guide", guide: "topik" };
  store.getState().sendMessage(id, "Application form", "Hsu Wai", file);
  store.getState().sendMessage(id, "Consultation", "Hsu Wai", call);
  store.getState().sendMessage(id, "TOPIK guide", "Hsu Wai", guide);
  await store.persist.rehydrate();
  assert.deepEqual(
    store
      .getState()
      .messages[id].slice(1)
      .map((message) => message.action),
    [file, call, guide],
  );
  assert.equal(store.getState().documents[id + ":application"], "toSend");
  assert.equal(
    store.getState().reviews[id + ":application"][0].status,
    "checking",
  );
  assert.equal(waitingCount(store.getState().messages), 3);
});

test("Existing workspace picks up Thiri's fixture and keeps saved messages", async () => {
  const workspace = createWorkspace();
  const thiri = "MM-2026-0155";
  workspace.students = workspace.students.filter(
    (student) => student.id !== thiri,
  );
  delete workspace.plans[thiri];
  workspace.messages[id] = [
    {
      id: "saved",
      at: "2026-11-06T10:00:00.000Z",
      text: "Saved reply",
      author: "Hsu Wai",
    },
  ];
  storage.set(
    "meetta-student-workspace-v1",
    JSON.stringify({ state: workspace, version: 1 }),
  );
  await store.persist.rehydrate();
  assert.equal(
    store.getState().students.find((student) => student.id === thiri)?.name,
    "Thiri Win",
  );
  assert.ok(store.getState().plans[thiri]);
  assert.equal(store.getState().messages[id][0].text, "Saved reply");
});

test("Approving one group preserves pending work and its next-check date", () => {
  const before = store.getState().students.find((student) => student.id === id);
  assert.equal(
    store.getState().decidePaper(id, "photo", "photo", "approved", "Photo"),
    true,
  );
  const state = store.getState();
  assert.equal(state.documents[id + ":photo"], "approved");
  assert.equal(state.documents[id + ":legalized"], "checking");
  assert.deepEqual(
    state.students.find((student) => student.id === id),
    before,
  );
});

test("Only all required approvals complete document work; unrelated actions survive", () => {
  const documents = Object.fromEntries(
    documentRows.map(({ id: group }) => [id + ":" + group, "approved"]),
  );
  store.setState({
    documents: { ...store.getState().documents, ...documents },
  });
  store.getState().decidePaper(id, "photo", "photo", "approved", "Photo");
  assert.equal(
    store.getState().students.find((student) => student.id === id).now,
    "documentsApproved",
  );
  store.getState().setNextAction(id, {
    customAction: "Call family",
    turn: "meetta",
    nextCheck: "2026-10-08",
    owner: "H",
  });
  const before = store.getState().students.find((student) => student.id === id);
  store.getState().decidePaper(id, "photo", "photo", "approved", "Photo");
  assert.deepEqual(
    store.getState().students.find((student) => student.id === id),
    before,
  );
});

test("Requesting an approved file resets review approval and blocks decisions until upload", () => {
  store.getState().requestFile(id, "application", "Resend application");
  const state = store.getState();
  assert.equal(state.documents[id + ":application"], "toSend");
  assert.equal(state.reviews[id + ":application"][0].status, "checking");
  assert.equal(
    state.decidePaper(
      id,
      "application",
      "application",
      "approved",
      "Application",
    ),
    false,
  );
  assert.equal(
    state.decidePaper(id, "application", "application", "fix", "Fix"),
    false,
  );
});

test("A new file request reopens completed document work", () => {
  store.setState({
    students: store.getState().students.map((student) =>
      student.id === id
        ? {
            ...student,
            now: "documentsApproved",
            turn: "noOne",
            nextCheck: null,
          }
        : student,
    ),
  });
  store.getState().requestFile(id, "application", "Resend application");
  const student = store
    .getState()
    .students.find((student) => student.id === id);
  assert.equal(student.now, "fixRequested");
  assert.equal(student.turn, "student");
});

test("Invalid action dates cannot enter state", () => {
  const before = store.getState().students.find((student) => student.id === id);
  store.getState().setNextAction(id, {
    customAction: "Call",
    turn: "meetta",
    nextCheck: "2026-02-30",
    owner: "H",
  });
  assert.deepEqual(
    store.getState().students.find((student) => student.id === id),
    before,
  );
});

test("Hydration repairs invalid dates without losing valid workspace edits", async () => {
  const saved = structuredClone(createWorkspace());
  saved.students[0].name = "Saved name";
  saved.students[0].nextCheck = "bad-date";
  saved.students[1].start = "2027-02-30";
  storage.set(
    "meetta-student-workspace-v1",
    JSON.stringify({ state: saved, version: 1 }),
  );
  await store.persist.rehydrate();
  assert.equal(store.getState().hydrated, true);
  assert.equal(store.getState().students[0].name, "Saved name");
  assert.equal(store.getState().students[0].nextCheck, null);
  assert.equal(store.getState().students[1].start, "");
  assert.deepEqual(store.getState().plans, saved.plans);
});

test("Inbox updates an open paper request and Undo preserves later replies", () => {
  const { requestInboxFile, sendMessage, reviews } = store.getState();
  const key = id + ":legalized";
  const file = {
    kind: "file",
    document: "legalized",
    paper: "fatherNrc",
    date: "2026-11-13",
  };
  requestInboxFile(id, file, "Both sides, please.", "Hsu Wai", true);
  const original = store.getState().messages[id][0];
  const undo = requestInboxFile(
    id,
    { ...file, date: "2026-11-16" },
    "On one page, please.",
    "Hsu Wai",
    false,
  );
  const state = store.getState();
  assert.equal(state.messages[id].length, 1);
  assert.equal(state.messages[id][0].id, original.id);
  assert.equal(state.messages[id][0].action.date, "2026-11-16");
  assert.equal(state.messages[id][0].action.request.updated, true);
  assert.equal(state.documents[key], "fix");
  assert.deepEqual(state.reviews[key].slice(1), reviews[key].slice(1));

  sendMessage(id, "Thanks!", "Hsu Wai");
  undo();
  assert.deepEqual(store.getState().messages[id][0], original);
  assert.equal(store.getState().messages[id][1].text, "Thanks!");
});

test("Custom requests accept blank notes, deduplicate by name, and persist", async () => {
  const { requestInboxFile } = store.getState();
  const file = {
    kind: "file",
    document: null,
    fileName: "  University certificate  ",
    date: "2026-11-13",
  };
  const undo = requestInboxFile(id, file, "", "Hsu Wai", false);
  undo();
  assert.deepEqual(store.getState().messages[id], []);
  requestInboxFile(id, file, "", "Hsu Wai", false);
  requestInboxFile(
    id,
    { ...file, fileName: "university certificate" },
    "",
    "Hsu Wai",
    false,
  );
  await store.persist.rehydrate();
  const { messages } = store.getState();
  assert.equal(messages[id].length, 1);
  assert.equal(messages[id][0].action.fileName, "university certificate");
  assert.equal(messages[id][0].text, "");
});
