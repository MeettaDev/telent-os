import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import { byCode, fixture, P_FATHER, S_FORM, S_NOTARY, S_ORIG, S_PASS, S_PHOTO, S_TOPIK, S_VISA, t, T_LEG, T_VISA } from "./inbox-file-request.fixtures";

// Ask for a file (13.4): the one rule deciding what staff can ask for.
let mod: typeof import("./inbox-file-request-rules");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./inbox-file-request-rules");
});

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
