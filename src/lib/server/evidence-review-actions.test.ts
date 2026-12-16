import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { decisionIssue, reasonsOf } from "@/features/students/types/review";
import { testEnv } from "./auth-test-utils";
import type { Checklist } from "./checklist-status";
import type {
  AttemptState,
  DecideStore,
  DecideTx,
  DecideWrite,
  LockedJourney,
  ReviewAt,
} from "./evidence-review-actions";
import type { StudentPush } from "./student-push";

let mod: typeof import("./evidence-review-actions");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./evidence-review-actions");
});

const SUB = "7330b90e-a655-4607-a528-403ee4e66c63";
const REVIEWER = 7;
const allOk = {
  "guidance-1": "ok",
  "guidance-2": "ok",
  "guidance-3": "ok",
  "guidance-4": "ok",
} as const;
const approve = (over: Record<string, unknown> = {}) => ({
  studentId: 13,
  submissionId: SUB,
  expectedSequence: 0,
  decision: "approved",
  checks: allOk,
  reasons: [],
  ...over,
});
const fix = (over: Record<string, unknown> = {}) =>
  approve({
    decision: "changes_requested",
    checks: { ...allOk, "guidance-3": "fix" },
    feedback: "  Your passport must be valid for 6 months.  ",
    staffNote: "  ",
    ...over,
  });

let journey: LockedJourney | null;
let attempt: AttemptState | null;
let reviews: Map<number, ReviewAt>;
let checklist: Checklist;
let writes: DecideWrite[];
let events: string[];
/** 09.0 reads: `${stepKey}|${kind}` records present, attempts by step key. */
let records: Set<string>;
let attemptCounts: Map<string, number>;
/** 19.1: student rows written in the transaction. */
let notes: Parameters<DecideTx["notify"]>[0][] = [];
/** 27.1: what notify answers (the inserted id; null = the key already existed), and stored rows by key. */
let noteId: string | null;
let stored: Map<string, string>;
const extras: Pick<DecideTx, "outcomes" | "hasRecord" | "attemptCount" | "visaFacts" | "today" | "filesIssuedOn" | "chatFacts" | "notify" | "notificationId"> = {
  async notify(row) {
    events.push("notify");
    notes.push(row);
    return noteId;
  },
  async notificationId(_attemptId, key) {
    return stored.get(key) ?? null;
  },
  async outcomes() {
    return () => null;
  },
  async hasRecord(_journeyId, stepKey, kind) {
    return records.has(`${stepKey}|${kind}`);
  },
  async attemptCount(_checklistId, stepKey) {
    return attemptCounts.get(stepKey) ?? 0;
  },
  async visaFacts() {
    throw new Error("visa-papers only");
  },
  today: () => "2026-12-03",
  async filesIssuedOn() {
    return [];
  },
  // The student on the loaded journey (77), not the input's studentId (13).
  async chatFacts(attemptId, paperId) {
    events.push(`chat:${attemptId}:${paperId}`);
    return { studentId: 77, version: 2, title: { en: "Passport copy", mm: "" } };
  },
};

const store: DecideStore = {
  async transact(fn) {
    events.push("begin");
    try {
      const result = await fn({
        async lockJourney(studentId) {
          events.push(`lock:${studentId}`);
          return journey;
        },
        async attempt(journeyId, submissionId) {
          events.push(`attempt:${journeyId}:${submissionId}`);
          return attempt;
        },
        async reviewAt(_id, sequence) {
          return reviews.get(sequence) ?? null;
        },
        async paperStep() {
          throw new Error("paper scope only");
        },
        async paperReviews() {
          throw new Error("paper scope only");
        },
        async checklist(id) {
          events.push(`checklist:${id}`);
          return structuredClone(checklist);
        },
        ...extras,
        async write(w) {
          writes.push(w);
          return "review-new";
        },
      });
      events.push("commit");
      return result;
    } catch (error) {
      events.push("rollback");
      throw error;
    }
  },
};

const needs = (...keys: string[]) =>
  keys.map((key) => ({ key, state: "completed" }));

beforeEach(() => {
  records = new Set();
  attemptCounts = new Map();
  journey = {
    journeyId: "J",
    activeChecklistId: "C2",
    currentStage: "documents",
    currentStageKey: null,
  };
  attempt = {
    id: SUB,
    taskId: "T-passport",
    stepId: "S-passport",
    stepKey: "passport-copy:upload",
    stepKind: "upload",
    status: "submitted",
    stepStatus: "submitted",
    latest: true,
    active: true,
    checkCount: 4,
    reviewCount: 0,
    reviewScope: "attempt",
    reasonIds: [],
  };
  reviews = new Map();
  writes = [];
  events = [];
  notes = [];
  noteId = "note-1";
  stored = new Map();
  const task = (
    id: string,
    key: string,
    status: Checklist["tasks"][number]["status"],
    prerequisites = needs("plan-confirmed"),
    stage: "documents" | "application" = "documents",
  ) => ({
    id,
    key,
    stage,
    required: true,
    completion: "children",
    prerequisites,
    status,
  });
  checklist = {
    tasks: [
      {
        ...task("T-consult", "consultation", "completed", []),
        stage: "consultation",
      },
      task("T-passport", "passport-copy", "submitted"),
      task("T-photo", "photo-x2", "current"),
      task(
        "T-ua",
        "university-application",
        "locked",
        needs("plan-confirmed", "passport-copy", "photo-x2"),
        "application",
      ),
    ],
    steps: [
      {
        id: "S-plan",
        taskId: "T-consult",
        key: "plan-confirmed",
        parentId: null,
        required: true,
        completion: "manual",
        prerequisites: [],
        status: "completed",
      },
      {
        id: "S-passport",
        taskId: "T-passport",
        key: "passport-copy:upload",
        parentId: null,
        required: true,
        completion: "review",
        prerequisites: [],
        status: "submitted",
      },
      {
        id: "S-photo",
        taskId: "T-photo",
        key: "photo-x2:upload",
        parentId: null,
        required: true,
        completion: "review",
        prerequisites: [],
        status: "current",
      },
      {
        id: "S-ua",
        taskId: "T-ua",
        key: "application-introduction",
        parentId: null,
        required: true,
        completion: "children",
        prerequisites: [],
        status: "locked",
      },
    ],
  };
});

