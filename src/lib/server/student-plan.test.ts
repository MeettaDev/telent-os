import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { planPageSchema, whyLines } from "@/features/students/types/plan";
import { testEnv } from "./auth-test-utils";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import type { ConfirmInput, ConfirmResult } from "./plan-confirmation";
import type { StudentPush } from "./student-push";
import type { DeclineOutcome, DeclineRow, PlanStore, SendOutcome, SendRow, WithdrawOutcome } from "./student-plan";

let mod: typeof import("./student-plan");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./student-plan");
});

let staff: { userId: number } | null;
let found: unknown;
let options: unknown;
let outcome: SendOutcome;
let sent: SendRow[];
let logged: string[];

const passing: SendOutcome = {
  version: null,
  journey: true,
  consultation: true,
  program: true,
  backups: true,
  visa: true,
  planStatus: null,
  planVersion: null,
  planSentBy: null,
  planSame: false,
  notificationId: null,
  storedNotificationId: null,
};

const store: PlanStore = {
  async find() {
    return found;
  },
  async options() {
    return options;
  },
  async send(row) {
    sent.push(row);
    return outcome;
  },
  async decline() {
    throw new Error("not in this test");
  },
  async withdraw(row) {
    withdrawn.push(row);
    return withdrawOutcome;
  },
};
const withdrawn: unknown[] = [];
let withdrawOutcome: WithdrawOutcome = { version: null, replacement: false, planVersion: null, withdrawn: false };

const rawOptions = {
  routes: [{ id: "d2", code: "d2", labelKey: "catalog.routes.d2" }],
  programs: [
    {
      id: "hanyang-d2",
      routeId: "d2",
      universityName: "Hanyang",
      programName: "Korean Language",
      track: null,
      visaId: null,
    },
    {
      id: "busan-d2",
      routeId: "d2",
      universityName: "Busan U",
      programName: "Business",
      track: "Evening",
      visaId: "D-2-2",
    },
  ],
  visas: [{ id: "D-2-2", code: "D-2-2", labelKey: "catalog.visas.d_2_2" }],
};

const input = (overrides: Record<string, unknown> = {}) => ({
  studentId: 21,
  journeyId: "j-1",
  expectedPlanVersion: null,
  routeId: "d2",
  universityProgramId: "hanyang-d2",
  visaId: "D-2-2",
  schedule: "  March 2027 ",
  topik: "TOPIK 3",
  why: "Seoul\nLanguage first",
  backupProgramIds: ["busan-d2"],
  replace: false,
  ...overrides,
});

// Chat events the actions posted (13.3), as [studentId, event].
let events: [number, ChatEvent][] = [];
// 27.1: the pushes the actions scheduled, in order.
let pushed: StudentPush[] = [];
const pushDeps = {
  push: (p: StudentPush) => void pushed.push(p),
};
const postEvent = async (studentId: number, event: ChatEvent) => {
  events.push([studentId, event]);
  return "sent" as const;
};
const actions = () =>
  mod.createPlanActions({ getStaff: async () => staff, store, log: (l) => logged.push(l), postEvent, ...pushDeps });
const page = (id = "21") => mod.planPageResponse(id, { getStaff: async () => staff, store });

beforeEach(() => {
  staff = { userId: 3 };
  events = [];
  pushed = [];
  found = null;
  options = rawOptions;
  outcome = { ...passing, version: 1 };
  sent = [];
  logged = [];
});

// GET /api/students/[id]/plan

