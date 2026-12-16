import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { LongTermFacts, LongTermReader } from "./long-term-goals";
import type { R2Reader } from "./r2";

// GET /api/students/[id]/long-term-goals (feature doc 09 "09.3 Long-term goals card"). The SQL reader
// is tested on Postgres in long-term-goals.db.test.ts.

let mod: typeof import("./long-term-goals");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./long-term-goals");
});

const student = { role: "student" as const, name: null };
const staff = (name: string) => ({ role: "staff" as const, name });
const session = (id: string, testDate: string, retired = false) => ({
  id,
  label: `TOPIK ${id}`,
  testDate,
  scoreReleaseOn: testDate.replace(/-\d\d$/, "-28"),
  retired,
});

const facts = (over: Partial<LongTermFacts> = {}): LongTermFacts => ({
  topik: {
    target: { level: 2, source: "plan" },
    steps: [
      { key: "topik:study", status: "completed", opensAt: null, doneAt: "2027-02-01T03:00:00.000Z", doneBy: staff("May Zin") },
      { key: "topik:register", status: "completed", opensAt: null, doneAt: "2027-02-01T03:00:00.000Z", doneBy: staff("May Zin") },
      { key: "topik:test", status: "current", opensAt: "testDate", doneAt: null, doneBy: null },
      { key: "topik:score", status: "locked", opensAt: "scoreReleaseAt", doneAt: null, doneBy: null },
      { key: "topik:upload", status: "locked", opensAt: null, doneAt: null, doneBy: null },
    ],
    currentRegistrationId: "r2",
    currentScoreId: null,
    heldInCycle: false,
    cycleScoreLevel: null,
    registrations: [
      { id: "r2", sentAt: "2027-02-01T03:00:00.000Z", session: session("105", "2027-04-12"), slip: null, retakeFollowed: false, enteredBy: staff("May Zin") },
      {
        id: "r1",
        sentAt: "2026-12-01T03:00:00.000Z",
        session: session("104", "2027-01-12", true),
        slip: { attempt: 1, files: [{ id: "f1", name: "slip.jpg", mimeType: "image/jpeg", storageKey: "j/slip.jpg" }] },
        retakeFollowed: true,
        enteredBy: student,
      },
    ],
    scores: [{ id: "s1", level: 1, totalScore: null, recordedAt: "2027-01-31T03:00:00.000Z", enteredBy: student }],
    certificateStatus: "locked",
    upload: null,
    uploadAttempts: 0,
    registerAttempts: 1,
  },
  bank: {
    target: { source: "program", krw: 16_000_000, mmk: 48_000_000 },
    reports: [
      { id: "b3", amountMmk: 47_900_000, owner: "father", reportedAt: "2026-12-03T03:00:00.000Z", enteredBy: staff("May Zin") },
      { id: "b2", amountMmk: 48_500_000, owner: "father", reportedAt: "2026-11-20T03:00:00.000Z", enteredBy: student },
      { id: "b1", amountMmk: 30_000_000, owner: "father", reportedAt: "2026-11-01T03:00:00.000Z", enteredBy: student },
    ],
    steps: [
      { key: "bank-balance:plan", status: "completed", opensAt: null, doneAt: "2026-10-01T03:00:00.000Z", doneBy: null },
      { key: "bank-balance:save", status: "completed", opensAt: null, doneAt: "2026-11-20T03:00:00.000Z", doneBy: student },
      { key: "bank-balance:hold", status: "current", opensAt: null, doneAt: null, doneBy: null },
    ],
    saveCompletedAt: "2026-11-20T03:00:00.000Z",
    holdCompletedAt: null,
    papers: null,
    upload: {
      stepId: "u1",
      status: "submitted",
      formats: ["image", "pdf"],
      maxFileBytes: 10_485_760,
      waiting: { attemptId: "a2", submittedAt: "2026-12-04T03:00:00.000Z" },
      papers: [{ id: "p1", code: "bank-certificate", title: { en: "Bank certificate", mm: "Bank certificate" }, required: true }],
    },
  },
  pastExams: [],
  ...over,
});

type Signed = { keys: string[] };
const fakeR2 = (signed: Signed): (() => R2Reader) => () => ({
  async exists() {
    return true;
  },
  async presignGet(key) {
    signed.keys.push(key);
    return { url: `https://r2.test/${key}`, expiresAt: "2026-12-07T04:05:00.000Z" };
  },
});

