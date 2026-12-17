import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ObjectHead, R2Writer, StaffFile, StaffStep, StaffUploadStore } from "./staff-uploads";

let mod: typeof import("./staff-uploads");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./staff-uploads");
});

// 09.0 staff file upload: a row plus a presigned PUT to staging, then complete moves the object to
// the student's folder. Fake store and R2.

const STAFF = 7;
const STUDENT = 42;
const STEP = "00000000-0000-4000-8000-000000000001";
const FILE = "00000000-0000-4000-8000-0000000000f1";
const staffIn = async () => ({ userId: STAFF });
const nobody = async () => null;

function fakes(over: { step?: Partial<StaffStep> | null; head?: ObjectHead | null; copyOk?: boolean; closed?: boolean } = {}) {
  const files = new Map<string, StaffFile & { journeyId: string }>();
  const objects = new Map<string, ObjectHead>();
  const removed: string[] = [];
  const store: StaffUploadStore = {
    step: async () =>
      over.step === null
        ? null
        : { id: STEP, taskId: "t1", taskKey: "university-application", stepKey: "acceptance-tuition", kind: "record", completion: "manual", journeyId: "j1", status: "current", resultStatus: null, studentDeactivated: false, ...over.step },
    folder: async () => "42-aung-aung",
    pendingCount: async () => [...files.values()].filter((f) => !f.completedAt).length,
    insert: async (f) => void files.set(f.id, { ...f, completedAt: null }),
    file: async (_s, id) => {
      const f = files.get(id);
      return f ? { ...f, studentDeactivated: over.closed ?? false } : null;
    },
    complete: async (id) => {
      const f = files.get(id);
      if (!f) return null;
      f.completedAt ??= "2026-12-03T00:00:00.000Z";
      return f.completedAt;
    },
    discard: async (id) => void files.delete(id),
  };
  const r2: R2Writer = {
    presignPut: async (key) => ({ url: `https://r2.test/${key}?sig`, expiresAt: "2026-12-03T00:10:00.000Z" }),
    head: async (key) => (key.startsWith("staging/") && over.head !== undefined ? over.head : objects.get(key) ?? null),
    copy: async (from, to) => {
      if (over.copyOk === false) return false;
      const h = over.head ?? objects.get(from);
      if (h) objects.set(to, h);
      return true;
    },
    remove: async (key) => void removed.push(key),
  };
  return { store, r2: () => r2, files, objects, removed, newId: () => FILE };
}

const create = { studentId: STUDENT, stepId: STEP, name: "invoice.pdf", mimeType: "application/pdf", sizeBytes: 1000 };
const fitting: ObjectHead = { size: 1000, contentType: "application/pdf", etag: '"e1"' };

test("create: staff only, valid input, open acceptance-tuition step", async () => {
  const f = fakes();
  assert.deepEqual(await mod.createStaffUpload(create, { getStaff: nobody, ...f }), { ok: false, code: "UNAUTHORIZED" });
  assert.deepEqual(await mod.createStaffUpload({ ...create, extra: 1 }, { getStaff: staffIn, ...f }), { ok: false, code: "INVALID" });
  assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...fakes({ step: null }) }), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(
    await mod.createStaffUpload(create, { getStaff: staffIn, ...fakes({ step: { stepKey: "tuition-receipt" } }) }),
    { ok: false, code: "NOT_FOUND" },
  );
  assert.deepEqual(
    await mod.createStaffUpload(create, { getStaff: staffIn, ...fakes({ step: { status: "locked" } }) }),
    { ok: false, code: "STEP_NOT_OPEN" },
  );
  assert.equal(f.files.size, 0);
});

test("create: a locked acceptance-tuition opens for uploads only while application-result is current (invoice before Save)", async () => {
  const ok = fakes({ step: { status: "locked", resultStatus: "current" } });
  assert.equal((await mod.createStaffUpload(create, { getStaff: staffIn, ...ok })).ok, true);
  for (const resultStatus of ["completed", "locked", null])
    assert.deepEqual(
      await mod.createStaffUpload(create, { getStaff: staffIn, ...fakes({ step: { status: "locked", resultStatus } }) }),
      { ok: false, code: "STEP_NOT_OPEN" },
      String(resultStatus),
    );
  assert.deepEqual(
    await mod.createStaffUpload(create, {
      getStaff: staffIn,
      ...fakes({ step: { stepKey: "tuition-receipt", status: "locked", resultStatus: "current" } }),
    }),
    { ok: false, code: "NOT_FOUND" },
  );
});