test("plan page: 401 without staff, before any read", async () => {
  staff = null;
  found = { id: 21 };
  const response = await page();
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("plan page: 404 for a bad id or a non-student", async () => {
  for (const id of ["abc", "0", "-1", "2147483648"]) assert.equal((await page(id)).status, 404);
  assert.equal((await page("99")).status, 404);
});

test("plan page: student with no plan gets prefill, options and program labels", async () => {
  found = {
    id: 21,
    name: "Aye Aye",
    journeyId: "j-1",
    consultationDone: true,
    counselorName: "Hnin",
    plan: null,
    prefill: { routeId: "d2", universityProgramId: "hanyang-d2", visaId: null },
    changePending: false,
    changeRequest: null,
  };
  const response = await page();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = planPageSchema.parse(await response.json());
  assert.deepEqual(body.student, { id: 21, name: "Aye Aye", journeyId: "j-1" });
  assert.equal(body.plan, null);
  assert.equal(body.consultationDone, true);
  assert.deepEqual(body.prefill, { routeId: "d2", universityProgramId: "hanyang-d2", visaId: null });
  assert.equal(body.counselorName, "Hnin");
  assert.deepEqual(
    body.options.programs.map((p) => p.label),
    ["Korean Language", "Business · Evening"],
  );
});

test("plan page: a sent plan comes back with its backups and ISO sentAt", async () => {
  found = {
    id: 21,
    name: "Aye Aye",
    journeyId: "j-1",
    consultationDone: true,
    counselorName: null,
    prefill: null,
    plan: {
      version: 2,
      status: "sent",
      sentAt: new Date("2026-12-02T03:00:00Z"),
      university: "Hanyang",
      program: "Korean Language",
      schedule: "March 2027",
      topik: "TOPIK 3",
      why: "Seoul",
      backup: "Busan U · Business · Evening",
      switchIf: "",
      note: "",
      routeId: "d2",
      universityProgramId: "hanyang-d2",
      visaId: "D-2-2",
      planDetails: { backups: [{ optionKey: "busan-d2", label: "Busan U · Business · Evening" }] },
      confirmedAt: null,
      confirmedByName: null,
      confirmationMethod: null,
    },
    changePending: false,
    changeRequest: null,
  };
  const body = planPageSchema.parse(await (await page()).json());
  assert.equal(body.plan?.sentAt, "2026-12-02T03:00:00.000Z");
  assert.deepEqual(body.plan?.backups, [{ optionKey: "busan-d2", label: "Busan U · Business · Evening" }]);
});

test("plan page: a plan without plan_details has no backups", async () => {
  found = {
    id: 21, name: "A", journeyId: "j-1", consultationDone: false, counselorName: null, prefill: null,
    plan: {
      version: 1, status: "draft", sentAt: null, university: "", program: "", schedule: "", topik: "",
      why: "", backup: "", switchIf: "", note: "", routeId: null, universityProgramId: null, visaId: null,
      planDetails: null, confirmedAt: null, confirmedByName: null, confirmationMethod: null,
    },
    changePending: false,
    changeRequest: null,
  };
  const body = planPageSchema.parse(await (await page()).json());
  assert.deepEqual(body.plan?.backups, []);
});

test("plan page: a route-only prefill (no single live program) passes through", async () => {
  found = {
    id: 21, name: "A", journeyId: "j-1", consultationDone: false, counselorName: null, plan: null,
    prefill: { routeId: "e7m", universityProgramId: null, visaId: null },
    changePending: false,
    changeRequest: null,
  };
  const body = planPageSchema.parse(await (await page()).json());
  assert.deepEqual(body.prefill, { routeId: "e7m", universityProgramId: null, visaId: null });
});

test("plan page 02.7: the latest completed outcome's active route leads the prefill", async () => {
  const row = {
    id: 21, name: "A", journeyId: "j-1", consultationDone: true, counselorName: null, plan: null,
    changePending: false,
    changeRequest: null,
  };
  const cases: Array<[unknown, string | null, unknown]> = [
    // Same route as the saved university: its program and visa stay.
    [{ routeId: "d2", universityProgramId: "hanyang-d2", visaId: "D-2-2" }, "d2", { routeId: "d2", universityProgramId: "hanyang-d2", visaId: "D-2-2" }],
    // Another route: the outcome's route alone.
    [{ routeId: "d2", universityProgramId: "hanyang-d2", visaId: null }, "e7", { routeId: "e7", universityProgramId: null, visaId: null }],
    // Nothing saved: the outcome's route alone.
    [null, "e7", { routeId: "e7", universityProgramId: null, visaId: null }],
    // No outcome route (none recorded, or the route is no longer active): the saved university's prefill.
    [{ routeId: "d2", universityProgramId: null, visaId: null }, null, { routeId: "d2", universityProgramId: null, visaId: null }],
  ];
  for (const [prefill, outcomeRouteId, expected] of cases) {
    found = { ...row, prefill, outcomeRouteId };
    const body = planPageSchema.parse(await (await page()).json());
    assert.deepEqual(body.prefill, expected, JSON.stringify({ prefill, outcomeRouteId }));
  }
});

test("plan page: a store failure is a 500 JSON with no-store, not the raw error", async () => {
  const failing: PlanStore = { ...store, async find() { throw new Error("connection refused at 10.0.0.1"); } };
  const response = await mod.planPageResponse("21", { getStaff: async () => staff, store: failing, logError: () => {} });
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "failed" });
});

test("plan page: a staff-confirmed plan shows who confirmed it, how and when; a pending change shows", async () => {
  found = {
    id: 21, name: "A", journeyId: "j-1", consultationDone: true, counselorName: null, prefill: null,
    plan: {
      version: 2, status: "confirmed", sentAt: new Date("2026-12-01T03:00:00Z"), university: "Yonsei",
      program: "Korean Language", schedule: "s", topik: "t", why: "w", backup: "", switchIf: "", note: "",
      routeId: "language", universityProgramId: "yonsei-language", visaId: "D-4-1", planDetails: null,
      confirmedAt: new Date("2026-12-02T05:30:00Z"), confirmedByName: "Hnin", confirmationMethod: "admin_confirmation",
    },
    changePending: true,
    changeRequest: null,
  };
  const body = planPageSchema.parse(await (await page()).json());
  assert.equal(body.plan?.confirmedAt, "2026-12-02T05:30:00.000Z");
  assert.equal(body.plan?.confirmedByName, "Hnin");
  assert.equal(body.plan?.confirmationMethod, "admin_confirmation");
  assert.equal(body.changePending, true);
});

