import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { VisaCaseFacts, VisaCaseReader } from "./visa-case";
import type { VisaFacts } from "./visa-papers";

let mod: typeof import("./visa-case");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./visa-case");
});

const now = new Date("2026-12-07T04:00:00Z");
const record = (id: string, kind: string, outcome: string | null, details: Record<string, unknown>) => ({
  id,
  stepId: "s-x",
  kind,
  outcome,
  details,
  staffNote: "staff only",
  recordedBy: 9,
  recordedAt: "2026-12-01T03:00:00.000Z",
  requestId: "r-1",
});
const appointment = record("rec-appt", "visa_appointment", null, {
  applicationNumber: "KV-1",
  embassyAt: "2026-12-20T09:30:00+06:30",
  location: { en: "Embassy of Korea" },
});
const paper = (code: string, order: number, requirement = "required") => ({
  code,
  requirement,
  config: { order, title: { en: code.toUpperCase(), mm: "" } },
});
const visaFacts = (over: Partial<VisaFacts> = {}): VisaFacts => ({
  today: "2026-12-07",
  anchor: { embassyDate: "2026-12-20" },
  moreDocuments: null,
  config: { passport: { reuse: true, fresh: false }, tb: { reuse: true, fresh: false }, form: { reuse: false, fresh: false } },
  sources: {
    passport: { approved: true, ref: { attemptId: "a-pass" }, issuedOn: null },
    tb: { approved: true, ref: { attemptId: "a-tb" }, issuedOn: null },
  },
  issuedOn: {},
  ...over,
});

const facts = (over: Partial<VisaCaseFacts> = {}): VisaCaseFacts => ({
  task: { id: "t-visa", status: "current" },
  steps: [
    { id: "s-num", key: "visa-number", status: "completed" },
    { id: "s-tb", key: "tb-test", status: "completed" },
    { id: "s-pap", key: "visa-papers", status: "submitted" },
    { id: "s-emb", key: "embassy-submit", status: "locked" },
    { id: "s-res", key: "visa-result", status: "locked" },
  ],
  appointment,
  hospital: record("rec-h", "tb_hospital", null, { hospitalId: "nine-star" }),
  result: null,
  tbAttempt: { id: "a-tb", attempt: 2, status: "approved", submittedAt: "2026-12-02T03:00:00.000Z" },
  embassyAttempt: null,
  // Out of order on purpose: the options come back in config.order.
  papers: [paper("form", 1), paper("tb", 3), paper("passport", 2), paper("plan", 4, "not_required")],
  paperAttempts: [
    {
      id: "a-p1",
      attempt: 1,
      status: "submitted",
      papers: ["form"],
      reviews: [],
      submittedAt: "2026-12-05T03:00:00.000Z",
    },
  ],
  visaFacts: visaFacts(),
  arrivalHasActivity: false,
  ...over,
});

let staff: { userId: number } | null;
let calls: number[];
let loaded: Awaited<ReturnType<VisaCaseReader["load"]>>;
const reader: VisaCaseReader = {
  async load(studentId) {
    calls.push(studentId);
    return loaded;
  },
};
const deps = () => ({ getStaff: async () => staff, reader, now: () => now });

beforeEach(() => {
  staff = { userId: 9 };
  calls = [];
  loaded = { student: true, facts: facts() };
});

test("refuses without a staff session (student or none) and never reads", async () => {
  staff = null;
  assert.deepEqual(await mod.getVisaCase(1111, deps()), { ok: false, code: "UNAUTHORIZED" });
  assert.deepEqual(calls, []);
  const res = await mod.visaCaseResponse("1111", deps());
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
});

test("unknown student or bad id → 404; reads only the requested student", async () => {
  loaded = { student: false, facts: null };
  assert.equal((await mod.visaCaseResponse("4242", deps())).status, 404);
  assert.equal((await mod.visaCaseResponse("abc", deps())).status, 404);
  assert.equal((await mod.visaCaseResponse("0", deps())).status, 404);
  assert.deepEqual(calls, [4242]);
});

test("locked or missing Visa task → no case", async () => {
  loaded = { student: true, facts: facts({ task: { id: "t-visa", status: "locked" } }) };
  assert.deepEqual(await mod.getVisaCase(1111, deps()), { ok: true, case: null });
  loaded = { student: true, facts: null };
  const res = await mod.visaCaseResponse("1112", deps());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { case: null });
});