test("create: type, extension and 25 MB cap", async () => {
  const f = fakes();
  const deps = { getStaff: staffIn, ...f };
  for (const bad of [
    { name: "invoice.exe", mimeType: "application/pdf" },
    { name: "invoice.pdf", mimeType: "image/png" },
    { name: "invoice", mimeType: "application/pdf" },
    { name: "a.gif", mimeType: "image/gif" },
  ])
    assert.deepEqual(await mod.createStaffUpload({ ...create, ...bad }, deps), { ok: false, code: "UNSUPPORTED_TYPE" });
  assert.deepEqual(
    await mod.createStaffUpload({ ...create, sizeBytes: mod.STAFF_FILE_MAX_BYTES + 1 }, deps),
    { ok: false, code: "FILE_TOO_LARGE" },
  );
  assert.equal(f.files.size, 0);
});

test("create: no write credentials is UNAVAILABLE and writes nothing", async () => {
  const f = fakes();
  const res = await mod.createStaffUpload(create, {
    getStaff: staffIn, store: f.store, newId: f.newId,
    r2: () => { throw new Error("R2_ACCESS_KEY_ID is required"); },
  });
  assert.deepEqual(res, { ok: false, code: "UNAVAILABLE" });
  assert.equal(f.files.size, 0);
});

test("create: row by staff with the final key in the student's folder; PUT goes to staging", async () => {
  const f = fakes();
  const res = await mod.createStaffUpload({ ...create, name: "Invoice.PDF" }, { getStaff: staffIn, ...f });
  assert.ok(res.ok);
  assert.equal(res.fileId, FILE);
  assert.equal(res.upload.url, `https://r2.test/staging/${FILE}?sig`);
  assert.deepEqual(res.upload.headers, { "content-type": "application/pdf" });
  const row = f.files.get(FILE);
  assert.equal(row?.uploadedBy, STAFF);
  assert.equal(row?.storageKey, `students/42-aung-aung/university-application/${FILE}.pdf`);
});

test("complete: moves the staged object, stamps completed_at, and a retry returns the same file", async () => {
  const f = fakes({ head: fitting });
  const deps = { getStaff: staffIn, ...f };
  await mod.createStaffUpload(create, deps);
  const first = await mod.completeStaffUpload({ studentId: STUDENT, fileId: FILE }, deps);
  assert.deepEqual(first, {
    ok: true,
    file: { id: FILE, name: "invoice.pdf", mimeType: "application/pdf", sizeBytes: 1000, completedAt: "2026-12-03T00:00:00.000Z" },
  });
  assert.ok(f.objects.has(`students/42-aung-aung/university-application/${FILE}.pdf`));
  assert.deepEqual(f.removed, [`staging/${FILE}`]);
  assert.deepEqual(await mod.completeStaffUpload({ studentId: STUDENT, fileId: FILE }, deps), first);
});

test("complete: a size or type mismatch discards the row and the staged object", async () => {
  const f = fakes({ head: { ...fitting, size: 999 } });
  const deps = { getStaff: staffIn, ...f };
  await mod.createStaffUpload(create, deps);
  assert.deepEqual(await mod.completeStaffUpload({ studentId: STUDENT, fileId: FILE }, deps), { ok: false, code: "UPLOAD_MISMATCH" });
  assert.equal(f.files.size, 0);
  assert.ok(f.removed.includes(`staging/${FILE}`));
});

test("complete: nothing uploaded is UPLOAD_MISMATCH", async () => {
  const f = fakes({ head: null });
  const deps = { getStaff: staffIn, ...f };
  await mod.createStaffUpload(create, deps);
  assert.deepEqual(await mod.completeStaffUpload({ studentId: STUDENT, fileId: FILE }, deps), { ok: false, code: "UPLOAD_MISMATCH" });
});