test("plan page: the pending change request on the current version comes back with ISO requestedAt", async () => {
  found = {
    id: 21, name: "A", journeyId: "j-1", consultationDone: true, counselorName: null, prefill: null, plan: null,
    changePending: true,
    changeRequest: {
      id: "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f", category: "school", message: "Busan is closer to home",
      requestedOptionLabel: "Busan U · Business · Evening", sourcePlanVersion: 2,
      requestedAt: "2026-12-02T05:30:00.123+00:00", loggedBy: true,
    },
  };
  const body = planPageSchema.parse(await (await page()).json());
  assert.deepEqual(body.changeRequest, {
    id: "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f", category: "school", message: "Busan is closer to home",
    requestedOptionLabel: "Busan U · Business · Evening", sourcePlanVersion: 2,
    requestedAt: "2026-12-02T05:30:00.123Z", loggedBy: true,
  });
});

test("plan page: a change request without a backup has a null requestedOptionLabel; none is null", async () => {
  const base = { id: 21, name: "A", journeyId: "j-1", consultationDone: true, counselorName: null, prefill: null, plan: null };
  found = {
    ...base, changePending: true,
    changeRequest: {
      id: "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f", category: "other", message: "m",
      requestedOptionLabel: null, sourcePlanVersion: 1, requestedAt: "2026-12-02T05:30:00+00:00", loggedBy: false,
    },
  };
  assert.equal(planPageSchema.parse(await (await page()).json()).changeRequest?.requestedOptionLabel, null);
  found = { ...base, changePending: false, changeRequest: null };
  assert.equal(planPageSchema.parse(await (await page()).json()).changeRequest, null);
});

test("plan page: a pending request left on an older version still shows, with changePending false", async () => {
  found = {
    id: 21, name: "A", journeyId: "j-1", consultationDone: true, counselorName: null, prefill: null, plan: null,
    changePending: false,
    changeRequest: {
      id: "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f", category: "route", message: "m",
      requestedOptionLabel: null, sourcePlanVersion: 1, requestedAt: "2026-12-02T05:30:00+00:00", loggedBy: false,
    },
  };
  const body = planPageSchema.parse(await (await page()).json());
  assert.equal(body.changePending, false);
  assert.equal(body.changeRequest?.sourcePlanVersion, 1);
});

// whyLines

test("whyLines: strips bullets, trims lines, drops blanks", () => {
  assert.deepEqual(whyLines("  • Seoul \r\n\n - Language first\n* TOPIK\n   \n"), ["Seoul", "Language first", "TOPIK"]);
  assert.deepEqual(whyLines(" • \n -"), []);
});

// sendPlan

test("sendPlan: FORBIDDEN without staff, before validation or writes", async () => {
  staff = null;
  assert.deepEqual(await actions().sendPlan(input()), { ok: false, code: "FORBIDDEN" });
  assert.equal(sent.length, 0);
});

test("sendPlan: INVALID input never reaches the store", async () => {
  const bad = [
    input({ schedule: "   " }),
    input({ topik: "" }),
    input({ why: " " }),
    input({ why: " • \n - \n" }),
    input({ visaId: "" }),
    input({ routeId: undefined }),
    input({ backupProgramIds: ["a", "b", "c"] }),
    input({ backupProgramIds: ["hanyang-d2"] }),
    input({ backupProgramIds: ["busan-d2", "busan-d2"] }),
    input({ expectedPlanVersion: 0 }),
    input({ studentId: "21" }),
    input({ note: "x".repeat(2001) }),
    input({ extra: true }),
    null,
  ];
  for (const value of bad) {
    assert.deepEqual(await actions().sendPlan(value), { ok: false, code: "INVALID" });
  }
  assert.equal(sent.length, 0);
});

test("sendPlan: first send writes v1 with trimmed text, '' optional text, staff and logs", async () => {
  const result = await actions().sendPlan(input());
  assert.deepEqual(result, { ok: true, version: 1 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].staffId, 3);
  assert.equal(sent[0].schedule, "March 2027");
  assert.equal(sent[0].switchIf, "");
  assert.equal(sent[0].note, "");
  assert.equal(sent[0].expectedPlanVersion, null);
  assert.deepEqual(sent[0].backupProgramIds, ["busan-d2"]);
  assert.deepEqual(logged, ["plan.sent student=21 journey=j-1 version=1 by=3"]);
});

test("sendPlan (13.3): a written send posts one plan_sent event after the statement, with the staff id", async () => {
  outcome = { ...passing, version: 3, planStatus: "sent", planVersion: 2, notificationId: "501" };
  await actions().sendPlan(input({ expectedPlanVersion: 2 }));
  assert.deepEqual(events, [[21, { kind: "plan_sent", journeyId: "j-1", version: 3, actorId: 3 }]]);
  // 27.1: plan sent always pushes: the row this call inserted, scheduled for after the response.
  assert.deepEqual(pushed, [{ studentId: 21, notificationId: "501", actorId: 3 }]);
});

test("sendPlan (27.1): a written send whose row was not inserted by this call pushes nothing", async () => {
  outcome = { ...passing, version: 1, notificationId: null };
  assert.deepEqual(await actions().sendPlan(input()), { ok: true, version: 1 });
  assert.deepEqual(pushed, []);
});