const deps = (over: { staff?: boolean; read?: LongTermReader["facts"]; signed?: Signed } = {}) => {
  const asked: number[] = [];
  return {
    asked,
    deps: {
      getStaff: async () => (over.staff === false ? null : { userId: 1 }),
      reader: {
        facts: async (id: number) => {
          asked.push(id);
          return over.read ? over.read(id) : facts();
        },
      },
      r2: fakeR2(over.signed ?? { keys: [] }),
      logError: () => {},
      today: () => "2026-12-07",
    },
  };
};

test("staff only: no staff session → 401 before any read; no-store", async () => {
  const { asked, deps: d } = deps({ staff: false });
  const res = await mod.longTermGoalsResponse("13", d);
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(asked, []);
});

test("bad id or not a student → 404", async () => {
  const bad = deps();
  assert.equal((await mod.longTermGoalsResponse("abc", bad.deps)).status, 404);
  assert.deepEqual(bad.asked, []);
  const missing = deps({ read: async () => null });
  assert.equal((await mod.longTermGoalsResponse("99", missing.deps)).status, 404);
  assert.deepEqual(missing.asked, [99]);
});

const body = async (d: ReturnType<typeof deps>["deps"]) => {
  const res = await mod.longTermGoalsResponse("13", d);
  assert.equal(res.status, 200);
  return (await import("@/features/students/types/long-term-goals")).longTermGoalsSchema.parse(await res.json());
};

test("registrations: slip files signed (only slip keys), staff registration has no slip, retake flag kept", async () => {
  const signed = { keys: [] as string[] };
  const { topik } = await body(deps({ signed }).deps);
  assert.ok(topik);
  assert.deepEqual(signed.keys, ["j/slip.jpg"]);
  const [staffReg, studentReg] = topik.registrations;
  assert.equal(staffReg.slip, null);
  assert.deepEqual(staffReg.enteredBy, { role: "staff", name: "May Zin" });
  assert.equal(staffReg.retakeFollowed, false);
  assert.deepEqual(studentReg.slip, {
    attempt: 1,
    files: [{ id: "f1", name: "slip.jpg", mimeType: "image/jpeg", url: "https://r2.test/j/slip.jpg", expiresAt: "2026-12-07T04:05:00.000Z" }],
  });
  assert.equal(studentReg.retakeFollowed, true);
  assert.equal(JSON.stringify(topik).includes("storageKey"), false);
});

test("current session is the current registration's; step gated by its test date shows opensOn", async () => {
  const { topik } = await body(deps().deps);
  assert.ok(topik);
  assert.equal(topik.session?.id, "105");
  assert.deepEqual(topik.step, { key: "topik:test", status: "current", opensOn: "2027-04-12" });
});

test("after a retake (no current registration) there is no session; Register is the step", async () => {
  const f = facts();
  assert.ok(f.topik);
  const read = async () => ({
    ...f,
    topik: {
      ...f.topik!,
      currentRegistrationId: null,
      steps: f.topik!.steps.map((s) => (s.key === "topik:register" ? { ...s, status: "current" as const } : s.key === "topik:test" ? { ...s, status: "locked" as const } : s)),
    },
  });
  const { topik } = await body(deps({ read }).deps);
  assert.equal(topik?.session, null);
  assert.deepEqual(topik?.step, { key: "topik:register", status: "current", opensOn: null });
});

test("score outcome is derived against the current target, not the level at the time", async () => {
  const f = facts();
  const scores = [
    { id: "s2", level: 3, totalScore: 152, recordedAt: "2027-06-01T03:00:00.000Z", enteredBy: staff("May Zin") },
    { id: "s1", level: 2, totalScore: null, recordedAt: "2027-01-31T03:00:00.000Z", enteredBy: student },
  ];
  const at = (target: { level: number; source: "plan" | "program" | "route" } | null) => async () => ({
    ...f,
    topik: { ...f.topik!, target, scores },
  });
  const level3 = await body(deps({ read: at({ level: 3, source: "program" }) }).deps);
  assert.deepEqual(level3.topik?.scores.map((s) => s.outcome), ["target_level_reached", "below_target"]);
  assert.deepEqual(level3.topik?.scores[0], { ...scores[0], outcome: "target_level_reached" });
  const none = await body(deps({ read: at(null) }).deps);
  assert.deepEqual(none.topik?.scores.map((s) => s.outcome), ["target_level_reached", "target_level_reached"]);
});