test("builds the card: records with ids and staff notes, attempts, counts with reused papers", async () => {
  const r = await mod.getVisaCase(1111, deps());
  assert.equal(r.ok, true);
  const c = r.ok ? r.case : null;
  assert.ok(c);
  assert.equal(c.taskId, "t-visa");
  assert.equal(c.embassyAt, "2026-12-20T09:30:00+06:30");
  assert.equal(c.arrivalHasActivity, false);
  assert.deepEqual(c.steps.visaNumber, {
    stepId: "s-num",
    status: "completed",
    appointment: {
      id: "rec-appt",
      details: { applicationNumber: "KV-1", embassyAt: "2026-12-20T09:30:00+06:30", location: { en: "Embassy of Korea" } },
      staffNote: "staff only",
      recordedAt: "2026-12-01T03:00:00.000Z",
    },
  });
  assert.deepEqual(c.steps.tbTest, {
    stepId: "s-tb",
    status: "completed",
    hospitalId: "nine-star",
    documentId: "tb-test",
    latestAttempt: { id: "a-tb", attempt: 2, status: "approved", submittedAt: "2026-12-02T03:00:00.000Z" },
    latestRecordId: "rec-h",
    acceptedHospitals: [],
    openAttempt: false,
  });
  // passport and tb reused (approved), form in an open attempt (checking); plan not required.
  assert.deepEqual(c.steps.visaPapers, {
    stepId: "s-pap",
    status: "submitted",
    documentId: "visa-papers",
    counts: { approved: 2, total: 3, reused: 2 },
    openAttempt: true,
    flagged: false,
    latestAttempt: { id: "a-p1", attempt: 1, status: "submitted", submittedAt: "2026-12-05T03:00:00.000Z" },
    bankIssuedOn: null,
    latestRecordId: null,
    requiredApproved: false,
  });
  assert.deepEqual(c.steps.embassySubmit, {
    stepId: "s-emb",
    status: "locked",
    documentId: "embassy-receipt",
    hasAttempt: false,
    handedInAt: null,
    latestAttempt: null,
    send: null,
  });
  assert.deepEqual(c.steps.visaResult, { stepId: "s-res", status: "locked", result: null, resent: false });
  assert.deepEqual(c.paperOptions, [
    { code: "form", title: { en: "FORM", mm: "FORM" } },
    { code: "passport", title: { en: "PASSPORT", mm: "PASSPORT" } },
    { code: "tb", title: { en: "TB", mm: "TB" } },
    { code: "plan", title: { en: "PLAN", mm: "PLAN" } },
  ]);
});

test("more documents flags papers (reused included); handed in and result shown with its id", async () => {
  const result = record("rec-res", "visa_result", "more_documents", { paperCodes: ["passport"], message: "Bring it" });
  loaded = {
    student: true,
    facts: facts({
      paperAttempts: [],
      result,
      embassyAttempt: { id: "a-e", attempt: 1, status: "submitted", submittedAt: "2026-12-21T03:00:00.000Z" },
      arrivalHasActivity: true,
      visaFacts: visaFacts({
        moreDocuments: { recordedAt: result.recordedAt, paperCodes: ["passport"], message: "Bring it" },
      }),
    }),
  };
  const r = await mod.getVisaCase(1111, deps());
  const c = r.ok ? r.case : null;
  assert.ok(c);
  assert.deepEqual(c.steps.visaPapers?.counts, { approved: 1, total: 3, reused: 1 });
  assert.equal(c.steps.visaPapers?.flagged, true);
  assert.equal(c.steps.visaPapers?.openAttempt, false);
  assert.equal(c.steps.embassySubmit?.hasAttempt, true);
  assert.equal(c.steps.embassySubmit?.handedInAt, "2026-12-21T03:00:00.000Z");
  assert.equal(c.arrivalHasActivity, true);
  assert.deepEqual(c.steps.visaResult?.result, {
    id: "rec-res",
    outcome: "more_documents",
    details: { paperCodes: ["passport"], message: "Bring it" },
    staffNote: "staff only",
    recordedAt: "2026-12-01T03:00:00.000Z",
  });
});