test("complete: another staff member's or an unknown file is NOT_FOUND; signed-out is UNAUTHORIZED", async () => {
  const f = fakes({ head: fitting });
  await mod.createStaffUpload(create, { getStaff: staffIn, ...f });
  const input = { studentId: STUDENT, fileId: FILE };
  assert.deepEqual(await mod.completeStaffUpload(input, { getStaff: async () => ({ userId: 8 }), ...f }), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(
    await mod.completeStaffUpload({ ...input, fileId: "00000000-0000-4000-8000-0000000000f2" }, { getStaff: staffIn, ...f }),
    { ok: false, code: "NOT_FOUND" },
  );
  assert.deepEqual(await mod.completeStaffUpload(input, { getStaff: nobody, ...f }), { ok: false, code: "UNAUTHORIZED" });
  assert.equal(f.files.get(FILE)?.completedAt, null);
});

test("complete N8: an R2 throw from head is UNAVAILABLE, and the row stays for a retry", async () => {
  const f = fakes({ head: fitting });
  const deps = { getStaff: staffIn, ...f };
  await mod.createStaffUpload(create, deps);
  const broken = (): R2Writer => ({
    ...f.r2(),
    head: async () => {
      throw new Error("r2 down");
    },
  });
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(
      await mod.completeStaffUpload({ studentId: STUDENT, fileId: FILE }, { ...deps, r2: broken }),
      { ok: false, code: "UNAVAILABLE" },
    );
  } finally {
    console.error = quiet;
  }
  assert.ok(f.files.has(FILE));
  assert.equal((await mod.completeStaffUpload({ studentId: STUDENT, fileId: FILE }, deps)).ok, true);
});

test("naming matches the mobile rules", () => {
  assert.equal(mod.folderName(42, "Aung Aung"), "42-aung-aung");
  assert.equal(mod.folderName(42, null), "42");
  assert.equal(mod.folderOf("students/42-aung-aung/passport-copy/x.jpg"), "42-aung-aung");
  assert.equal(mod.fileTypeIssue("a.JPEG", "image/jpeg"), null);
});

test("create: TOO_MANY_PENDING past 10 unfinished uploads on the step", async () => {
  const f = fakes();
  let n = 0;
  const deps = { getStaff: staffIn, ...f, newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}` };
  for (let i = 0; i < mod.STAFF_PENDING_MAX; i++) assert.equal((await mod.createStaffUpload(create, deps)).ok, true);
  assert.deepEqual(await mod.createStaffUpload(create, deps), { ok: false, code: "TOO_MANY_PENDING" });
});

// 16.1: no new upload and no completion for a deactivated student (the record that attaches the file
// is refused under the journey lock as well).
test("16.1: create and complete on a deactivated student → STUDENT_DEACTIVATED, no row, no R2 call", async () => {
  const f = fakes({ step: { studentDeactivated: true } });
  assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...f }), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.equal(f.files.size, 0);
  const g = fakes({ head: fitting, closed: true });
  await g.store.insert({
    id: FILE, journeyId: "j1", taskId: "t1", taskStepId: STEP, storageKey: "students/42-aung-aung/university-application/f.pdf",
    name: "invoice.pdf", mimeType: "application/pdf", sizeBytes: 1000, uploadedBy: STAFF,
  });
  assert.deepEqual(
    await mod.completeStaffUpload({ studentId: STUDENT, fileId: FILE }, { getStaff: staffIn, ...g }),
    { ok: false, code: "STUDENT_DEACTIVATED" },
  );
  assert.equal(g.files.get(FILE)?.completedAt, null);
  assert.deepEqual(g.removed, []);
});

// 28.3: the long-term upload steps take the step's own file rules and stay open while a student send waits.
const uploadStep = (stepKey: string, over: Partial<StaffStep> = {}) =>
  ({ stepKey, taskKey: stepKey.split(":")[0], kind: "upload", completion: "review", config: { formats: ["pdf"], maxFileBytes: 2000 }, ...over });

// 36.1: the review-page upload steps take the same rules (staffUploadStep, staff-upload-steps.ts).
const reviewSteps: [string, Partial<StaffStep>][] = [
  ["topik:upload", {}],
  ["bank-balance:upload", {}],
  ["passport-copy:upload", { taskKey: "passport-copy" }],
  ["photo-x2:upload", { taskKey: "photo-x2" }],
  ["application-form:upload", { taskKey: "application-form" }],
  ["self-introduction", { taskKey: "university-application" }],
  ["study-plan", { taskKey: "university-application" }],
  ["tb-test", { taskKey: "visa-application" }],
  ["police-letter", { taskKey: "passport-copy" }],
];
for (const [stepKey, extra] of reviewSteps) {
  test(`create on ${stepKey}: current, changes_requested and submitted are open; the step's formats and size rule`, async () => {
    for (const status of ["current", "changes_requested", "submitted"]) {
      const f = fakes({ step: uploadStep(stepKey, { ...extra, status }) });
      const r = await mod.createStaffUpload(create, { getStaff: staffIn, ...f });
      assert.equal(r.ok, true, status);
      assert.equal(f.files.get(FILE)?.uploadedBy, STAFF, "the acting staff, on the step's journey (store.step scopes it)");
    }
    for (const status of ["locked", "completed"]) {
      const f = fakes({ step: uploadStep(stepKey, { ...extra, status }) });
      assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...f }), { ok: false, code: "STEP_NOT_OPEN" }, status);
      assert.equal(f.files.size, 0);
    }
    const image = fakes({ step: uploadStep(stepKey, { ...extra, status: "current" }) });
    assert.deepEqual(
      await mod.createStaffUpload({ ...create, name: "a.jpg", mimeType: "image/jpeg" }, { getStaff: staffIn, ...image }),
      { ok: false, code: "UNSUPPORTED_TYPE" },
      "not in the step's formats",
    );
    const big = fakes({ step: uploadStep(stepKey, { ...extra, status: "current" }) });
    assert.deepEqual(
      await mod.createStaffUpload({ ...create, sizeBytes: 2001 }, { getStaff: staffIn, ...big }),
      { ok: false, code: "FILE_TOO_LARGE" },
      "over the step's maxFileBytes",
    );
    assert.equal(image.files.size + big.files.size, 0, "nothing written");
  });
}