test("sendPlan (13.3): a refused, stale or failed send posts nothing; a chat failure never fails the send", async () => {
  outcome = { ...passing, version: null, planStatus: "sent", planVersion: 3 };
  assert.deepEqual(await actions().sendPlan(input({ expectedPlanVersion: 2 })), { ok: false, code: "STALE_PLAN" });
  const failing: PlanStore = { ...store, async send() { throw new Error("db down"); } };
  await mod.createPlanActions({ getStaff: async () => staff, store: failing, logError: () => {}, postEvent }).sendPlan(input());
  assert.deepEqual(events, []);
  logged = [];
  outcome = { ...passing, version: 1 };
  const result = await mod
    .createPlanActions({ getStaff: async () => staff, store, log: (l) => logged.push(l), postEvent: async () => "failed" as const })
    .sendPlan(input());
  assert.deepEqual(result, { ok: true, version: 1 });
});

// 19.3: a resend after this staff member's send already landed (the plan is at expected + 1, sent by
// them, with the same content) is ok and re-posts plan_sent for it; plan sent always pushes. An
// edited resend is a different send: STALE_PLAN, nothing posted.
const landed = (planVersion: number, over: Partial<SendOutcome> = {}): SendOutcome => ({
  ...passing, version: null, planStatus: "sent", planVersion, planSentBy: 3, planSame: true, storedNotificationId: `n${planVersion}`, ...over,
});

test("sendPlan (19.3): an identical resend after this staff member's send landed is ok and re-posts its line once, pushing", async () => {
  outcome = landed(3);
  assert.deepEqual(await actions().sendPlan(input({ expectedPlanVersion: 2 })), { ok: true, version: 3 });
  outcome = landed(1);
  assert.deepEqual(await actions().sendPlan(input()), { ok: true, version: 1 });
  assert.deepEqual(events, [
    [21, { kind: "plan_sent", journeyId: "j-1", version: 3, actorId: 3 }],
    [21, { kind: "plan_sent", journeyId: "j-1", version: 1, actorId: 3 }],
  ]);
  // 27.1: an own replay pushes the stored row again (the sender checks its actor and notified).
  assert.deepEqual(pushed, [
    { studentId: 21, notificationId: "n3", actorId: 3 },
    { studentId: 21, notificationId: "n1", actorId: 3 },
  ]);
  assert.deepEqual(logged, []);
});

test("sendPlan (19.3): an edited resend, another staff member's send, a confirmed plan or a plan past expected + 1 is refused as before, nothing posted", async () => {
  for (const [seen, code] of [
    [landed(3, { planSame: false }), "STALE_PLAN"],
    [landed(3, { planSentBy: 4 }), "STALE_PLAN"],
    [landed(3, { planStatus: "confirmed" }), "PLAN_CONFIRMED"],
    [landed(4), "STALE_PLAN"],
  ] as const) {
    outcome = seen;
    assert.deepEqual(await actions().sendPlan(input({ expectedPlanVersion: 2 })), { ok: false, code }, JSON.stringify(seen));
  }
  assert.deepEqual(events, []);
  assert.deepEqual(pushed, []);
  assert.deepEqual(logged, []);
});

test("sendPlan: why is stored as normalised lines", async () => {
  await actions().sendPlan(input({ why: "• Seoul \n\n - Language first " }));
  assert.equal(sent[0].why, "Seoul\nLanguage first");
});

test("sendPlan: a store failure is FAILED, not the raw error", async () => {
  const failing: PlanStore = { ...store, async send() { throw new Error("relation does not exist"); } };
  const result = await mod
    .createPlanActions({ getStaff: async () => staff, store: failing, log: (l) => logged.push(l), logError: () => {} })
    .sendPlan(input());
  assert.deepEqual(result, { ok: false, code: "FAILED" });
  assert.deepEqual(logged, []);
});

test("sendPlan: a corrected send returns the new version", async () => {
  outcome = { ...passing, version: 3, planStatus: "sent", planVersion: 2 };
  assert.deepEqual(await actions().sendPlan(input({ expectedPlanVersion: 2 })), { ok: true, version: 3 });
});

const refused = async (patch: Partial<SendOutcome>, value = input()) => {
  outcome = { ...passing, ...patch, version: null };
  const result = await actions().sendPlan(value);
  assert.deepEqual(logged, []);
  return result;
};

test("sendPlan: not the student's active journey is INVALID", async () => {
  assert.deepEqual(await refused({ journey: false, consultation: false }), { ok: false, code: "INVALID" });
});

test("sendPlan: no completed consultation is NO_CONSULTATION", async () => {
  assert.deepEqual(await refused({ consultation: false }), { ok: false, code: "NO_CONSULTATION" });
});

test("sendPlan: a replacement over a confirmed plan returns N+1 and passes replace to the store (05.4)", async () => {
  outcome = { ...passing, version: 3, planStatus: "confirmed", planVersion: 2 };
  assert.deepEqual(await actions().sendPlan(input({ expectedPlanVersion: 2, replace: true })), { ok: true, version: 3 });
  assert.equal(sent[0].replace, true);
});

