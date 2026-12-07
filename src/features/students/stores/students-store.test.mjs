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
const { createWorkspace } =
  await import("../mocks/students-data.ts");
hooks.deregister();
const id = "MM-2026-0150";

beforeEach(() => {
  storage.clear();
  store.setState({ ...createWorkspace(), hydrated: false });
});

test("Requesting an approved file resets review approval", () => {
  const key = id + ":passport";
  store.setState((state) => ({
    documents: { ...state.documents, [key]: "approved" },
    reviews: {
      ...state.reviews,
      [key]: [{ id: "passport", status: "approved", version: 1, checks: ["ok"], reasons: [], note: "" }],
    },
  }));
  store.getState().requestFile(id, "passport", "Resend certificate");
  const state = store.getState();
  assert.equal(state.documents[key], "toSend");
  assert.equal(state.reviews[key][0].status, "checking");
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
  store.getState().requestFile(id, "passport", "Resend certificate");
  const student = store
    .getState()
    .students.find((student) => student.id === id);
  assert.equal(student.now, "fixRequested");
  assert.equal(student.turn, "student");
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
});