test("create 36.1: steps outside staffUploadStep are NOT_FOUND (complete-on-send, paper scope, protected, not review)", async () => {
  for (const s of [
    uploadStep("visa-papers", { taskKey: "legalized-papers", config: { reviewScope: "paper", formats: ["pdf"] } }),
    uploadStep("legalized-papers:stage-notary", { taskKey: "legalized-papers", config: { formats: ["pdf"] } }),
    uploadStep("book-flight", { taskKey: "arrival" }),
    uploadStep("police-letter", { taskKey: "passport-copy", completion: "submission" }),
    uploadStep("police-letter", { taskKey: "passport-copy", config: { reviewScope: "paper", formats: ["pdf"] } }),
  ]) {
    const f = fakes({ step: { ...s, status: "current" } });
    assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...f }), { ok: false, code: "NOT_FOUND" }, s.stepKey);
    assert.equal(f.files.size, 0);
  }
});

test("evidenceStepRules: formats to MIME types; size capped at the stored limit; no formats allow nothing", () => {
  assert.deepEqual(mod.evidenceStepRules({ formats: ["image", "pdf"], maxFileBytes: 100 * 1024 * 1024 }), {
    formats: ["image", "pdf"],
    mimeTypes: ["image/jpeg", "image/png", "image/heic", "image/webp", "application/pdf"],
    maxFileBytes: 25 * 1024 * 1024,
  });
  assert.deepEqual(mod.evidenceStepRules(null), { formats: [], mimeTypes: [], maxFileBytes: 10 * 1024 * 1024 });
});

// 36.2: the six complete-on-send steps stage a staff file only while current (TOPIK Register also in
// the 28.2 fix window: Register completed, Test not completed); the step's own formats and size.
const sendSteps: [string, string][] = [
  ["topik:register", "topik"],
  ["tuition-receipt", "university-application"],
  ["embassy-submit", "visa-application"],
  ["book-flight", "arrival"],
  ["school-check-in", "arrival"],
  ["alien-registration", "arrival"],
];
for (const [stepKey, taskKey] of sendSteps) {
  test(`create 36.2 on ${stepKey}: current only; the step's formats and size`, async () => {
    const at = (over: Partial<StaffStep>) => fakes({ step: uploadStep(stepKey, { taskKey, completion: "submission", ...over }) });
    const ok = at({ status: "current" });
    assert.equal((await mod.createStaffUpload(create, { getStaff: staffIn, ...ok })).ok, true);
    for (const status of ["locked", "submitted", "changes_requested", "completed"]) {
      const f = at({ status, testStatus: "locked" });
      const open = stepKey === "topik:register" && status === "completed";
      assert.equal((await mod.createStaffUpload(create, { getStaff: staffIn, ...f })).ok, open, status);
      if (!open) assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...f }), { ok: false, code: "STEP_NOT_OPEN" });
    }
    const image = at({ status: "current" });
    assert.deepEqual(
      await mod.createStaffUpload({ ...create, name: "a.jpg", mimeType: "image/jpeg" }, { getStaff: staffIn, ...image }),
      { ok: false, code: "UNSUPPORTED_TYPE" },
    );
    const none = at({ status: "current", config: {} });
    assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...none }), { ok: false, code: "UNSUPPORTED_TYPE" }, "no formats");
    const big = at({ status: "current" });
    assert.deepEqual(await mod.createStaffUpload({ ...create, sizeBytes: 2001 }, { getStaff: staffIn, ...big }), { ok: false, code: "FILE_TOO_LARGE" });
  });
}