test("bankIssuedOn: own approved bank paper's date, else the reused source's, null while checking", async () => {
  const bankConfig = { ...visaFacts().config, bank: { reuse: true, fresh: true } };
  const bankSource = { approved: true, ref: { attemptId: "a-bb" }, issuedOn: "2026-12-01" };
  const bankAttempt = (status: "submitted" | "approved") => ({
    id: "a-p2", attempt: 2, status, papers: ["bank"],
    reviews: status === "approved" ? [{ paperCode: "bank", status: "approved" as const }] : [],
    submittedAt: "2026-12-06T03:00:00.000Z",
  });
  const run = async (over: Partial<VisaCaseFacts>) => {
    loaded = { student: true, facts: facts(over) };
    const r = await mod.getVisaCase(1111, deps());
    return r.ok ? r.case?.steps.visaPapers?.bankIssuedOn : undefined;
  };
  // Reused from bank-balance:upload.
  assert.equal(await run({ paperAttempts: [], visaFacts: visaFacts({ config: bankConfig, sources: { bank: bankSource } }) }), "2026-12-01");
  // Own approved attempt wins over the source.
  assert.equal(
    await run({ paperAttempts: [bankAttempt("approved")], visaFacts: visaFacts({ config: bankConfig, sources: { bank: bankSource }, issuedOn: { "a-p2:bank": "2026-12-05" } }) }),
    "2026-12-05",
  );
  // Own attempt still checking: none.
  assert.equal(await run({ paperAttempts: [bankAttempt("submitted")], visaFacts: visaFacts({ config: bankConfig, sources: { bank: bankSource } }) }), null);
  // No bank anywhere.
  assert.equal(await run({ paperAttempts: [] }), null);
});

test("a completed visa-papers step counts every paper approved, reuse kept where no own attempt", async () => {
  loaded = {
    student: true,
    facts: facts({
      steps: facts().steps.map((s) => (s.key === "visa-papers" ? { ...s, status: "completed" } : s)),
      paperAttempts: [
        { id: "a-p1", attempt: 1, status: "approved", papers: ["form"], reviews: [{ paperCode: "form", status: "approved" }], submittedAt: "2026-12-05T03:00:00.000Z" },
      ],
    }),
  };
  const r = await mod.getVisaCase(1111, deps());
  assert.deepEqual(r.ok && r.case?.steps.visaPapers?.counts, { approved: 3, total: 3, reused: 2 });
});

test("resent: More documents, papers sent after it and decided; hidden while they wait (PAPERS_WAITING)", async () => {
  const result = { ...record("rec-res", "visa_result", "more_documents", { paperCodes: ["form"], message: "m" }), recordedAt: "2026-12-04T03:00:00.000Z" };
  const steps = (papers: "submitted" | "completed") =>
    facts().steps.map((s) => (s.key === "visa-papers" ? { ...s, status: papers } : s));
  const sent = (at: string, status: "submitted" | "approved") => [
    { id: "a-p1", attempt: 1, status, papers: ["form"], reviews: [], submittedAt: at },
  ];
  const resent = async (over: Partial<VisaCaseFacts>) => {
    loaded = { student: true, facts: facts({ result, ...over }) };
    const r = await mod.getVisaCase(1111, deps());
    return r.ok ? r.case?.steps.visaResult?.resent : undefined;
  };
  // Sent after the request and decided: the warning shows.
  assert.equal(await resent({ steps: steps("completed"), paperAttempts: sent("2026-12-05T03:00:00.000Z", "approved") }), true);
  // Sent after the request, still waiting: the save fails PAPERS_WAITING, so no warning.
  assert.equal(await resent({ steps: steps("submitted"), paperAttempts: sent("2026-12-05T03:00:00.000Z", "submitted") }), false);
  // Sent before the request.
  assert.equal(await resent({ steps: steps("completed"), paperAttempts: sent("2026-12-03T03:00:00.000Z", "approved") }), false);
  // Not More documents.
  assert.equal(
    await resent({
      result: record("rec-res", "visa_result", "refused", {}),
      steps: steps("completed"),
      paperAttempts: sent("2026-12-05T03:00:00.000Z", "approved"),
    }),
    false,
  );
});