const decide = (input: unknown, reviewerId = REVIEWER) =>
  mod.decide(input, reviewerId, store);

test("actions: no staff session is UNAUTHORIZED before any read", async () => {
  const getStaff = async () => null;
  assert.deepEqual(await mod.decideSubmission(approve(), { getStaff, store }), {
    ok: false,
    code: "UNAUTHORIZED",
  });
  assert.deepEqual(events, []);
});

test("actions: the reviewer is the session user, never a client field", async () => {
  const deps = { getStaff: async () => ({ userId: 42 }), store };
  assert.equal((await mod.decideSubmission(approve(), deps)).ok, true);
  assert.equal(writes[0].review.reviewerId, 42);
  // A reviewerId in the input is not a known field: strict schema.
  assert.deepEqual(
    await mod.decideSubmission(approve({ reviewerId: 1 }), deps),
    {
      ok: false,
      code: "INVALID",
    },
  );
});

test("input: bad shapes are INVALID without opening a transaction", async () => {
  for (const input of [
    null,
    approve({ submissionId: "not-a-uuid" }),
    approve({ studentId: "13" }),
    approve({ studentId: 0 }),
    approve({ expectedSequence: -1 }),
    approve({ decision: "rejected" }),
    approve({ checks: { "guidance-1": "maybe" } }),
    approve({ checks: { "photo-ok": "ok" } }),
    approve({ reasons: ["blurry"] }),
    approve({ staffNote: "x".repeat(2001) }),
    // Over-long message: bounded by the schema itself.
    fix({ feedback: "x".repeat(2001) }),
  ]) {
    assert.deepEqual(
      await decide(input),
      { ok: false, code: "INVALID" },
      JSON.stringify(input),
    );
  }
  assert.deepEqual(events, []);
});

test("approve: review, attempt approved, step completed, task completed, current stage kept; university-application stays locked", async () => {
  const result = await decide(approve({ staffNote: "  looks fine  " }));
  assert.deepEqual(result, { ok: true, reviewId: "review-new", sequence: 1 });
  assert.deepEqual(events, [
    "begin",
    "lock:13",
    `attempt:J:${SUB}`,
    "checklist:C2",
    `chat:${SUB}:null`,
    "notify",
    "commit",
  ]);
  const [w] = writes;
  assert.deepEqual(w.review, {
    sequence: 1,
    paperId: null,
    status: "approved",
    checks: allOk,
    reasons: [],
    feedback: null,
    staffNote: "looks fine",
    reviewerId: REVIEWER,
    notifyStudent: false,
  });
  assert.equal(w.attemptStatus, "approved");
  assert.equal(w.stepStatus, "completed");
  assert.deepEqual(w.tasks, [{ id: "T-passport", status: "completed" }]);
  assert.deepEqual(w.steps, []);
  assert.equal(w.currentStage, null); // kept: an unchanged stage writes nothing (35.5)
});

test("approve: tasks whose prerequisites are now met open, with their steps; current stage moves forward", async () => {
  checklist.tasks[2].status = "completed";
  checklist.steps[2].status = "completed";
  const result = await decide(approve());
  assert.equal(result.ok, true);
  const [w] = writes;
  assert.deepEqual(w.tasks, [
    { id: "T-passport", status: "completed" },
    { id: "T-ua", status: "current" },
  ]);
  assert.deepEqual(w.steps, [{ id: "S-ua", status: "current" }]);
  assert.deepEqual(w.currentStage, { stage: "application", stageKey: null });
});

test("approve: a fix check or a missing check is CHECKS_INCOMPLETE, nothing written", async () => {
  for (const checks of [
    { ...allOk, "guidance-2": "fix" },
    { "guidance-1": "ok", "guidance-2": "ok", "guidance-3": "ok" },
  ]) {
    assert.deepEqual(await decide(approve({ checks })), {
      ok: false,
      code: "CHECKS_INCOMPLETE",
    });
  }
  assert.deepEqual(writes, []);
});

test("approve: a check id beyond the step's guidance is INVALID", async () => {
  attempt = { ...attempt!, checkCount: 3 };
  assert.deepEqual(await decide(approve()), { ok: false, code: "INVALID" });
});

test("fix: attempt and step changes_requested, task current, reasons = fix checks + other, trimmed message, empty note null", async () => {
  const result = await decide(fix({ reasons: ["other", "guidance-1"] }));
  assert.deepEqual(result, { ok: true, reviewId: "review-new", sequence: 1 });
  const [w] = writes;
  assert.deepEqual(w.review, {
    sequence: 1,
    paperId: null,
    status: "changes_requested",
    checks: { ...allOk, "guidance-3": "fix" },
    reasons: ["guidance-3", "other"],
    feedback: "Your passport must be valid for 6 months.",
    staffNote: null,
    reviewerId: REVIEWER,
    notifyStudent: false,
  });
  assert.equal(w.attemptStatus, "changes_requested");
  assert.equal(w.stepStatus, "changes_requested");
  assert.deepEqual(w.tasks, [{ id: "T-passport", status: "current" }]);
  assert.equal(w.currentStage, null);
});

test("fix: other alone is a reason; no fix check and no other is REASON_REQUIRED", async () => {
  assert.equal(
    (await decide(fix({ checks: allOk, reasons: ["other"] }))).ok,
    true,
  );
  assert.deepEqual(await decide(fix({ checks: allOk, reasons: [] })), {
    ok: false,
    code: "REASON_REQUIRED",
  });
});