test("certificate held in the cycle carries the cycle score level; all steps completed → last step", async () => {
  const f = facts();
  const read = async () => ({
    ...f,
    topik: {
      ...f.topik!,
      heldInCycle: true,
      cycleScoreLevel: 3,
      currentRegistrationId: null,
      steps: f.topik!.steps.map((s) => ({ ...s, status: "completed" as const })),
      certificateStatus: "completed" as const,
    },
  });
  const { topik } = await body(deps({ read }).deps);
  assert.deepEqual(topik?.held, { level: 3 });
  assert.deepEqual(topik?.step, { key: "topik:upload", status: "completed", opensOn: null });
  assert.deepEqual(topik?.certificate, { status: "completed" });
});

test("bank reports newest first: change from the previous, lower-than-last only when both came after Save", async () => {
  const { bank } = await body(deps().deps);
  assert.ok(bank);
  assert.deepEqual(
    bank.reports.map((r) => [r.id, r.change, r.lowerThanLast]),
    [
      ["b3", -600_000, true],
      ["b2", 18_500_000, false],
      ["b1", null, false],
    ],
  );
  assert.deepEqual(bank.latest, { amountMmk: 47_900_000, owner: "father", reportedAt: "2026-12-03T03:00:00.000Z", belowTarget: true });
  assert.equal(bank.holdBelowTarget, false);
  assert.deepEqual(bank.target, { source: "program", krw: 16_000_000, mmk: 48_000_000 });
});

test("a lower report before Save completed is not flagged; no Save completion flags nothing", async () => {
  const f = facts();
  const reports = [
    { id: "b2", amountMmk: 20_000_000, owner: "mine" as const, reportedAt: "2026-11-10T03:00:00.000Z", enteredBy: student },
    { id: "b1", amountMmk: 30_000_000, owner: "mine" as const, reportedAt: "2026-11-01T03:00:00.000Z", enteredBy: student },
  ];
  for (const saveCompletedAt of [null, "2026-11-05T03:00:00.000Z"]) {
    const read = async () => ({ ...f, bank: { ...f.bank!, reports, saveCompletedAt } });
    const { bank } = await body(deps({ read }).deps);
    assert.deepEqual(bank?.reports.map((r) => r.lowerThanLast), [false, false]);
  }
});

test("hold confirmed below target; belowTarget false for no goal, no target or no MMK rate", async () => {
  const f = facts();
  const at = (over: Partial<NonNullable<LongTermFacts["bank"]>>) => async () => ({ ...f, bank: { ...f.bank!, ...over } });
  const held = await body(deps({ read: at({ holdCompletedAt: "2026-12-04T03:00:00.000Z", papers: { status: "current", issuedOn: null } }) }).deps);
  assert.equal(held.bank?.holdBelowTarget, true);
  assert.deepEqual(held.bank?.papers, { status: "current", issuedOn: null });
  for (const target of [null, { source: "none" as const, krw: 0, mmk: 0 }, { source: "route" as const, krw: 16_000_000, mmk: null }]) {
    const r = await body(deps({ read: at({ target, holdCompletedAt: "2026-12-04T03:00:00.000Z" }) }).deps);
    assert.equal(r.bank?.latest?.belowTarget, false);
    assert.equal(r.bank?.holdBelowTarget, false);
  }
  const empty = await body(deps({ read: at({ reports: [], holdCompletedAt: "2026-12-04T03:00:00.000Z" }) }).deps);
  assert.equal(empty.bank?.latest, null);
  assert.deepEqual(empty.bank?.reports, []);
  assert.equal(empty.bank?.holdBelowTarget, false);
});

test("no TOPIK or bank task on the active checklist → that section is null", async () => {
  const r = await body(deps({ read: async () => ({ topik: null, bank: null, pastExams: [] }) }).deps);
  assert.deepEqual(r, { topik: null, bank: null, pastExams: [] });
});