test("create 36.2 topik:register fix window: Register completed and Test not completed; else STEP_NOT_OPEN", async () => {
  const reg = (testStatus: string | null) =>
    fakes({ step: uploadStep("topik:register", { taskKey: "topik", completion: "submission", status: "completed", testStatus }) });
  for (const t of ["locked", "current"]) assert.equal((await mod.createStaffUpload(create, { getStaff: staffIn, ...reg(t) })).ok, true, t);
  for (const t of ["completed", null])
    assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...reg(t) }), { ok: false, code: "STEP_NOT_OPEN" }, String(t));
});

test("create 36.2: a send step on the wrong task or with completion review is NOT_FOUND", async () => {
  for (const s of [
    uploadStep("book-flight", { taskKey: "visa-application", completion: "submission" }),
    uploadStep("tuition-receipt", { taskKey: "university-application", completion: "review" }),
  ]) {
    const f = fakes({ step: { ...s, status: "current" } });
    assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...f }), { ok: false, code: "NOT_FOUND" }, s.stepKey);
  }
});

test("create 36.2 topik:register first Register: locked only because Study is current stages; Study not current → STEP_NOT_OPEN", async () => {
  const reg = (studyStatus: string | null) =>
    fakes({ step: uploadStep("topik:register", { taskKey: "topik", completion: "submission", status: "locked", testStatus: "locked", studyStatus }) });
  assert.equal((await mod.createStaffUpload(create, { getStaff: staffIn, ...reg("current") })).ok, true);
  for (const st of ["locked", "completed", null])
    assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...reg(st) }), { ok: false, code: "STEP_NOT_OPEN" }, String(st));
  const ticket = fakes({ step: uploadStep("book-flight", { taskKey: "arrival", completion: "submission", status: "locked", studyStatus: "current" }) });
  assert.deepEqual(await mod.createStaffUpload(create, { getStaff: staffIn, ...ticket }), { ok: false, code: "STEP_NOT_OPEN" }, "TOPIK only");
});

// 36.3: the five per-paper steps stage a staff file under the student's open rule (Legalized: current,
// submitted, changes_requested; Visa: current, changes_requested); the step's formats and size.
test("create 36.3: Legalized stages and Visa papers stage under the open rule; the step's own rules", async () => {
  const paper = { reviewScope: "paper", formats: ["pdf"], maxFileBytes: 2000 };
  const cases: [string, string, string[]][] = [
    ["legalized-papers:stage-originals", "legalized-papers", ["current", "submitted", "changes_requested"]],
    ["legalized-papers:stage-notary", "legalized-papers", ["current", "submitted", "changes_requested"]],
    ["legalized-papers:stage-mofa", "legalized-papers", ["current", "submitted", "changes_requested"]],
    ["legalized-papers:stage-embassy", "legalized-papers", ["current", "submitted", "changes_requested"]],
    ["visa-papers", "visa-application", ["current", "changes_requested"]],
  ];
  for (const [stepKey, taskKey, open] of cases)
    for (const status of ["locked", "current", "submitted", "changes_requested", "completed"]) {
      const f = fakes({ step: uploadStep(stepKey, { taskKey, config: paper, status }) });
      const r = await mod.createStaffUpload(create, { getStaff: staffIn, ...f });
      assert.deepEqual(r.ok ? "ok" : r.code, open.includes(status) ? "ok" : "STEP_NOT_OPEN", `${stepKey} ${status}`);
    }
  const at = () => fakes({ step: uploadStep("visa-papers", { taskKey: "visa-application", config: paper, status: "current" }) });
  assert.deepEqual(await mod.createStaffUpload({ ...create, name: "a.jpg", mimeType: "image/jpeg" }, { getStaff: staffIn, ...at() }), { ok: false, code: "UNSUPPORTED_TYPE" });
  assert.deepEqual(await mod.createStaffUpload({ ...create, sizeBytes: 2001 }, { getStaff: staffIn, ...at() }), { ok: false, code: "FILE_TOO_LARGE" });
});