test("fix: a missing or blank message is FEEDBACK_REQUIRED", async () => {
  for (const feedback of [undefined, "", "   "]) {
    assert.deepEqual(
      await decide(fix({ feedback })),
      { ok: false, code: "FEEDBACK_REQUIRED" },
      String(feedback),
    );
  }
  assert.equal((await decide(fix({ feedback: "x".repeat(2000) }))).ok, true);
});

test("reopen (Request a new copy): approved attempt on a completed step → changes_requested; unlocked tasks stay open; stage never moves back", async () => {
  attempt = {
    ...attempt!,
    status: "approved",
    stepStatus: "completed",
    reviewCount: 1,
  };
  journey = { ...journey!, currentStage: "application" };
  checklist.tasks[1].status = "completed";
  checklist.steps[1].status = "completed";
  checklist.tasks[3].status = "current";
  const result = await decide(fix({ expectedSequence: 1 }));
  assert.deepEqual(result, { ok: true, reviewId: "review-new", sequence: 2 });
  const [w] = writes;
  assert.equal(w.attemptStatus, "changes_requested");
  assert.equal(w.stepStatus, "changes_requested");
  assert.deepEqual(w.tasks, [{ id: "T-passport", status: "current" }]);
  assert.deepEqual(w.steps, []);
  assert.equal(w.currentStage, null);
});

test("reopen: approve on an approved attempt, or a second reopen, is STALE_ATTEMPT", async () => {
  attempt = {
    ...attempt!,
    status: "approved",
    stepStatus: "completed",
    reviewCount: 1,
  };
  assert.deepEqual(await decide(approve({ expectedSequence: 1 })), {
    ok: false,
    code: "STALE_ATTEMPT",
  });
  attempt = {
    ...attempt,
    status: "changes_requested",
    stepStatus: "changes_requested",
    reviewCount: 2,
  };
  assert.deepEqual(await decide(fix({ expectedSequence: 2 })), {
    ok: false,
    code: "STALE_ATTEMPT",
  });
  assert.deepEqual(writes, []);
});

test("decide on a changes_requested attempt (waiting on the student) is STALE_ATTEMPT", async () => {
  attempt = {
    ...attempt!,
    status: "changes_requested",
    stepStatus: "changes_requested",
    reviewCount: 1,
  };
  assert.deepEqual(await decide(approve({ expectedSequence: 1 })), {
    ok: false,
    code: "STALE_ATTEMPT",
  });
});

test("stale: an attempt on an inactive checklist (plan replaced) or not the latest is STALE_ATTEMPT", async () => {
  attempt = { ...attempt!, active: false };
  assert.deepEqual(await decide(approve()), {
    ok: false,
    code: "STALE_ATTEMPT",
  });
  attempt = { ...attempt, active: true, latest: false };
  assert.deepEqual(await decide(approve()), {
    ok: false,
    code: "STALE_ATTEMPT",
  });
  assert.deepEqual(writes, []);
});