test("hold below target is judged at Hold's confirm: later reports don't change it", async () => {
  const f = facts();
  const at = (holdCompletedAt: string) => async () => ({ ...f, bank: { ...f.bank!, holdCompletedAt } });
  // Confirmed Nov 10 on the 30,000,000 report (below 48,000,000); 48,500,000 came later.
  const below = await body(deps({ read: at("2026-11-10T03:00:00.000Z") }).deps);
  assert.equal(below.bank?.holdBelowTarget, true);
  // Confirmed Nov 25 on the 48,500,000 report (at target); the lower 47,900,000 came later.
  const met = await body(deps({ read: at("2026-11-25T03:00:00.000Z") }).deps);
  assert.equal(met.bank?.holdBelowTarget, false);
  assert.equal(met.bank?.latest?.belowTarget, true);
  // A report at the confirm instant counts as made at or before it.
  const same = await body(deps({ read: at("2026-11-20T03:00:00.000Z") }).deps);
  assert.equal(same.bank?.holdBelowTarget, false);
});

test("09.5 pastExams: top-level, present with no TOPIK or bank section; file signed 5 min, no key in the body", async () => {
  const signed = { keys: [] as string[] };
  const pastExams = [
    { id: "p2", examLabel: "TOPIK 91", testDate: "2024-04-14", level: 3, totalScore: 152,
      file: { id: "pf", name: "report.pdf", mimeType: "application/pdf", storageKey: "students/1240-aye/topik-past/pf.pdf" } },
    { id: "p1", examLabel: "TOPIK 83", testDate: "2022-07-10", level: null, totalScore: null, file: null },
  ];
  const r = await body(deps({ signed, read: async () => ({ topik: null, bank: null, pastExams }) }).deps);
  assert.deepEqual(r, {
    topik: null,
    bank: null,
    pastExams: [
      { id: "p2", examLabel: "TOPIK 91", testDate: "2024-04-14", level: 3, totalScore: 152,
        file: { name: "report.pdf", url: "https://r2.test/students/1240-aye/topik-past/pf.pdf" } },
      { id: "p1", examLabel: "TOPIK 83", testDate: "2022-07-10", level: null, totalScore: null, file: null },
    ],
  });
  assert.deepEqual(signed.keys, ["students/1240-aye/topik-past/pf.pdf"]);
  const raw = await (await mod.longTermGoalsResponse("13", deps({ read: async () => ({ topik: null, bank: null, pastExams }) }).deps)).text();
  assert.equal(raw.includes("storageKey"), false);
});

test("28.2: steps with doneAt and doneBy (TOPIK and bank), the current registration and score ids", async () => {
  const b = await body(deps({ read: async () => facts() }).deps);
  assert.deepEqual(b.topik?.steps.slice(0, 3), [
    { key: "topik:study", status: "completed", doneAt: "2027-02-01T03:00:00.000Z", doneBy: staff("May Zin") },
    { key: "topik:register", status: "completed", doneAt: "2027-02-01T03:00:00.000Z", doneBy: staff("May Zin") },
    { key: "topik:test", status: "current", doneAt: null, doneBy: null },
  ]);
  assert.equal(b.topik?.currentRegistrationId, "r2");
  assert.equal(b.topik?.currentScoreId, null);
  assert.deepEqual(b.bank?.steps.map((s) => [s.key, s.doneBy?.role ?? null]), [
    ["bank-balance:plan", null], ["bank-balance:save", "student"], ["bank-balance:hold", null],
  ]);
});

test("28.2: reports carry enteredBy; removable only a staff report while another report is left", async () => {
  const b = await body(deps().deps);
  assert.deepEqual(b.bank?.reports.map((r) => [r.id, r.enteredBy.role, r.removable]), [
    ["b3", "staff", true], ["b2", "student", false], ["b1", "student", false],
  ]);
  const base = facts();
  const only = await body(deps({ read: async () => ({ ...base, bank: base.bank && { ...base.bank, reports: base.bank.reports.slice(0, 1) } }) }).deps);
  assert.equal(only.bank?.reports[0]?.removable, false, "the last report stays");
});

test("28.2: no report is removable once Hold is completed", async () => {
  const base = facts();
  const read = async () => ({ ...base, bank: base.bank && { ...base.bank, holdCompletedAt: "2026-12-04T03:00:00.000Z" } });
  const b = await body(deps({ read }).deps);
  assert.deepEqual(b.bank?.reports.map((r) => r.removable), [false, false, false]);
});