// 36.2: the hand-in row's Send for student pill (sendBlock on embassy-submit's rules).
test("embassySubmit.send: current with formats → the send block; no rules read, or not current → null", async () => {
  const steps = (status: "current" | "completed") =>
    facts().steps.map((x) => (x.key === "embassy-submit" ? { ...x, status } : x));
  const embassyRules = { config: { formats: ["pdf"], maxFileBytes: 5000 }, content: { guidance: [{ en: "Receipt", mm: "ပြေစာ" }] } };
  loaded = { student: true, facts: facts({ steps: steps("current"), embassyRules }) };
  let r = await mod.getVisaCase(1111, deps());
  assert.deepEqual(r.ok && r.case?.steps.embassySubmit?.send, {
    stepId: "s-emb", formats: ["pdf"], maxBytes: 5000, minFiles: 1, maxFiles: 5, guidance: [{ en: "Receipt", mm: "ပြေစာ" }],
  });
  loaded = { student: true, facts: facts({ steps: steps("completed"), embassyRules }) };
  r = await mod.getVisaCase(1111, deps());
  assert.equal(r.ok && r.case?.steps.embassySubmit?.send, null);
  loaded = { student: true, facts: facts({ steps: steps("current"), embassyRules: null }) };
  r = await mod.getVisaCase(1111, deps());
  assert.equal(r.ok && r.case?.steps.embassySubmit?.send, null);
});

test("36.4: the TB row's accepted hospitals, choice and waiting send; Visa papers' confirm id and finish rule", async () => {
  const tbOpen = { id: "a-tb3", attempt: 3, status: "submitted" as const, submittedAt: "2026-12-06T03:00:00.000Z" };
  loaded = {
    student: true,
    facts: facts({
      steps: facts().steps.map((s) => (s.key === "tb-test" ? { ...s, status: "current" } : s.key === "visa-papers" ? { ...s, status: "changes_requested" } : s)),
      tbConfig: { acceptedHospitals: ["nine-star", "bawga"], portalUrl: "https://x" },
      tbAttempt: tbOpen,
      papersConfirmed: record("rec-conf", "step_confirmed", null, {}),
      // form approved in its own attempt; passport and tb reused (approved): every required paper Approved.
      paperAttempts: [
        { id: "a-p1", attempt: 1, status: "approved", papers: ["form"], reviews: [{ paperCode: "form", status: "approved" }], submittedAt: "2026-12-05T03:00:00.000Z" },
      ],
    }),
  };
  const r = await mod.getVisaCase(1111, deps());
  const c = r.ok ? r.case : null;
  assert.ok(c);
  assert.deepEqual(
    [c.steps.tbTest?.acceptedHospitals, c.steps.tbTest?.hospitalId, c.steps.tbTest?.latestRecordId, c.steps.tbTest?.openAttempt],
    [["nine-star", "bawga"], "nine-star", "rec-h", true],
  );
  assert.deepEqual([c.steps.visaPapers?.latestRecordId, c.steps.visaPapers?.requiredApproved], ["rec-conf", true]);

  // A bad config reads as no hospitals; no record yet: null ids; a required paper short: not approved.
  loaded = { student: true, facts: facts({ tbConfig: { acceptedHospitals: "x" }, hospital: null, paperAttempts: [] }) };
  const r2 = await mod.getVisaCase(1111, deps());
  const c2 = r2.ok ? r2.case : null;
  assert.ok(c2);
  assert.deepEqual([c2.steps.tbTest?.acceptedHospitals, c2.steps.tbTest?.latestRecordId, c2.steps.tbTest?.openAttempt], [[], null, false]);
  assert.deepEqual([c2.steps.visaPapers?.latestRecordId, c2.steps.visaPapers?.requiredApproved], [null, false]);
});

test("36.2 UAT: the embassy send guidance fills placeholders from the plan; no plan read uses the fallbacks", async () => {
  const steps = facts().steps.map((x) => (x.key === "embassy-submit" ? { ...x, status: "current" as const } : x));
  const embassyRules = { config: { formats: ["pdf"], maxFileBytes: 5000 }, content: { guidance: [{ en: "For {{school}}", mm: "" }] } };
  const plan = { school: "Busan University", course: "Korean", level: null, program_min_topik: null, route_min_topik: null };
  loaded = { student: true, facts: facts({ steps, embassyRules, plan }) };
  let r = await mod.getVisaCase(1111, deps());
  assert.deepEqual(r.ok && r.case?.steps.embassySubmit?.send?.guidance, [{ en: "For Busan University", mm: "For Busan University" }]);
  loaded = { student: true, facts: facts({ steps, embassyRules }) };
  r = await mod.getVisaCase(1111, deps());
  assert.deepEqual(r.ok && r.case?.steps.embassySubmit?.send?.guidance, [{ en: "For your school", mm: "For သင့်ကျောင်း" }]);
});