test("not found: no active journey, an attempt of another journey or student, or a step that isn't reviewable yet", async () => {
  journey = null;
  assert.deepEqual(await decide(approve()), { ok: false, code: "NOT_FOUND" });
  journey = {
    journeyId: "J",
    activeChecklistId: "C2",
    currentStage: "documents",
    currentStageKey: null,
  };
  const saved = attempt;
  attempt = null;
  assert.deepEqual(await decide(approve()), { ok: false, code: "NOT_FOUND" });
  attempt = { ...saved!, stepKey: "application-form-preview" };
  assert.deepEqual(await decide(approve()), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(writes, []);
});

test("ALREADY_DECIDED: another reviewer decided since the page loaded; says who", async () => {
  attempt = {
    ...attempt!,
    status: "changes_requested",
    stepStatus: "changes_requested",
    reviewCount: 1,
  };
  reviews.set(1, {
    id: "r1",
    sequence: 1,
    reviewerId: 9,
    reviewerName: "Staff Mya",
    status: "changes_requested",
    reviewedAt: "2026-12-02T04:00:00.000Z",
  });
  assert.deepEqual(await decide(approve()), {
    ok: false,
    code: "ALREADY_DECIDED",
    decidedBy: {
      name: "Staff Mya",
      status: "changes_requested",
      reviewedAt: "2026-12-02T04:00:00.000Z",
    },
  });
  // Same reviewer, other decision: still the error.
  assert.equal((await decide(approve(), 9)).ok, false);
  assert.deepEqual(writes, []);
});

test("idempotent retry: the same decision by the same reviewer after a timeout returns the first review, writes nothing", async () => {
  attempt = {
    ...attempt!,
    status: "changes_requested",
    stepStatus: "changes_requested",
    reviewCount: 1,
  };
  reviews.set(1, {
    id: "r1",
    sequence: 1,
    reviewerId: REVIEWER,
    reviewerName: "Staff Su",
    status: "changes_requested",
    reviewedAt: "2026-12-02T04:00:00.000Z",
  });
  assert.deepEqual(await decide(fix()), {
    ok: true,
    reviewId: "r1",
    sequence: 1,
  });
  // Even when the student has since resent (attempt no longer latest).
  attempt = { ...attempt, latest: false };
  assert.deepEqual(await decide(fix()), {
    ok: true,
    reviewId: "r1",
    sequence: 1,
  });
  assert.deepEqual(writes, []);
});

test("expectedSequence ahead of the stored count is STALE_ATTEMPT", async () => {
  assert.deepEqual(await decide(approve({ expectedSequence: 3 })), {
    ok: false,
    code: "STALE_ATTEMPT",
  });
});

test("a failed write rolls the transaction back and rejects", async () => {
  const failing: DecideStore = {
    transact: (fn) =>
      store.transact((tx) =>
        fn({
          ...tx,
          async write() {
            throw new Error("db down");
          },
        }),
      ),
  };
  await assert.rejects(mod.decide(approve(), REVIEWER, failing), /db down/);
  assert.equal(events.at(-1), "rollback");
});

test("form rules: decisionIssue and reasonsOf are the server's rules", () => {
  const ids = ["guidance-1", "guidance-2"];
  assert.equal(
    decisionIssue(
      {
        decision: "approved",
        checks: { "guidance-1": "ok", "guidance-2": "ok" },
        reasons: [],
        feedback: undefined,
      },
      ids,
    ),
    null,
  );
  assert.equal(
    decisionIssue(
      {
        decision: "approved",
        checks: { "guidance-1": "ok" },
        reasons: [],
        feedback: undefined,
      },
      ids,
    ),
    "CHECKS_INCOMPLETE",
  );
  assert.equal(
    decisionIssue(
      {
        decision: "changes_requested",
        checks: { "guidance-2": "fix" },
        reasons: [],
        feedback: "x",
      },
      ids,
    ),
    null,
  );
  assert.deepEqual(
    reasonsOf(
      {
        checks: { "guidance-2": "fix", "guidance-1": "fix" },
        reasons: ["other"],
      },
      ids,
    ),
    ["guidance-1", "guidance-2", "other"],
  );
});

// ---------- 09.0 ----------

test("NOT_REVIEWABLE: an embassy receipt (decide: false) can't be decided; an unknown step is NOT_FOUND", async () => {
  attempt = { ...attempt!, stepKey: "embassy-submit" };
  assert.deepEqual(await decide(approve()), { ok: false, code: "NOT_REVIEWABLE" });
  attempt = { ...attempt!, stepKey: "tuition-receipt" };
  assert.deepEqual(await decide(approve()), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(writes, []);
});

test("35.4: a staff-added upload is decided like any attempt; a staff-added non-upload or paper-scope step is refused", async () => {
  attempt = { ...attempt!, stepKey: "uat35-upload" };
  const ok = await decide(approve());
  assert.ok(ok.ok);
  assert.equal(writes.length, 1);
  attempt = { ...attempt!, stepKey: "uat35-confirm", stepKind: "confirmation", reviewCount: 0 };
  assert.deepEqual(await decide(approve()), { ok: false, code: "NOT_FOUND" });
  attempt = { ...attempt!, stepKey: "uat35-upload", stepKind: "upload", reviewScope: "paper" };
  assert.deepEqual(await decide(approve()), { ok: false, code: "PAPER_SCOPE_MISMATCH" });
  assert.equal(writes.length, 1);
});

test("35.4 (security N1): a paper decision on a staff-added upload is NOT_REVIEWABLE, even on a paper-scope step", async () => {
  const paperInput = {
    studentId: 13, submissionId: SUB, paperId: "00000000-0000-4000-8000-000000000abc", expectedPaperCount: 0,
    intent: "decide", decision: "approved", reasons: [],
  };
  attempt = { ...attempt!, stepKey: "uat35-upload", stepKind: "upload", reviewScope: "paper" };
  assert.deepEqual(await decide(paperInput), { ok: false, code: "NOT_REVIEWABLE" });
  attempt = { ...attempt!, reviewScope: "attempt" };
  assert.deepEqual(await decide(paperInput), { ok: false, code: "NOT_REVIEWABLE" });
  assert.deepEqual(writes, []);
});

const reopened = (stepKey: string) => {
  attempt = { ...attempt!, stepKey, status: "approved", stepStatus: "completed", reviewCount: 1 };
  return fix({ expectedSequence: 1 });
};

test("RECORD_LOCKED: Request a new copy of a writing piece once the application is sent", async () => {
  assert.equal((await decide(reopened("study-plan"))).ok, true);
  writes = [];
  records.add("application-submit|application_sent");
  assert.deepEqual(await decide(reopened("study-plan")), { ok: false, code: "RECORD_LOCKED" });
  assert.deepEqual(await decide(reopened("self-introduction")), { ok: false, code: "RECORD_LOCKED" });
  assert.deepEqual(writes, []);
});

test("LATER_STEP_STARTED: Request a new copy of TB once visa papers has an attempt", async () => {
  assert.equal((await decide(reopened("tb-test"))).ok, true);
  writes = [];
  attemptCounts.set("visa-papers", 1);
  assert.deepEqual(await decide(reopened("tb-test")), { ok: false, code: "LATER_STEP_STARTED" });
  // Approving a submitted TB attempt is not a reopen and is never guarded.
  attempt = { ...attempt!, status: "submitted", stepStatus: "submitted", reviewCount: 0 };
  assert.equal((await decide(approve())).ok, true);
});

// --- chat events (13.3 contract in chat-events.ts) ----------------------------------------------

let posted: [number, unknown][];
/** 27.1: the pushes the decision scheduled after the commit. */
let pushed: StudentPush[];
const pushDeps = (sink: StudentPush[]) => ({
  push: (p: StudentPush) => void sink.push(p),
});
const chatDeps = () => {
  posted = [];
  pushed = [];
  return {
    getStaff: async () => ({ userId: 42 }),
    store,
    postEvent: async (studentId: number, event: unknown) => {
      events.push("post");
      posted.push([studentId, event]);
      return "sent" as const;
    },
    ...pushDeps(pushed),
  };
};
const pushOf = (notificationId: string): StudentPush => ({ studentId: 77, notificationId, actorId: 42 });

test("chat: an approval posts paper_approved after the commit, to the loaded journey's student", async () => {
  const deps = chatDeps();
  assert.deepEqual(await mod.decideSubmission(approve(), deps), { ok: true, reviewId: "review-new", sequence: 1 });
  assert.deepEqual(posted, [
    [77, { kind: "paper_approved", reviewId: "review-new", attemptId: SUB, title: { en: "Passport copy", mm: "" }, version: 2, actorId: 42 }],
  ]);
  assert.deepEqual(events.slice(-2), ["commit", "post"]);
  assert.ok(events.includes(`chat:${SUB}:null`));
});

test("chat: a fix request posts paper_fix_requested", async () => {
  const deps = chatDeps();
  assert.equal((await mod.decideSubmission(fix(), deps)).ok, true);
  assert.deepEqual(posted, [
    [77, { kind: "paper_fix_requested", reviewId: "review-new", attemptId: SUB, title: { en: "Passport copy", mm: "" }, version: 2, actorId: 42 }],
  ]);
});

// 19.3: a replay re-posts the same line (fixed id) with the tick the original stored; Stream drops it
// if the first post landed, and heals it if that post was lost.
test("19.3 chat: a replayed decision re-posts its line once, with the original tick, not the retry's", async () => {
  attempt = { ...attempt!, status: "changes_requested", stepStatus: "changes_requested", reviewCount: 1 };
  reviews.set(1, { id: "r1", sequence: 1, reviewerId: 42, reviewerName: "Staff Su", status: "changes_requested", reviewedAt: "2026-12-02T04:00:00.000Z", notifyStudent: true });
  stored.set("review-r1", "note-r1");
  const deps = chatDeps();
  assert.deepEqual(await mod.decideSubmission(fix({ notifyStudent: false }), deps), { ok: true, reviewId: "r1", sequence: 1 });
  assert.deepEqual(posted, [
    [77, { kind: "paper_fix_requested", reviewId: "r1", attemptId: SUB, title: { en: "Passport copy", mm: "" }, version: 2, actorId: 42 }],
  ]);
  // 27.1: an own replay pushes its stored row again.
  assert.deepEqual(pushed, [pushOf("note-r1")]);
  assert.deepEqual(writes, []);
  assert.deepEqual(notes, []);
});

test("19.3 chat: an unticked original replayed with the tick hands its stored row to the sender (never the retry's tick)", async () => {
  attempt = { ...attempt!, status: "approved", stepStatus: "completed", reviewCount: 1 };
  reviews.set(1, { id: "r1", sequence: 1, reviewerId: 42, reviewerName: "Staff Su", status: "approved", reviewedAt: "2026-12-02T04:00:00.000Z", notifyStudent: false });
  stored.set("review-r1", "note-r1");
  const deps = chatDeps();
  assert.equal((await mod.decideSubmission(approve({ notifyStudent: true }), deps)).ok, true);
  assert.equal(posted.length, 1);
  assert.deepEqual(notes, []);
  // The sender reads the stored row's notified (false here) and sends nothing.
  assert.deepEqual(pushed, [pushOf("note-r1")]);
});

test("19.3 chat: a replay on an attempt no longer active or latest (plan replaced, a newer upload) re-posts nothing", async () => {
  reviews.set(1, { id: "r1", sequence: 1, reviewerId: 42, reviewerName: "Staff Su", status: "approved", reviewedAt: "2026-12-02T04:00:00.000Z", notifyStudent: true });
  const deps = chatDeps();
  for (const over of [{ active: false }, { latest: false }]) {
    attempt = { ...attempt!, status: "approved", stepStatus: "completed", reviewCount: 1, active: true, latest: true, ...over };
    assert.deepEqual(await mod.decideSubmission(approve(), deps), { ok: true, reviewId: "r1", sequence: 1 }, JSON.stringify(over));
  }
  assert.deepEqual(posted, []);
});

test("19.3 chat: another reviewer's decision, or a replay superseded by a later review, posts nothing", async () => {
  attempt = { ...attempt!, status: "changes_requested", stepStatus: "changes_requested", reviewCount: 1 };
  reviews.set(1, { id: "r1", sequence: 1, reviewerId: 43, reviewerName: "Staff Mo", status: "changes_requested", reviewedAt: "2026-12-02T04:00:00.000Z", notifyStudent: true });
  const deps = chatDeps();
  assert.equal((await mod.decideSubmission(fix(), deps)).ok, false);
  // Our own approval, since reopened by Request a new copy (review 2): the old line isn't re-posted.
  attempt = { ...attempt!, reviewCount: 2 };
  reviews.set(1, { id: "r1", sequence: 1, reviewerId: 42, reviewerName: "Staff Su", status: "approved", reviewedAt: "2026-12-02T04:00:00.000Z", notifyStudent: true });
  assert.deepEqual(await mod.decideSubmission(approve(), deps), { ok: true, reviewId: "r1", sequence: 1 });
  assert.deepEqual(posted, []);
});

test("chat: refusals (STALE_ATTEMPT, NOT_REVIEWABLE) and a rolled-back write post nothing", async () => {
  const deps = chatDeps();
  attempt = { ...attempt!, active: false };
  assert.deepEqual(await mod.decideSubmission(approve(), deps), { ok: false, code: "STALE_ATTEMPT" });
  attempt = { ...attempt!, active: true, stepKey: "embassy-submit" };
  assert.deepEqual(await mod.decideSubmission(approve(), deps), { ok: false, code: "NOT_REVIEWABLE" });
  attempt = { ...attempt!, stepKey: "passport-copy:upload" };
  const failing: DecideStore = {
    transact: (fn) => store.transact((tx) => fn({ ...tx, write: async () => { throw new Error("boom"); } })),
  };
  await assert.rejects(mod.decideSubmission(approve(), { ...deps, store: failing }));
  assert.deepEqual(posted, []);
});

// --- chat events, paper scope (B1): only the decision that closes the attempt posts, one line per
// paper from its final review, after the commit -------------------------------------------------

const PA = "8a5c0f1e-1111-4111-8111-111111111111";
const PP = {
  a: "aaaaaaaa-0000-4000-8000-00000000000a",
  b: "aaaaaaaa-0000-4000-8000-00000000000b",
  c: "aaaaaaaa-0000-4000-8000-00000000000c",
};
const TITLES: Record<string, string> = { [PP.a]: "Paper A", [PP.b]: "Paper B", [PP.c]: "Paper C" };

/** 27.1: the paper world's stored-row lookup fails (a replay's push is skipped). */
let failLookup = false;
beforeEach(() => {
  failLookup = false;
});

/** A stateful paper-scope store: each write lands in the attempt's reviews and the paper's own list. */
function paperWorld(stepKey: string, codes: [string, string, string]) {
  const papers = [
    { id: PP.a, code: codes[0], requirement: "required" },
    { id: PP.b, code: codes[1], requirement: "required" },
    { id: PP.c, code: codes[2], requirement: "required" },
  ];
  const state: AttemptState = {
    id: PA, taskId: "T-p", stepId: "S-p", stepKey, stepKind: "upload", status: "submitted", stepStatus: "submitted",
    latest: true, active: true, checkCount: 0, reviewCount: 0, reviewScope: "paper", reasonIds: ["check-1-1"],
  };
  const history: { paperCode: string; status: "approved" | "changes_requested" }[] = [];
  const own = new Map<string, ReviewAt[]>();
  const sent: [number, unknown][] = [];
  const order: string[] = [];
  const pushed: StudentPush[] = [];
  const notes: Parameters<DecideTx["notify"]>[0][] = [];
  const paperStore: DecideStore = {
    async transact(fn) {
      const result = await fn({
        async lockJourney() {
          return { journeyId: "J", activeChecklistId: "C2", currentStage: "documents", currentStageKey: null };
        },
        async attempt() {
          return structuredClone(state);
        },
        async reviewAt() {
          return null;
        },
        async paperStep() {
          return {
            papers,
            attempts: [{
              id: PA, attempt: 1, status: state.status, acknowledgments: [], submittedAt: "2026-12-02T05:00:00Z", submittedBy: 13,
              files: codes.map((paperCode, i) => ({ evidenceFileId: `f-${i}`, sortOrder: i, paperCode, side: null })),
              reviews: structuredClone(history),
            }],
          };
        },
        async paperReviews(_attemptId, paperId) {
          return structuredClone(own.get(paperId) ?? []);
        },
        async checklist() {
          return {
            tasks: [{ id: "T-p", key: "p", stage: "documents", required: true, completion: "children", prerequisites: [], status: "submitted" }],
            steps: [{ id: "S-p", taskId: "T-p", key: stepKey, parentId: null, required: true, completion: "review", prerequisites: [], status: state.stepStatus }],
          };
        },
        ...extras,
        async chatFacts(_attemptId, paperId) {
          return { studentId: 77, version: 1, title: { en: paperId ? TITLES[paperId] : "Legalized papers", mm: "" } };
        },
        async notify(row) {
          notes.push(row);
          return `note-${notes.length}`;
        },
        async notificationId(_attemptId, key) {
          if (failLookup) throw Object.assign(new Error("db down"), { code: "P1001" });
          const i = notes.findIndex((n) => n.dedupeKey === key);
          return i < 0 ? null : `note-${i + 1}`;
        },
        async write(w) {
          const id = `rev-${w.review.sequence}`;
          const code = papers.find((p) => p.id === w.review.paperId)!.code;
          history.push({ paperCode: code, status: w.review.status });
          own.set(w.review.paperId!, [
            ...(own.get(w.review.paperId!) ?? []),
            { id, sequence: w.review.sequence, reviewerId: w.review.reviewerId, reviewerName: "Staff", status: w.review.status, reviewedAt: "2026-12-03T00:00:00.000Z", notifyStudent: w.review.notifyStudent ?? false },
          ]);
          state.reviewCount += 1;
          if (w.attemptStatus) state.status = w.attemptStatus;
          if (w.stepStatus) state.stepStatus = w.stepStatus;
          return id;
        },
      });
      order.push("commit");
      return result;
    },
  };
  const run = (paperId: string, over: Record<string, unknown> = {}, userId = 42) =>
    mod.decideSubmission(
      {
        studentId: 13, submissionId: PA, paperId, expectedPaperCount: own.get(paperId)?.length ?? 0,
        intent: "decide", decision: "approved", reasons: [], ...over,
      },
      {
        getStaff: async () => ({ userId }),
        store: paperStore,
        postEvent: async (studentId: number, event: unknown) => {
          order.push("post");
          sent.push([studentId, event]);
          return "sent" as const;
        },
        ...pushDeps(pushed),
      },
    );
  const fixOf = { decision: "changes_requested", reasons: ["other"], feedback: "Blurry" };
  return { run, sent, order, fixOf, pushed, notes, state };
}
const line = (kind: string, reviewId: string, title: string, actorId = 42) => [
  77,
  { kind, reviewId, attemptId: PA, title: { en: title, mm: "" }, version: 1, actorId },
];

test("chat (paper scope): deciding paper 1 of 3 posts nothing; the closing decision posts each paper's line after the commit", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  assert.equal((await w.run(PP.a)).ok, true);
  assert.deepEqual(w.sent, []);
  assert.equal((await w.run(PP.b, w.fixOf, 43)).ok, true);
  assert.deepEqual(w.sent, []);
  assert.equal((await w.run(PP.c)).ok, true);
  assert.deepEqual(w.sent, [
    line("paper_approved", "rev-1", "Paper A"),
    line("paper_fix_requested", "rev-2", "Paper B", 43),
    line("paper_approved", "rev-3", "Paper C"),
  ]);
  assert.deepEqual(w.order.slice(-4), ["commit", "post", "post", "post"]);
});

test("chat (paper scope): a changed decision before the close posts nothing; the close posts the paper's final review", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  assert.equal((await w.run(PP.a)).ok, true);
  assert.equal((await w.run(PP.a, w.fixOf)).ok, true);
  assert.equal((await w.run(PP.b)).ok, true);
  assert.deepEqual(w.sent, []);
  assert.equal((await w.run(PP.c)).ok, true);
  assert.deepEqual(w.sent, [
    line("paper_fix_requested", "rev-2", "Paper A"),
    line("paper_approved", "rev-3", "Paper B"),
    line("paper_approved", "rev-4", "Paper C"),
  ]);
});