test("28.3: upload facts pass through on both sections (null without the step)", async () => {
  const goals = await mod.getLongTermGoals(13, deps().deps);
  assert.equal(goals?.topik?.upload, null);
  assert.deepEqual(goals?.bank?.upload?.waiting, { attemptId: "a2", submittedAt: "2026-12-04T03:00:00.000Z" });
  assert.deepEqual(goals?.bank?.upload?.papers.map((p) => p.code), ["bank-certificate"]);
});

test("canRetake / canHold by the server's predicates, across cycles", async () => {
  const base = facts().topik;
  assert.ok(base);
  const goalsOf = async (topik: typeof base) =>
    (await mod.getLongTermGoals(13, deps({ read: async () => facts({ topik }) }).deps))?.topik;
  const at = (current: string) =>
    base.steps.map((s, i) => {
      const idx = base.steps.findIndex((x) => x.key === current);
      return { ...s, status: i < idx ? ("completed" as const) : i === idx ? ("current" as const) : ("locked" as const) };
    });
  // Test current: Retake allowed; a registration this cycle: no held.
  assert.deepEqual(await goalsOf(base).then((t) => [t?.canRetake, t?.canHold]), [true, false]);
  // Score current with only an OLD-cycle below-target score (s1, before the retake): no Retake.
  assert.equal((await goalsOf({ ...base, steps: at("topik:score"), currentScoreId: null }))?.canRetake, false);
  // ...and with a below-target score of this cycle: Retake.
  assert.equal((await goalsOf({ ...base, steps: at("topik:score"), currentScoreId: "s1" }))?.canRetake, true);
  // Upload current with an attempt already (the server refuses): no Retake; none yet: Retake.
  assert.equal((await goalsOf({ ...base, steps: at("topik:upload"), uploadAttempts: 1 }))?.canRetake, false);
  assert.equal((await goalsOf({ ...base, steps: at("topik:upload"), uploadAttempts: 0 }))?.canRetake, true);
  // Study current after a retake: an older-cycle registration does not block held; a Register attempt does.
  const study = { ...base, steps: at("topik:study"), currentRegistrationId: null };
  assert.equal((await goalsOf({ ...study, registerAttempts: 0 }))?.canHold, true);
  assert.equal((await goalsOf({ ...study, registerAttempts: 1 }))?.canHold, false);
});

// 36.2: the Register / Change session dialog's optional slip (topik.registerSlip).
test("36.2 registerSlip: Register current, or the fix window (Register completed, Test not completed, not held); rules with a type", async () => {
  const base = facts().topik;
  assert.ok(base);
  const registerRules = { stepId: "reg-1", config: { formats: ["image", "pdf"], maxFileBytes: 5_000_000, minimumFiles: 1 } };
  const slipOf = async (topik: typeof base) =>
    (await mod.getLongTermGoals(13, deps({ read: async () => facts({ topik }) }).deps))?.topik?.registerSlip;
  const withStatus = (register: string, test: string) =>
    base.steps.map((s) => (s.key === "topik:register" ? { ...s, status: register } : s.key === "topik:test" ? { ...s, status: test } : s)) as typeof base.steps;
  const slip = { stepId: "reg-1", formats: ["image", "pdf"], maxBytes: 5_000_000, minFiles: 1, maxFiles: 5 };
  assert.deepEqual(await slipOf({ ...base, registerRules, steps: withStatus("current", "locked") }), slip);
  assert.deepEqual(await slipOf({ ...base, registerRules, steps: withStatus("completed", "current") }), slip, "fix window");
  assert.equal(await slipOf({ ...base, registerRules, steps: withStatus("completed", "completed") }), null, "test done");
  assert.equal(await slipOf({ ...base, registerRules, heldInCycle: true, steps: withStatus("completed", "current") }), null, "held");
  const studyAt = (study: string) =>
    withStatus("locked", "locked").map((s) => (s.key === "topik:study" ? { ...s, status: study } : s)) as typeof base.steps;
  assert.deepEqual(await slipOf({ ...base, registerRules, steps: studyAt("current") }), slip, "first Register: locked only by Study current");
  assert.equal(await slipOf({ ...base, registerRules, steps: studyAt("locked") }), null, "Register locked, Study not current");
  assert.equal(await slipOf({ ...base, registerRules: { stepId: "reg-1", config: {} }, steps: withStatus("current", "locked") }), null, "no formats");
  assert.equal(await slipOf({ ...base, registerRules: null, steps: withStatus("current", "locked") }), null, "no step");
});