test("sendPlan: a plain send (replace false) over a confirmed plan at the same version is PLAN_CONFIRMED", async () => {
  // The store's SQL wrote nothing (status must be 'sent' without replace); the action names why.
  assert.deepEqual(
    await refused({ planStatus: "confirmed", planVersion: 2 }, input({ expectedPlanVersion: 2 })),
    { ok: false, code: "PLAN_CONFIRMED" },
  );
  assert.equal(sent[0].replace, false);
});

test("sendPlan: a replacement over a confirmed plan at another version is STALE_PLAN", async () => {
  assert.deepEqual(
    await refused({ planStatus: "confirmed", planVersion: 2 }, input({ expectedPlanVersion: 1, replace: true })),
    { ok: false, code: "STALE_PLAN" },
  );
});

test("sendPlan: a replacement when the plan is sent again (someone replaced it) is STALE_PLAN", async () => {
  assert.deepEqual(
    await refused({ planStatus: "sent", planVersion: 3 }, input({ expectedPlanVersion: 2, replace: true })),
    { ok: false, code: "STALE_PLAN" },
  );
});

test("sendPlan: replace is required, boolean, and needs an existing version", async () => {
  for (const bad of [input({ replace: undefined }), input({ replace: "true" }), input({ replace: true, expectedPlanVersion: null })])
    assert.deepEqual(await actions().sendPlan(bad), { ok: false, code: "INVALID" });
  assert.equal(sent.length, 0);
});

test("sendPlan: the default error log has only the error name and code, never the raw error", async () => {
  const failing: PlanStore = {
    ...store,
    async send() {
      throw Object.assign(new Error("duplicate key: student_id=21 email=a@b.c"), { code: "P2010", meta: { secret: 1 } });
    },
  };
  const lines: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args);
  try {
    await mod.createPlanActions({ getStaff: async () => staff, store: failing }).sendPlan(input());
  } finally {
    console.error = original;
  }
  assert.deepEqual(lines, [["plan.send_failed student=21 journey=j-1 by=3", { name: "Error", code: "P2010" }]]);
});

test("sendPlan: a stale version is STALE_PLAN", async () => {
  // Second tab: someone sent v1 after this form loaded with no plan.
  assert.deepEqual(await refused({ planStatus: "sent", planVersion: 1 }), { ok: false, code: "STALE_PLAN" });
  // The form shows v1 but v2 is current.
  assert.deepEqual(
    await refused({ planStatus: "sent", planVersion: 2 }, input({ expectedPlanVersion: 1 })),
    { ok: false, code: "STALE_PLAN" },
  );
  // A version expected but the row is gone (should not happen) is stale too.
  assert.deepEqual(await refused({}, input({ expectedPlanVersion: 1 })), { ok: false, code: "STALE_PLAN" });
});

test("sendPlan: a retired, off-route or inactive-route program or backup is PROGRAM_UNAVAILABLE", async () => {
  assert.deepEqual(await refused({ program: false }), { ok: false, code: "PROGRAM_UNAVAILABLE" });
  assert.deepEqual(await refused({ backups: false }), { ok: false, code: "PROGRAM_UNAVAILABLE" });
});

test("sendPlan: an unknown or inactive visa is INVALID", async () => {
  assert.deepEqual(await refused({ visa: false }), { ok: false, code: "INVALID" });
});

test("sendPlan: every check passed but nothing written (lost race) is STALE_PLAN", async () => {
  assert.deepEqual(
    await refused({ planStatus: "sent", planVersion: 1 }, input({ expectedPlanVersion: 1 })),
    { ok: false, code: "STALE_PLAN" },
  );
});

// confirmForStudent (05.1)

let confirmCalls: ConfirmInput[];
let confirmAnswer: () => Promise<ConfirmResult>;
// The transaction itself (journey ownership, versions, the copy) is tested in plan-confirmation.
const confirmActions = () =>
  mod.createPlanActions({
    getStaff: async () => staff,
    store,
    log: (l) => logged.push(l),
    logError: () => {},
    confirm: async (i) => {
      confirmCalls.push(i);
      return confirmAnswer();
    },
    postEvent,
  });
const confirmInput = (over: Record<string, unknown> = {}) => ({
  studentId: 21, journeyId: "j-1", expectedPlanVersion: 2, agreedInPerson: true, ...over,
});

beforeEach(() => {
  confirmCalls = [];
  confirmAnswer = async () => ({ ok: true, created: true, checklistId: "c-1", planVersion: 2, templateRevision: 6 });
});

test("confirmForStudent: confirms the shown journey's plan as the staff member and logs it", async () => {
  assert.deepEqual(await confirmActions().confirmForStudent(confirmInput()), {
    ok: true, checklistId: "c-1", planVersion: 2, templateRevision: 6,
  });
  assert.deepEqual(confirmCalls, [{
    journeyId: "j-1", expectedPlanVersion: 2, studentId: 21, method: "admin_confirmation", confirmerId: 3,
  }]);
  assert.deepEqual(logged, ["plan.confirmed student=21 journey=j-1 version=2 checklist=c-1 by=3 method=admin_confirmation"]);
});