test("chat (paper scope): a reopen after the close posts nothing", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  await w.run(PP.a, w.fixOf);
  await w.run(PP.b);
  assert.equal((await w.run(PP.c)).ok, true);
  assert.equal(w.sent.length, 3);
  assert.equal((await w.run(PP.b, { ...w.fixOf, intent: "reopen" })).ok, true);
  assert.equal(w.sent.length, 3);
});

test("chat (paper scope): a bank-balance close with the issue date posts each paper's line", async () => {
  const w = paperWorld("bank-balance:upload", ["bank-certificate", "bank-statement", "bank-letter"]);
  await w.run(PP.b);
  await w.run(PP.c);
  assert.deepEqual(w.sent, []);
  assert.equal((await w.run(PP.a, { issuedOn: "2026-11-30" })).ok, true);
  assert.deepEqual(w.sent, [
    line("paper_approved", "rev-3", "Paper A"),
    line("paper_approved", "rev-1", "Paper B"),
    line("paper_approved", "rev-2", "Paper C"),
  ]);
});

// 16.1: the journey lock throws for a deactivated student; the decision rolls back, no chat event.
test("16.1: a decision on a deactivated student is STUDENT_DEACTIVATED, nothing written or posted", async () => {
  const { StudentDeactivatedError } = await import("./student-active");
  const closed: DecideStore = {
    transact: (fn) =>
      store.transact((tx) =>
        fn({
          ...tx,
          async lockJourney() {
            throw new StudentDeactivatedError();
          },
        }),
      ),
  };
  const posted: unknown[] = [];
  const before = writes.length;
  assert.deepEqual(
    await mod.decideSubmission(approve(), {
      getStaff: async () => ({ userId: REVIEWER }),
      store: closed,
      postEvent: async (...args) => {
        posted.push(args);
        return "sent" as const;
      },
    }),
    { ok: false, code: "STUDENT_DEACTIVATED" },
  );
  assert.equal(writes.length, before);
  assert.deepEqual(posted, []);
});

