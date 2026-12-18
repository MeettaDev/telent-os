import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { WorkflowStatus } from "@/shared/checklist/status";
import type { ArrivalCaseFacts, ArrivalCaseReader } from "./arrival-case";

let mod: typeof import("./arrival-case");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./arrival-case");
});

// 12.1 Arrival card read: staff only, null while Arrival is locked, the five steps with dates,
// latest attempt per upload step, latest itinerary with the latest staff-written note, ARC due.

const itinerary = (details: Record<string, unknown>) => ({
  id: "rec-2",
  stepId: "s-book",
  kind: "arrival_itinerary",
  outcome: null,
  details,
  staffNote: null,
  recordedBy: 1111,
  recordedAt: "2027-02-26T03:00:00.000Z",
  requestId: "r-2",
});
const attempt = { id: "a-1", attempt: 1, status: "submitted" as const, submittedAt: "2027-02-25T04:10:00.000Z" };

const facts = (over: Partial<ArrivalCaseFacts> = {}): ArrivalCaseFacts => ({
  task: { id: "t-arr", status: "current" },
  steps: [
    { id: "s-book", key: "book-flight", status: "completed", completedAt: "2027-02-25T04:10:00.000Z" },
    { id: "s-before", key: "before-flight", status: "completed", completedAt: "2027-03-01T16:00:00.000Z" },
    { id: "s-arr", key: "confirm-arrival", status: "completed", completedAt: "2027-03-02T14:30:00.000Z" },
    { id: "s-school", key: "school-check-in", status: "current", completedAt: null },
    { id: "s-arc", key: "alien-registration", status: "locked", completedAt: null },
  ],
  attempts: { "book-flight": attempt, "school-check-in": null, "alien-registration": null },
  itinerary: itinerary({ departOn: "2027-03-01", departTime: "23:35", landOn: "2027-03-02" }),
  staffNote: "Agent booked",
  ...over,
});

let staff: { userId: number } | null;
let calls: number[];
let loaded: Awaited<ReturnType<ArrivalCaseReader["load"]>>;
const reader: ArrivalCaseReader = {
  async load(studentId) {
    calls.push(studentId);
    return loaded;
  },
};
const deps = () => ({ getStaff: async () => staff, reader });

beforeEach(() => {
  staff = { userId: 9 };
  calls = [];
  loaded = { student: true, facts: facts() };
});

test("refuses without a staff session and never reads", async () => {
  staff = null;
  assert.deepEqual(await mod.getArrivalCase(1111, deps()), { ok: false, code: "UNAUTHORIZED" });
  const res = await mod.arrivalCaseResponse("1111", deps());
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls, []);
});

test("unknown student or bad id → 404; reads only the requested student", async () => {
  loaded = { student: false, facts: null };
  assert.equal((await mod.arrivalCaseResponse("4242", deps())).status, 404);
  assert.equal((await mod.arrivalCaseResponse("abc", deps())).status, 404);
  assert.equal((await mod.arrivalCaseResponse("0", deps())).status, 404);
  assert.deepEqual(calls, [4242]);
});

test("Arrival locked (visa not Issued) or missing → no case", async () => {
  loaded = { student: true, facts: facts({ task: { id: "t-arr", status: "locked" } }) };
  assert.deepEqual(await mod.getArrivalCase(1111, deps()), { ok: true, case: null });
  loaded = { student: true, facts: null };
  const res = await mod.arrivalCaseResponse("1112", deps());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { case: null });
});

test("builds the card: steps with dates, attempts for View, itinerary with staff note, ARC due", async () => {
  const r = await mod.getArrivalCase(1111, deps());
  assert.deepEqual(r, {
    ok: true,
    case: {
      taskId: "t-arr",
      taskStatus: "current",
      steps: {
        bookFlight: { stepId: "s-book", status: "completed", completedAt: "2027-02-25T04:10:00.000Z", documentId: "arrival-ticket", latestAttempt: attempt, send: null },
        beforeFlight: { stepId: "s-before", status: "completed", completedAt: "2027-03-01T16:00:00.000Z", latestRecordId: null },
        confirmArrival: { stepId: "s-arr", status: "completed", completedAt: "2027-03-02T14:30:00.000Z", latestRecordId: null },
        schoolCheckIn: { stepId: "s-school", status: "current", completedAt: null, documentId: "arrival-contract", latestAttempt: null, send: null },
        alienRegistration: { stepId: "s-arc", status: "locked", completedAt: null, documentId: "arrival-arc", latestAttempt: null, send: null },
      },
      itinerary: {
        id: "rec-2",
        details: { departOn: "2027-03-01", departTime: "23:35", landOn: "2027-03-02" },
        recordedAt: "2027-02-26T03:00:00.000Z",
        staffNote: "Agent booked",
      },
      // Arrived 23:30 Korea on Mar 2 (14:30 UTC) → May 31.
      arcDueOn: "2027-05-31",
    },
  });
});