test("confirmForStudent: a replay returns the same checklist and logs nothing", async () => {
  confirmAnswer = async () => ({ ok: true, created: false, checklistId: "c-1", planVersion: 2, templateRevision: 6 });
  assert.deepEqual(await confirmActions().confirmForStudent(confirmInput()), {
    ok: true, checklistId: "c-1", planVersion: 2, templateRevision: 6,
  });
  assert.deepEqual(logged, []);
});

test("confirmForStudent: FORBIDDEN without staff, before anything else", async () => {
  staff = null;
  assert.deepEqual(await confirmActions().confirmForStudent(confirmInput()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(confirmCalls, []);
});

test("confirmForStudent: INVALID without the agreed-in-person tick or with a bad shape", async () => {
  for (const bad of [
    confirmInput({ agreedInPerson: false }),
    confirmInput({ agreedInPerson: undefined }),
    confirmInput({ agreedInPerson: "true" }),
    confirmInput({ expectedPlanVersion: 0 }),
    confirmInput({ studentId: "21" }),
    confirmInput({ journeyId: "" }),
    confirmInput({ journeyId: undefined }),
    confirmInput({ extra: 1 }),
    null,
  ])
    assert.deepEqual(await confirmActions().confirmForStudent(bad), { ok: false, code: "INVALID" });
  assert.deepEqual(confirmCalls, []);
});

test("confirmForStudent: refusals pass through, a failure is FAILED", async () => {
  for (const code of ["NOT_FOUND", "CHANGE_PENDING", "STALE_PLAN"] as const) {
    confirmAnswer = async () => ({ ok: false, code });
    assert.deepEqual(await confirmActions().confirmForStudent(confirmInput()), { ok: false, code });
  }
  confirmAnswer = () => Promise.reject(new Error("connection reset"));
  assert.deepEqual(await confirmActions().confirmForStudent(confirmInput()), { ok: false, code: "FAILED" });
  assert.deepEqual(logged, []);
});

test("confirmForStudent (13.3): created and replayed confirmations post plan_confirmed with the staff id", async () => {
  await confirmActions().confirmForStudent(confirmInput());
  confirmAnswer = async () => ({ ok: true, created: false, checklistId: "c-1", planVersion: 2, templateRevision: 6 });
  await confirmActions().confirmForStudent(confirmInput());
  const event: ChatEvent = { kind: "plan_confirmed", journeyId: "j-1", version: 2, actorId: 3 };
  assert.deepEqual(events, [[21, event], [21, event]]);
});

test("confirmForStudent (13.3): refused, stale, failed or forbidden posts nothing", async () => {
  for (const code of ["NOT_FOUND", "CHANGE_PENDING", "STALE_PLAN"] as const) {
    confirmAnswer = async () => ({ ok: false, code });
    await confirmActions().confirmForStudent(confirmInput());
  }
  confirmAnswer = () => Promise.reject(new Error("connection reset"));
  await confirmActions().confirmForStudent(confirmInput());
  staff = null;
  await confirmActions().confirmForStudent(confirmInput());
  assert.deepEqual(events, []);
});

// declineChangeRequest (05.4)

const REQUEST = "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f";
let declined: DeclineRow[];
let declineAnswer: () => Promise<DeclineOutcome>;
const declineStore: PlanStore = {
  ...store,
  async decline(row) {
    declined.push(row);
    return declineAnswer();
  },
};
const declineActions = () =>
  mod.createPlanActions({ getStaff: async () => staff, store: declineStore, log: (l) => logged.push(l), logError: () => {}, postEvent, ...pushDeps });
const declineInput = (over: Record<string, unknown> = {}) => ({
  studentId: 21, requestId: REQUEST, messageToStudent: "  Hanyang still fits your TOPIK plan.  ", ...over,
});

beforeEach(() => {
  declined = [];
  declineAnswer = async () => ({ declined: true, status: "pending", journeyId: "j-1", notificationId: "601", replay: null });
});

test("declineChangeRequest: declines as the session staff with the trimmed message and logs ids only", async () => {
  assert.deepEqual(await declineActions().declineChangeRequest(declineInput()), { ok: true });
  assert.deepEqual(declined, [
    { studentId: 21, requestId: REQUEST, messageToStudent: "Hanyang still fits your TOPIK plan.", notifyStudent: false, staffId: 3 },
  ]);
  assert.deepEqual(logged, [`plan.change_declined student=21 request=${REQUEST} by=3`]);
});

test("declineChangeRequest: FORBIDDEN without staff, before validation or writes", async () => {
  staff = null;
  assert.deepEqual(await declineActions().declineChangeRequest(null), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(declined, []);
});

test("declineChangeRequest: INVALID input never reaches the store", async () => {
  for (const bad of [
    declineInput({ messageToStudent: "   " }),
    declineInput({ messageToStudent: "" }),
    declineInput({ messageToStudent: "x".repeat(501) }),
    declineInput({ messageToStudent: "ok\u0000" }),
    declineInput({ messageToStudent: undefined }),
    declineInput({ requestId: "not-a-uuid" }),
    declineInput({ studentId: "21" }),
    declineInput({ studentId: 0 }),
    declineInput({ extra: 1 }),
    null,
  ])
    assert.deepEqual(await declineActions().declineChangeRequest(bad), { ok: false, code: "INVALID" });
  assert.deepEqual(declined, []);
});

test("declineChangeRequest: 500 characters after trimming is allowed", async () => {
  assert.deepEqual(
    await declineActions().declineChangeRequest(declineInput({ messageToStudent: ` ${"x".repeat(500)} ` })),
    { ok: true },
  );
});

test("declineChangeRequest: not on the student's active journey is NOT_FOUND", async () => {
  declineAnswer = async () => ({ declined: false, status: null, journeyId: null, notificationId: null, replay: null });
  assert.deepEqual(await declineActions().declineChangeRequest(declineInput()), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(logged, []);
});

test("declineChangeRequest: no longer pending (a retry, or a replacement got there first) is ALREADY_RESOLVED", async () => {
  for (const status of ["declined", "approved", "superseded", "pending"] as const) {
    // "pending" here: the statement saw it pending, but another resolution won the row lock.
    declineAnswer = async () => ({ declined: false, status, journeyId: null, notificationId: null, replay: null });
    assert.deepEqual(await declineActions().declineChangeRequest(declineInput()), { ok: false, code: "ALREADY_RESOLVED" });
  }
  assert.deepEqual(logged, []);
});

test("declineChangeRequest (19.1): a decline posts change_request_declined and hands its inserted row to the sender", async () => {
  await declineActions().declineChangeRequest(declineInput({ notifyStudent: true }));
  await declineActions().declineChangeRequest(declineInput());
  const event = { kind: "change_request_declined", requestId: REQUEST, journeyId: "j-1", actorId: 3 };
  assert.deepEqual(events, [[21, event], [21, event]]);
  // 27.1: each inserted row goes to the sender, which pushes only the notified (ticked) one.
  assert.equal(pushed.length, 2);
  assert.deepEqual(pushed[0], { studentId: 21, notificationId: "601", actorId: 3 });
  assert.deepEqual(declined.map((d) => d.notifyStudent), [true, false]);
});

test("declineChangeRequest (19.1): a decline by someone else, a refusal or a bad tickbox posts nothing", async () => {
  declineAnswer = async () => ({ declined: false, status: "declined", journeyId: null, notificationId: null, replay: null });
  await declineActions().declineChangeRequest(declineInput({ notifyStudent: true }));
  assert.deepEqual(await declineActions().declineChangeRequest(declineInput({ notifyStudent: "yes" })), { ok: false, code: "INVALID" });
  assert.deepEqual(events, []);
  assert.deepEqual(pushed, []);
});

// 36.5: a request staff logged for the student (logged_by): the decline still resolves it, but the student
// never made it, so no change_request_declined line or push (the statement writes no row for it either).
test("declineChangeRequest (36.5): a logged request's decline posts no chat line and pushes nothing", async () => {
  declineAnswer = async () => ({ declined: true, status: "pending", journeyId: "j-1", notificationId: null, replay: null, loggedBy: true });
  assert.deepEqual(await declineActions().declineChangeRequest(declineInput({ notifyStudent: true })), { ok: true });
  assert.deepEqual(events, []);
  assert.deepEqual(pushed, []);
  assert.deepEqual(logged, [`plan.change_declined student=21 request=${REQUEST} by=3`]);
});

// 19.3: this staff member's decline already committed (its stored row says who): re-post the line
// (fixed id) with the stored tick, never the retry's. The result stays ALREADY_RESOLVED.
test("declineChangeRequest (19.3): a replayed decline re-posts its line once with the stored tick", async () => {
  declineAnswer = async () => ({ declined: false, status: "declined", journeyId: null, notificationId: null, replay: { journeyId: "j-1", notificationId: "602" } });
  assert.deepEqual(await declineActions().declineChangeRequest(declineInput({ notifyStudent: false })), { ok: false, code: "ALREADY_RESOLVED" });
  declineAnswer = async () => ({ declined: false, status: "declined", journeyId: null, notificationId: null, replay: { journeyId: "j-1", notificationId: "603" } });
  await declineActions().declineChangeRequest(declineInput({ notifyStudent: true }));
  const event = { kind: "change_request_declined", requestId: REQUEST, journeyId: "j-1", actorId: 3 };
  assert.deepEqual(events, [[21, event], [21, event]]);
  // 27.1: an own replay hands its stored row to the sender (which checks that row's notified).
  assert.deepEqual(pushed, [
    { studentId: 21, notificationId: "602", actorId: 3 },
    { studentId: 21, notificationId: "603", actorId: 3 },
  ]);
  assert.deepEqual(logged, []);
});

test("declineChangeRequest: a store failure is FAILED", async () => {
  declineAnswer = () => Promise.reject(new Error("connection reset"));
  assert.deepEqual(await declineActions().declineChangeRequest(declineInput()), { ok: false, code: "FAILED" });
});

// ---------- 09.0 withdrawPlanReplacement ----------

test("withdrawPlanReplacement: FORBIDDEN without staff, INVALID input, both before the store", async () => {
  withdrawn.length = 0;
  staff = null;
  assert.deepEqual(await actions().withdrawPlanReplacement({ studentId: 13, expectedPlanVersion: 3 }), { ok: false, code: "FORBIDDEN" });
  staff = { userId: 7 };
  for (const bad of [{}, { studentId: 13 }, { studentId: 13, expectedPlanVersion: 0 }, { studentId: 13, expectedPlanVersion: 3, extra: 1 }])
    assert.deepEqual(await actions().withdrawPlanReplacement(bad), { ok: false, code: "INVALID" });
  assert.equal(withdrawn.length, 0);
});

test("withdrawPlanReplacement: written → ok with N+1 and a log line; retry after it landed → ok", async () => {
  staff = { userId: 7 };
  withdrawOutcome = { version: 4, replacement: true, planVersion: 3, withdrawn: true };
  assert.deepEqual(await actions().withdrawPlanReplacement({ studentId: 13, expectedPlanVersion: 3 }), { ok: true, version: 4 });
  assert.ok(logged.some((l) => l.startsWith("plan.replacement_withdrawn student=13 version=4 by=7")));
  // The plan_withdrawals actor is the session's staff id, never input (staffId in input is INVALID).
  assert.deepEqual(withdrawn.at(-1), { studentId: 13, expectedPlanVersion: 3, staffId: 7 });
  assert.deepEqual(
    await actions().withdrawPlanReplacement({ studentId: 13, expectedPlanVersion: 3, staffId: 1 }),
    { ok: false, code: "INVALID" },
  );
  withdrawOutcome = { version: null, replacement: false, planVersion: 4, withdrawn: true };
  assert.deepEqual(await actions().withdrawPlanReplacement({ studentId: 13, expectedPlanVersion: 3 }), { ok: true, version: 4 });
});

test("withdrawPlanReplacement: a retry at N+1 is ok only when a withdrawal restored N+1; otherwise STALE_VERSION", async () => {
  // The withdrawal landed: plan_withdrawals has restored_version 4 on the journey.
  withdrawOutcome = { version: null, replacement: false, planVersion: 4, withdrawn: true };
  assert.deepEqual(await actions().withdrawPlanReplacement({ studentId: 13, expectedPlanVersion: 3 }), { ok: true, version: 4 });
  // N+1 came from elsewhere (the student confirmed the replacement): nothing was withdrawn.
  withdrawOutcome = { version: null, replacement: false, planVersion: 4, withdrawn: false };
  assert.deepEqual(
    await actions().withdrawPlanReplacement({ studentId: 13, expectedPlanVersion: 3 }),
    { ok: false, code: "STALE_VERSION" },
  );
});

test("withdrawPlanReplacement: no replacement out → NOT_FOUND; another version → STALE_VERSION", async () => {
  staff = { userId: 7 };
  withdrawOutcome = { version: null, replacement: false, planVersion: 2, withdrawn: false };
  assert.deepEqual(await actions().withdrawPlanReplacement({ studentId: 13, expectedPlanVersion: 3 }), { ok: false, code: "NOT_FOUND" });
  withdrawOutcome = { version: null, replacement: true, planVersion: 5, withdrawn: false };
  assert.deepEqual(await actions().withdrawPlanReplacement({ studentId: 13, expectedPlanVersion: 3 }), { ok: false, code: "STALE_VERSION" });
});

// 16.1: the stores (and confirmPlan) check the student under the journey lock and throw.
test("16.1: send, confirm, decline and withdraw on a deactivated student are STUDENT_DEACTIVATED, no event, nothing logged", async () => {
  const { StudentDeactivatedError } = await import("./student-active");
  const closed = async (): Promise<never> => {
    throw new StudentDeactivatedError();
  };
  const errors: string[] = [];
  const refusing = mod.createPlanActions({
    getStaff: async () => staff,
    store: { ...store, send: closed, decline: closed, withdraw: closed },
    log: (l) => logged.push(l),
    logError: (line) => void errors.push(line),
    confirm: closed,
    postEvent,
    ...pushDeps,
  });
  const refused = { ok: false, code: "STUDENT_DEACTIVATED" };
  assert.deepEqual(await refusing.sendPlan(input()), refused);
  assert.deepEqual(await refusing.confirmForStudent(confirmInput()), refused);
  assert.deepEqual(await refusing.declineChangeRequest(declineInput()), refused);
  assert.deepEqual(await refusing.withdrawPlanReplacement({ studentId: 13, expectedPlanVersion: 3 }), refused);
  assert.deepEqual(events, []);
  assert.deepEqual(pushed, []);
  assert.deepEqual(logged, []);
  assert.deepEqual(errors, [], "a refusal is not a failure");
});