// --- 19.1 student rows and push ------------------------------------------------------------------

test("19.1 attempt Approve (ticked): stores the tick, writes one review_approved row in the tx, pushes", async () => {
  const deps = chatDeps();
  assert.equal((await mod.decideSubmission(approve({ notifyStudent: true }), deps)).ok, true);
  assert.equal(writes[0].review.notifyStudent, true);
  assert.deepEqual(notes, [{
    attemptId: SUB, eventCode: "review_approved", actorId: 42, notified: true, dedupeKey: "review-review-new",
    payload: { reviewId: "review-new", title: { en: "Passport copy", mm: "" }, attempt: 2 },
  }]);
  assert.ok(events.indexOf("notify") < events.indexOf("commit"));
  // 27.1: the row this transaction inserted is pushed after the commit; the line stays silent.
  assert.deepEqual(pushed, [pushOf("note-1")]);
});

test("27.1 a ticked decision whose row this call did not insert (key already there) pushes nothing", async () => {
  noteId = null;
  const deps = chatDeps();
  assert.equal((await mod.decideSubmission(approve({ notifyStudent: true }), deps)).ok, true);
  assert.equal(posted.length, 1);
  assert.deepEqual(pushed, []);
});

test("19.1 attempt Fix (unticked by default): review_fix with the reason ids, an unnotified row the sender won't push", async () => {
  const deps = chatDeps();
  assert.equal((await mod.decideSubmission(fix(), deps)).ok, true);
  assert.equal(writes[0].review.notifyStudent, false);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].eventCode, "review_fix");
  assert.equal(notes[0].notified, false);
  assert.deepEqual(notes[0].payload.reasonIds, ["guidance-3"]);
  assert.deepEqual(pushed, [pushOf("note-1")]);
});