test("before I arrived: no ARC due; no itinerary yet; a missing step is null", async () => {
  const f = facts({ itinerary: null, staffNote: null });
  f.steps = f.steps.filter((s) => s.key !== "alien-registration");
  f.steps[2] = { ...f.steps[2], status: "current", completedAt: null };
  loaded = { student: true, facts: f };
  const r = await mod.getArrivalCase(1111, deps());
  assert.ok(r.ok && r.case);
  assert.equal(r.case.arcDueOn, null);
  assert.equal(r.case.itinerary, null);
  assert.equal(r.case.steps.alienRegistration, null);
});

test("a cleared itinerary ({}) shows empty details; a stored row that breaks the schema → 500 with the kind only", async () => {
  loaded = { student: true, facts: facts({ itinerary: itinerary({}), staffNote: null }) };
  const r = await mod.getArrivalCase(1111, deps());
  assert.ok(r.ok && r.case);
  assert.deepEqual(r.case.itinerary?.details, {});
  assert.equal(r.case.itinerary?.staffNote, null);

  loaded = { student: true, facts: facts({ itinerary: itinerary({ landOn: "2027-02-01", departOn: "2027-03-01" }) }) };
  const lines: string[] = [];
  const res = await mod.arrivalCaseResponse("1111", { ...deps(), logError: (line) => lines.push(line) });
  assert.equal(res.status, 500);
  assert.deepEqual(lines, ["arrival.read_failed student=1111 row=arrival_itinerary"]);
});

test("latestAttempt only while its step is submitted or completed (a reopened or re-locked step shows no old file)", async () => {
  const at = (status: WorkflowStatus) => {
    const f = facts();
    f.steps = f.steps.map((s) => (s.key === "book-flight" ? { ...s, status } : s));
    return f;
  };
  for (const [status, shown] of [["completed", true], ["submitted", true], ["current", false], ["locked", false], ["changes_requested", false]] as const) {
    loaded = { student: true, facts: at(status) };
    const r = await mod.getArrivalCase(1111, deps());
    assert.ok(r.ok && r.case);
    assert.deepEqual(r.case.steps.bookFlight?.latestAttempt, shown ? attempt : null, status);
  }
});

// 36.2: the Send for student pill on the three upload rows (sendBlock: current with an allowed type).
test("send: a current upload step with formats gets the send block; no formats (before the data fix) or not current: null", async () => {
  const config = { formats: ["image", "pdf"], maxFileBytes: 10485760, minimumFiles: 1, reviewScope: "attempt" };
  const f = facts();
  f.steps = f.steps.map((s) =>
    s.key === "school-check-in" ? { ...s, config, content: { guidance: [{ en: "Signed pages", mm: "" }] } }
    : s.key === "alien-registration" ? { ...s, status: "current", config: {} }
    : s.key === "book-flight" ? { ...s, config } : s);
  loaded = { student: true, facts: f };
  const r = await mod.getArrivalCase(1111, deps());
  assert.ok(r.ok && r.case);
  assert.deepEqual(r.case.steps.schoolCheckIn?.send, {
    stepId: "s-school", formats: ["image", "pdf"], maxBytes: 10485760, minFiles: 1, maxFiles: 5,
    guidance: [{ en: "Signed pages", mm: "Signed pages" }],
  });
  assert.equal(r.case.steps.alienRegistration?.send, null, "current with no formats");
  assert.equal(r.case.steps.bookFlight?.send, null, "completed");
});

test("36.4: Before flight and Confirm arrival carry their latest step_confirmed id (the confirm's expectedLatestId)", async () => {
  const confirmed = { ...itinerary({}), id: "rec-conf", kind: "step_confirmed", details: {} };
  loaded = { student: true, facts: facts({ confirmed: { "before-flight": confirmed, "confirm-arrival": null } }) };
  const r = await mod.getArrivalCase(1111, deps());
  assert.ok(r.ok && r.case);
  assert.equal(r.case.steps.beforeFlight?.latestRecordId, "rec-conf");
  assert.equal(r.case.steps.confirmArrival?.latestRecordId, null);
});

test("36.2 UAT: an arrival send guidance fills placeholders from the plan", async () => {
  const config = { formats: ["image", "pdf"], maxFileBytes: 10485760 };
  const f = facts({ plan: { school: "Busan University", course: null, level: null, program_min_topik: null, route_min_topik: null } });
  f.steps = f.steps.map((s) => (s.key === "school-check-in" ? { ...s, config, content: { guidance: [{ en: "{{school}} dorm contract", mm: "" }] } } : s));
  loaded = { student: true, facts: f };
  const r = await mod.getArrivalCase(1111, deps());
  assert.ok(r.ok && r.case);
  assert.deepEqual(r.case.steps.schoolCheckIn?.send?.guidance, [{ en: "Busan University dorm contract", mm: "Busan University dorm contract" }]);
});