test("19.1 a replayed or refused decision writes no row; a bad tickbox is INVALID", async () => {
  attempt = { ...attempt!, status: "changes_requested", stepStatus: "changes_requested", reviewCount: 1 };
  reviews.set(1, { id: "r1", sequence: 1, reviewerId: 42, reviewerName: "Staff Su", status: "changes_requested", reviewedAt: "2026-12-02T04:00:00.000Z" });
  const deps = chatDeps();
  assert.equal((await mod.decideSubmission(fix({ notifyStudent: true }), deps)).ok, true);
  assert.deepEqual(await mod.decideSubmission(fix({ notifyStudent: "yes" }), deps), { ok: false, code: "INVALID" });
  assert.deepEqual(notes, []);
  // 19.3: the replay re-posts its line (no stored tick: no push); the INVALID call posts nothing.
  assert.equal(posted.length, 1);
  assert.deepEqual(pushed, []);
});

test("19.1 paper scope: decisions before the close write no row; the close writes one papers_closed and pushes one line if any paper was ticked", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  await w.run(PP.a, { notifyStudent: true });
  await w.run(PP.b, w.fixOf, 43);
  assert.deepEqual(w.notes, []);
  assert.equal((await w.run(PP.c)).ok, true);
  assert.deepEqual(w.notes, [{
    attemptId: PA, eventCode: "papers_closed", actorId: 42, notified: true, dedupeKey: `attempt-${PA}-close-3`,
    payload: { title: { en: "Legalized papers", mm: "" }, attempt: 1, approved: 2, fix: 1 },
  }]);
  // Three silent lines; 27.1: one push, for the papers_closed row taken in the transaction.
  assert.equal(w.sent.length, 3);
  assert.deepEqual(w.pushed, [pushOf("note-1")]);
});

test("19.1 paper scope: nothing ticked → the row is not notified (the sender won't push it) and every line is silent", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  await w.run(PP.a);
  await w.run(PP.b);
  await w.run(PP.c);
  assert.equal(w.notes.length, 1);
  assert.equal(w.notes[0].notified, false);
  assert.deepEqual(w.pushed, [pushOf("note-1")]);
});

test("19.1 paper scope: a tick changed away before the close doesn't count (the paper's final review decides)", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  await w.run(PP.a, { notifyStudent: true });
  await w.run(PP.a, w.fixOf);
  await w.run(PP.b);
  await w.run(PP.c);
  assert.equal(w.notes[0].notified, false);
});

// 19.3 paper scope: a replay of the closing decision re-posts the close's lines (same ids) with the
// stored ticks; any other replay or refusal posts nothing.
test("19.3 paper scope: a replayed closing decision re-posts each paper's line, pushing as the close did", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  await w.run(PP.a, { notifyStudent: true });
  await w.run(PP.b, w.fixOf, 43);
  await w.run(PP.c);
  const first = structuredClone(w.sent);
  assert.deepEqual(await w.run(PP.c, { expectedPaperCount: 0, notifyStudent: false }), { ok: true, reviewId: "rev-3", sequence: 3 });
  assert.deepEqual(w.sent.slice(3), first);
  // 27.1: the replay pushes the stored papers_closed row again.
  assert.deepEqual(w.pushed, [pushOf("note-1"), pushOf("note-1")]);
  assert.equal(w.notes.length, 1);
});

test("19.3 paper scope: an unticked close replayed with the tick hands the stored, unnotified row to the sender", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  await w.run(PP.a);
  await w.run(PP.b);
  await w.run(PP.c);
  assert.equal((await w.run(PP.c, { expectedPaperCount: 0, notifyStudent: true })).ok, true);
  assert.equal(w.notes.length, 1);
  assert.equal(w.notes[0].notified, false);
  assert.deepEqual(w.pushed, [pushOf("note-1"), pushOf("note-1")]);
});

test("19.3 paper scope: replaying a decision that didn't close, or another reviewer's close, posts nothing", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  await w.run(PP.a, { notifyStudent: true });
  assert.equal((await w.run(PP.a, { expectedPaperCount: 0 })).ok, true);
  assert.deepEqual(w.sent, []);
  await w.run(PP.b);
  await w.run(PP.c);
  assert.equal(w.sent.length, 3);
  // Reviewer 43 retrying with the page's old count: 42 closed it, so it is refused and nothing is re-posted.
  assert.equal((await w.run(PP.c, { expectedPaperCount: 0 }, 43)).ok, false);
  assert.equal(w.sent.length, 3);
  assert.deepEqual(w.pushed, [pushOf("note-1")]);
});

test("19.3 paper scope: a replayed close re-posts nothing once a newer attempt holds the step", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  await w.run(PP.a, { notifyStudent: true });
  await w.run(PP.b);
  await w.run(PP.c);
  w.state.latest = false;
  assert.equal((await w.run(PP.c, { expectedPaperCount: 0 })).ok, true);
  assert.equal(w.sent.length, 3);
  assert.equal(w.pushed.length, 1);
});

test("27.1 a failing stored-row lookup on an attempt replay keeps the replay ok and skips the push", async () => {
  attempt = { ...attempt!, status: "changes_requested", stepStatus: "changes_requested", reviewCount: 1 };
  reviews.set(1, { id: "r1", sequence: 1, reviewerId: 42, reviewerName: "Staff Su", status: "changes_requested", reviewedAt: "2026-12-02T04:00:00.000Z", notifyStudent: true });
  const failing: DecideStore = {
    transact: (fn) =>
      store.transact((tx) => fn({ ...tx, notificationId: async () => Promise.reject(Object.assign(new Error("db down"), { code: "P1001" })) })),
  };
  const deps = { ...chatDeps(), store: failing };
  assert.deepEqual(await mod.decideSubmission(fix(), deps), { ok: true, reviewId: "r1", sequence: 1 });
  assert.equal(posted.length, 1);
  assert.deepEqual(pushed, []);
});

test("27.1 a failing stored-row lookup on a papers-close replay keeps the replay ok and skips the push", async () => {
  const w = paperWorld("legalized-papers:stage-originals", ["your-nrc", "fathers-nrc", "employment-letter"]);
  await w.run(PP.a, { notifyStudent: true });
  await w.run(PP.b);
  await w.run(PP.c);
  failLookup = true;
  assert.deepEqual(await w.run(PP.c, { expectedPaperCount: 0 }), { ok: true, reviewId: "rev-3", sequence: 3 });
  assert.equal(w.sent.length, 6);
  assert.deepEqual(w.pushed, [pushOf("note-1")]);
});

test("28.1 approve while TOPIK and Bank are skipped: University application opens and the stage moves to Application", async () => {
  checklist.tasks[2].status = "completed";
  checklist.steps[2].status = "completed";
  const open = (id: string, key: string) => ({
    id, key, stage: "documents" as const, required: true, completion: "children", prerequisites: needs("plan-confirmed"), status: "current" as const,
  });
  checklist.tasks.push(open("T-topik", "topik"), open("T-bank", "bank-balance"));
  checklist.tasks[3].prerequisites = needs("plan-confirmed", "passport-copy", "photo-x2", "topik", "bank-balance");
  checklist.skipped = ["topik", "bank-balance"];
  assert.equal((await decide(approve())).ok, true);
  const [w] = writes;
  assert.deepEqual(w.tasks, [
    { id: "T-passport", status: "completed" },
    { id: "T-ua", status: "current" },
  ]);
  assert.deepEqual(w.currentStage, { stage: "application", stageKey: null });
});
