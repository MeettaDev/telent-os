// 08.3 paper-scope review: the derived paper status, and decideSubmission with paperId (rules 1–5)
// over a fake transaction. The real SQL is proved in evidence-review-papers.db.test.ts.
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { checkIdSchema, paperDecisionIssue } from "@/features/students/types/review";
import { testEnv } from "./auth-test-utils";
import type { Checklist } from "./checklist-status";
import type {
  AttemptState,
  DecideStore,
  DecideTx,
  DecideWrite,
  LockedJourney,
  PaperStepState,
  ReviewAt,
} from "./evidence-review-actions";
import type { PaperAttempt } from "./plan-confirmation-papers";
import type { VisaFacts } from "./visa-papers";

let actions: typeof import("./evidence-review-actions");
let papers: typeof import("./evidence-review-papers");

before(async () => {
  Object.assign(process.env, testEnv);
  actions = await import("./evidence-review-actions");
  papers = await import("./evidence-review-papers");
});

const A1 = "11111111-1111-4111-8111-111111111111";
const A2 = "22222222-2222-4222-8222-222222222222";
const P = {
  your: "aaaaaaaa-0000-4000-8000-000000000001",
  father: "aaaaaaaa-0000-4000-8000-000000000002",
  employ: "aaaaaaaa-0000-4000-8000-000000000003",
};
const REVIEWER = 7;

const paperAttempt = (
  id: string,
  attempt: number,
  status: PaperAttempt["status"],
  codes: string[],
  reviews: PaperAttempt["reviews"] = [],
): PaperAttempt => ({
  id,
  attempt,
  status,
  acknowledgments: [],
  submittedAt: "2026-12-02T05:00:00Z",
  submittedBy: 13,
  files: codes.map((paperCode, i) => ({
    evidenceFileId: `f-${id}-${i}`,
    sortOrder: i,
    paperCode,
    side: null,
  })),
  reviews,
});

let journey: LockedJourney | null;
let attempt: AttemptState | null;
let paperStep: PaperStepState;
/** Other stage steps' papers and attempts, by step id (paperStep for the rest). */
let otherSteps: Map<string, PaperStepState>;
let own: ReviewAt[];
let checklist: Checklist;
let writes: DecideWrite[];
/** 09.0: the visa derivation's facts (visa-papers only) and Yangon today. */
let visaFacts: VisaFacts | null;
let outcomeKeys: Map<string, string>;
/** N6: issue dates already set on a paper's files, by paper id. */
let filesIssued = new Map<string, string[]>();
const extras: Pick<DecideTx, "outcomes" | "hasRecord" | "attemptCount" | "visaFacts" | "today" | "filesIssuedOn" | "chatFacts" | "notify" | "notificationId"> = {
  // 19.1 student rows and 27.1 pushes: covered in evidence-review-actions.test.ts.
  async notify() {
    return null;
  },
  async notificationId() {
    return null;
  },
  async outcomes() {
    return (key) => outcomeKeys.get(key) ?? null;
  },
  async hasRecord() {
    return false;
  },
  async attemptCount() {
    return 0;
  },
  async visaFacts() {
    if (!visaFacts) throw new Error("visa-papers only");
    return structuredClone(visaFacts);
  },
  today: () => "2026-12-03",
  async filesIssuedOn(_attemptId, paperId) {
    return filesIssued.get(paperId) ?? [];
  },
  async chatFacts() {
    return { studentId: 13, version: 1, title: { en: "Paper", mm: "" } };
  },
};

const store: DecideStore = {
  async transact(fn) {
    return fn({
      async lockJourney() {
        return journey;
      },
      async attempt() {
        return attempt;
      },
      async reviewAt() {
        return null;
      },
      async paperStep(id) {
        const other = otherSteps.get(id) ?? { papers: paperStep.papers, attempts: [] };
        return structuredClone(id === attempt?.stepId ? paperStep : other);
      },
      async paperReviews() {
        return own;
      },
      async checklist() {
        return structuredClone(checklist);
      },
      ...extras,
      async write(w) {
        writes.push(w);
        return "review-new";
      },
    });
  },
};

const step = (
  id: string,
  key: string,
  status: Checklist["steps"][number]["status"],
  prerequisites: { key: string }[] = [],
) => ({
  id,
  taskId: "T-legal",
  key,
  parentId: null,
  required: true,
  completion: "review",
  prerequisites,
  status,
});

beforeEach(() => {
  otherSteps = new Map();
  visaFacts = null;
  outcomeKeys = new Map();
  journey = {
    journeyId: "J",
    activeChecklistId: "C2",
    currentStage: "documents",
    currentStageKey: null,
  };
  attempt = {
    id: A1,
    taskId: "T-legal",
    stepId: "S-orig",
    stepKey: "legalized-papers:stage-originals",
    stepKind: "upload",
    status: "submitted",
    stepStatus: "submitted",
    latest: true,
    active: true,
    checkCount: 0,
    reviewCount: 0,
    reviewScope: "paper",
    reasonIds: ["check-1-1", "check-1-2", "check-1-3"],
  };
  paperStep = {
    papers: [
      { id: P.your, code: "your-nrc", requirement: "required" },
      { id: P.father, code: "fathers-nrc", requirement: "required" },
      { id: P.employ, code: "employment-letter", requirement: "optional" },
    ],
    attempts: [
      paperAttempt(A1, 1, "submitted", [
        "your-nrc",
        "fathers-nrc",
        "employment-letter",
      ]),
    ],
  };
  own = [];
  writes = [];
  checklist = {
    tasks: [
      {
        id: "T-legal",
        key: "legalized-papers",
        stage: "documents",
        required: true,
        completion: "children",
        prerequisites: [],
        status: "submitted",
      },
    ],
    steps: [
      step("S-orig", "legalized-papers:stage-originals", "submitted"),
      step("S-notary", "legalized-papers:stage-notary", "locked", [
        { key: "legalized-papers:stage-originals" },
      ]),
    ],
  };
});

const input = (over: Record<string, unknown> = {}) => ({
  studentId: 13,
  submissionId: A1,
  paperId: P.your,
  expectedPaperCount: 0,
  intent: "decide",
  decision: "approved",
  reasons: [],
  ...over,
});
const reopenInput = (over: Record<string, unknown> = {}) =>
  fixInput({ intent: "reopen", expectedPaperCount: 1, ...over });
const fixInput = (over: Record<string, unknown> = {}) =>
  input({
    decision: "changes_requested",
    reasons: ["check-1-2"],
    feedback: "  Licence number unreadable ",
    staffNote: " checked twice ",
    ...over,
  });
const decide = (raw: unknown, reviewerId = REVIEWER) =>
  actions.decide(raw, reviewerId, store);
/** Adds a decision already stored on attempt `id` (as PAPER_ATTEMPTS would read it back). */
const decided = (
  id: string,
  paperCode: string,
  status: "approved" | "changes_requested",
) => paperStep.attempts.find((a) => a.id === id)!.reviews.push({ paperCode, status });

// ---------- derived status ----------

test("derive: To do, Checking in the open attempt, latest review wins across attempts in order", () => {
  const history: {
    attempt: number;
    status: "submitted" | "changes_requested" | "approved";
    papers: string[];
    reviews: { paperCode: string; status: "approved" | "changes_requested" }[];
  }[] = [
    { attempt: 2, status: "submitted", papers: ["fathers-nrc"], reviews: [] },
    {
      attempt: 1,
      status: "changes_requested",
      papers: ["your-nrc", "fathers-nrc"],
      reviews: [
        { paperCode: "your-nrc", status: "approved" },
        { paperCode: "fathers-nrc", status: "changes_requested" },
      ],
    },
  ];
  assert.equal(papers.paperStatusOf("your-nrc", history), "approved");
  assert.equal(papers.paperStatusOf("fathers-nrc", history), "checking");
  assert.equal(papers.paperStatusOf("birth-certificate", history), "to_do");
  // A reopen on attempt 1 later than its approval.
  history[1].reviews.push({ paperCode: "your-nrc", status: "changes_requested" });
  assert.equal(papers.paperStatusOf("your-nrc", history), "changes_requested");
  // A decision on the open attempt shows to staff.
  history[0].reviews.push({ paperCode: "fathers-nrc", status: "approved" });
  assert.equal(papers.paperStatusOf("fathers-nrc", history), "approved");
});

// ---------- input and scope ----------

test("paper input: bad shapes are INVALID; a reason the stage doesn't have is INVALID", async () => {
  assert.deepEqual(await decide(input({ paperId: "nope" })), { ok: false, code: "INVALID" });
  assert.deepEqual(await decide(input({ checks: {} })), { ok: false, code: "INVALID" });
  assert.deepEqual(await decide(fixInput({ reasons: ["check-9-9"] })), {
    ok: false,
    code: "INVALID",
  });
  assert.deepEqual(writes, []);
});

test("39.1 (L8): a paper with its own What we check takes only those reasons; one without keeps the stage's", async () => {
  paperStep.papers[0] = {
    ...paperStep.papers[0],
    config: { preparationChecks: [{ id: "check-1", label: { en: "Stamp", mm: "" } }] },
  };
  // The stage's reason is refused on this paper; its own is accepted.
  assert.deepEqual(await decide(fixInput({ reasons: ["check-1-2"] })), { ok: false, code: "INVALID" });
  assert.deepEqual(await decide(fixInput({ reasons: ["check-1", "other"] })), { ok: true, reviewId: "review-new", sequence: 1 });
  assert.deepEqual(writes[0].review.reasons, ["check-1", "other"]);
  // An empty list counts as none: the stage's list applies.
  paperStep.papers[0] = { ...paperStep.papers[0], config: { preparationChecks: [] } };
  assert.deepEqual(await decide(fixInput({ reasons: ["check-1"] })), { ok: false, code: "INVALID" });
  assert.deepEqual((await decide(fixInput())).ok, true);
});

test("39.1 (L8, fail closed): a paper whose copied What we check can't be read refuses every decision (INVALID), never the stage's list", async () => {
  for (const preparationChecks of [[{ id: 5 }], "check-1", [{ label: "x" }]]) {
    paperStep.papers[0] = { ...paperStep.papers[0], config: { preparationChecks } };
    assert.deepEqual(await decide(fixInput()), { ok: false, code: "INVALID" }, JSON.stringify(preparationChecks));
    assert.deepEqual(await decide(input()), { ok: false, code: "INVALID" });
  }
  assert.deepEqual(writes, []);
});

test("39.1 checkIdSchema: check-<n> for n 1..999, as paperCheckSchema", () => {
  for (const ok of ["check-1", "check-99", "check-999", "guidance-1", "guidance-20"])
    assert.equal(checkIdSchema.safeParse(ok).success, true, ok);
  for (const bad of ["check-0", "check-1000", "check-01", "check-1-1"])
    assert.equal(checkIdSchema.safeParse(bad).success, false, bad);
});

test("PAPER_SCOPE_MISMATCH: paperId on an attempt-scope step, or none on a paper step", async () => {
  attempt = { ...attempt!, reviewScope: "attempt", stepKey: "photo-x2:upload", checkCount: 4 };
  assert.deepEqual(await decide(input()), { ok: false, code: "PAPER_SCOPE_MISMATCH" });
  attempt = { ...attempt, reviewScope: "paper", stepKey: "legalized-papers:stage-originals" };
  assert.deepEqual(
    await decide({
      studentId: 13,
      submissionId: A1,
      expectedSequence: 0,
      decision: "approved",
      checks: {},
      reasons: [],
    }),
    { ok: false, code: "PAPER_SCOPE_MISMATCH" },
  );
  assert.deepEqual(writes, []);
});

test("PAPER_NOT_IN_ATTEMPT: a paper of the step that this attempt doesn't hold, or another step's paper", async () => {
  paperStep.attempts[0] = paperAttempt(A1, 1, "submitted", ["your-nrc"]);
  assert.deepEqual(await decide(input({ paperId: P.father })), {
    ok: false,
    code: "PAPER_NOT_IN_ATTEMPT",
  });
  assert.deepEqual(
    await decide(input({ paperId: "bbbbbbbb-0000-4000-8000-000000000009" })),
    { ok: false, code: "PAPER_NOT_IN_ATTEMPT" },
  );
  assert.deepEqual(writes, []);
});

// ---------- rule 1: open attempt ----------

test("rule 1: deciding one paper of an open attempt writes only the review (paper id, sequence, trimmed text)", async () => {
  const result = await decide(fixInput());
  assert.deepEqual(result, { ok: true, reviewId: "review-new", sequence: 1 });
  assert.equal(writes.length, 1);
  const w = writes[0];
  assert.deepEqual(w.review, {
    sequence: 1,
    paperId: P.your,
    status: "changes_requested",
    checks: {},
    reasons: ["check-1-2"],
    feedback: "Licence number unreadable",
    staffNote: "checked twice",
    reviewerId: REVIEWER,
    notifyStudent: false,
  });
  assert.equal(w.attemptStatus, null);
  assert.equal(w.stepStatus, null);
  assert.deepEqual(w.tasks, []);
  assert.deepEqual(w.steps, []);
  assert.equal(w.currentStage, null);
});

test("rule 1: approve stores no reasons or message; a decided paper can change again before close", async () => {
  await decide(input({ reasons: ["check-1-1"], feedback: "ignored" }));
  assert.deepEqual(writes[0].review.reasons, []);
  assert.equal(writes[0].review.feedback, null);
  decided(A1, "your-nrc", "approved");
  attempt = { ...attempt!, reviewCount: 1 };
  own = [{ id: "r1", sequence: 1, reviewerId: REVIEWER, reviewerName: "Su", status: "approved", reviewedAt: "2026-12-02T05:01:00.000Z" }];
  const again = await decide(fixInput({ expectedPaperCount: 1 }));
  assert.deepEqual(again, { ok: true, reviewId: "review-new", sequence: 2 });
  assert.equal(writes[1].attemptStatus, null);
});

// ---------- rule 2: close ----------

test("rule 2: the last decision closes: all approved → attempt approved, step completed, next stage opens", async () => {
  decided(A1, "your-nrc", "approved");
  decided(A1, "employment-letter", "approved");
  attempt = { ...attempt!, reviewCount: 2 };
  const result = await decide(input({ paperId: P.father }));
  assert.deepEqual(result, { ok: true, reviewId: "review-new", sequence: 3 });
  const w = writes[0];
  assert.equal(w.attemptStatus, "approved");
  assert.equal(w.stepStatus, "completed");
  assert.deepEqual(w.steps, [{ id: "S-notary", status: "current" }]);
  assert.equal(w.currentStage, null); // kept: an unchanged stage writes nothing (35.5)
});

test("rule 2: a Fix on a required paper closes as changes_requested; task current; nothing unlocks", async () => {
  decided(A1, "your-nrc", "approved");
  decided(A1, "employment-letter", "approved");
  attempt = { ...attempt!, reviewCount: 2 };
  await decide(fixInput({ paperId: P.father }));
  const w = writes[0];
  assert.equal(w.attemptStatus, "changes_requested");
  assert.equal(w.stepStatus, "changes_requested");
  assert.deepEqual(w.tasks, [{ id: "T-legal", status: "current" }]);
  assert.deepEqual(w.steps, []);
  assert.equal(w.currentStage, null);
});

test("rule 2: a flagged optional paper doesn't block: attempt changes_requested, step completed", async () => {
  decided(A1, "your-nrc", "approved");
  decided(A1, "fathers-nrc", "approved");
  attempt = { ...attempt!, reviewCount: 2 };
  await decide(fixInput({ paperId: P.employ }));
  assert.equal(writes[0].attemptStatus, "changes_requested");
  assert.equal(writes[0].stepStatus, "completed");
});

test("rule 2: attempt 2 with the one fixed paper approved completes the step over attempt 1's approvals", async () => {
  paperStep.attempts = [
    paperAttempt(A1, 1, "changes_requested", ["your-nrc", "fathers-nrc"], [
      { paperCode: "your-nrc", status: "approved" },
      { paperCode: "fathers-nrc", status: "changes_requested" },
    ]),
    paperAttempt(A2, 2, "submitted", ["fathers-nrc"]),
  ];
  attempt = { ...attempt!, id: A2 };
  await decide(input({ submissionId: A2, paperId: P.father }));
  assert.equal(writes[0].attemptStatus, "approved");
  assert.equal(writes[0].stepStatus, "completed");
});

test("rule 2 (08.4 stage rule): a required paper never sent (To do) keeps the step current", async () => {
  paperStep.papers.push({
    id: "aaaaaaaa-0000-4000-8000-000000000004",
    code: "birth-certificate",
    requirement: "required",
  });
  decided(A1, "your-nrc", "approved");
  decided(A1, "employment-letter", "approved");
  attempt = { ...attempt!, reviewCount: 2 };
  await decide(input({ paperId: P.father }));
  assert.equal(writes[0].attemptStatus, "approved");
  assert.equal(writes[0].stepStatus, "current");
});

// ---------- rule 3: reopen ----------

const closedAttempt1 = (status: PaperAttempt["status"], stepStatus: AttemptState["stepStatus"]) => {
  paperStep.attempts = [
    paperAttempt(A1, 1, status, ["your-nrc", "fathers-nrc"], [
      { paperCode: "your-nrc", status: "approved" },
      { paperCode: "fathers-nrc", status: status === "approved" ? "approved" : "changes_requested" },
    ]),
  ];
  attempt = { ...attempt!, status, stepStatus, reviewCount: 2 };
  checklist.steps[0].status = stepStatus;
  own = [{ id: "r1", sequence: 1, reviewerId: REVIEWER, reviewerName: "Su", status: "approved", reviewedAt: "2026-12-02T05:01:00.000Z" }];
};

test("rule 3: reopen on a closed changes_requested attempt: one review, no status change", async () => {
  closedAttempt1("changes_requested", "changes_requested");
  const result = await decide(reopenInput());
  assert.deepEqual(result, { ok: true, reviewId: "review-new", sequence: 3 });
  assert.equal(writes[0].attemptStatus, null);
  assert.equal(writes[0].stepStatus, null);
});

test("rule 3: reopen on a closed approved attempt with no open attempt: attempt and step changes_requested", async () => {
  // A carried step that started by the 05.1 rule (current) over an approved attempt.
  closedAttempt1("approved", "current");
  await decide(reopenInput());
  assert.equal(writes[0].attemptStatus, "changes_requested");
  assert.equal(writes[0].stepStatus, "changes_requested");
  // Already changes_requested: only the attempt moves.
  writes = [];
  closedAttempt1("approved", "changes_requested");
  await decide(reopenInput());
  assert.equal(writes[0].attemptStatus, "changes_requested");
  assert.equal(writes[0].stepStatus, null);
});

test("rule 3 (08.4): reopen of an approved paper while another paper's attempt is open: attempt and step changes_requested", async () => {
  closedAttempt1("approved", "submitted");
  paperStep.attempts.push(paperAttempt(A2, 2, "submitted", ["employment-letter"]));
  const result = await decide(reopenInput());
  assert.deepEqual(result, { ok: true, reviewId: "review-new", sequence: 3 });
  assert.equal(writes[0].review.status, "changes_requested");
  assert.equal(writes[0].attemptStatus, "changes_requested");
  assert.equal(writes[0].stepStatus, "changes_requested");
});

test("rule 3 (08.3, not Legalized): reopen while another attempt is open is the review only", async () => {
  closedAttempt1("approved", "submitted");
  attempt = { ...attempt!, stepKey: "bank-balance:upload" };
  paperStep.attempts.push(paperAttempt(A2, 2, "submitted", ["employment-letter"]));
  assert.equal((await decide(reopenInput())).ok, true);
  assert.equal(writes[0].attemptStatus, null);
  assert.equal(writes[0].stepStatus, null);
});

test("rule 3: then closing the newer attempt can't complete the stage over the reopened paper", async () => {
  closedAttempt1("approved", "submitted");
  decided(A1, "your-nrc", "changes_requested"); // the reopen above, read back (attempt 1 stays approved)
  paperStep.attempts.push(paperAttempt(A2, 2, "submitted", ["employment-letter"]));
  attempt = { ...attempt!, id: A2, status: "submitted", reviewCount: 0 };
  own = [];
  await decide(input({ submissionId: A2, paperId: P.employ }));
  assert.equal(writes[0].attemptStatus, "approved");
  assert.equal(writes[0].stepStatus, "changes_requested");
});

test("rule 3: STAGE_COMPLETED after the stage completed; approving a closed paper or reopening a fixed one is STALE_ATTEMPT", async () => {
  closedAttempt1("approved", "completed");
  assert.deepEqual(await decide(reopenInput()), {
    ok: false,
    code: "STAGE_COMPLETED",
  });
  closedAttempt1("changes_requested", "changes_requested");
  assert.deepEqual(await decide(input({ expectedPaperCount: 1 })), {
    ok: false,
    code: "STALE_ATTEMPT",
  });
  own = [{ ...own[0], status: "changes_requested" }];
  assert.deepEqual(
    await decide(reopenInput({ paperId: P.father })),
    { ok: false, code: "STALE_ATTEMPT" },
  );
  assert.deepEqual(writes, []);
});

test("rule 3 (08.4): reopen of a paper in an open attempt is PAPER_CHECKING", async () => {
  closedAttempt1("changes_requested", "submitted");
  paperStep.attempts.push(paperAttempt(A2, 2, "submitted", ["your-nrc"]));
  assert.deepEqual(await decide(reopenInput()), {
    ok: false,
    code: "PAPER_CHECKING",
  });
  assert.deepEqual(await decide(reopenInput({ submissionId: A2, expectedPaperCount: 0 })), {
    ok: false,
    code: "PAPER_CHECKING",
  });
  assert.deepEqual(writes, []);
});

test("rule 3 (08.3, not Legalized): an older attempt when a newer one holds the paper is STALE_ATTEMPT", async () => {
  closedAttempt1("changes_requested", "submitted");
  attempt = { ...attempt!, stepKey: "bank-balance:upload" };
  paperStep.attempts.push(paperAttempt(A2, 2, "submitted", ["your-nrc"]));
  assert.deepEqual(await decide(reopenInput()), {
    ok: false,
    code: "STALE_ATTEMPT",
  });
});

// ---------- 08.4: one paper per attempt, several open on one stage ----------

/** Originals with one open one-paper attempt per code (A1 your-nrc, A2 fathers-nrc). */
const twoOpen = () => {
  paperStep.attempts = [
    paperAttempt(A1, 1, "submitted", ["your-nrc"]),
    paperAttempt(A2, 2, "submitted", ["fathers-nrc"]),
  ];
};

test("08.4: approving one of two open papers closes only its attempt; the stage stays submitted", async () => {
  twoOpen();
  await decide(input());
  assert.equal(writes[0].attemptStatus, "approved");
  assert.equal(writes[0].stepStatus, null);
  assert.deepEqual(writes[0].steps, []);
});

test("08.4: a Fix while another paper is open makes the stage changes_requested at once", async () => {
  twoOpen();
  await decide(fixInput());
  assert.equal(writes[0].attemptStatus, "changes_requested");
  assert.equal(writes[0].stepStatus, "changes_requested");
});

test("08.4: approving the last open required paper with every required Approved completes the stage, Notary opens", async () => {
  paperStep.attempts = [
    paperAttempt(A1, 1, "approved", ["your-nrc"], [{ paperCode: "your-nrc", status: "approved" }]),
    paperAttempt(A2, 2, "submitted", ["fathers-nrc"]),
  ];
  attempt = { ...attempt!, id: A2 };
  await decide(input({ submissionId: A2, paperId: P.father }));
  assert.equal(writes[0].attemptStatus, "approved");
  assert.equal(writes[0].stepStatus, "completed");
  assert.deepEqual(writes[0].steps, [{ id: "S-notary", status: "current" }]);
});

test("08.4: an optional paper still Checking keeps the stage from completing", async () => {
  paperStep.attempts = [
    paperAttempt(A1, 1, "approved", ["your-nrc"], [{ paperCode: "your-nrc", status: "approved" }]),
    paperAttempt(A2, 2, "submitted", ["fathers-nrc"]),
    paperAttempt("33333333-3333-4333-8333-333333333333", 3, "submitted", ["employment-letter"]),
  ];
  attempt = { ...attempt!, id: A2 };
  await decide(input({ submissionId: A2, paperId: P.father }));
  assert.equal(writes[0].attemptStatus, "approved");
  assert.equal(writes[0].stepStatus, null);
});

test("08.4: a Fix on a one-paper attempt closes it; switching it to Approve is STALE_ATTEMPT", async () => {
  twoOpen();
  await decide(fixInput());
  paperStep.attempts[0].status = "changes_requested";
  decided(A1, "your-nrc", "changes_requested");
  attempt = { ...attempt!, status: "changes_requested", stepStatus: "changes_requested", reviewCount: 1 };
  own = [{ id: "r1", sequence: 1, reviewerId: REVIEWER, reviewerName: "Su", status: "changes_requested", reviewedAt: "2026-12-02T05:01:00.000Z" }];
  assert.deepEqual(await decide(input({ expectedPaperCount: 1 })), { ok: false, code: "STALE_ATTEMPT" });
  assert.equal(writes.length, 1);
});

test("08.4: a decision on a completed or locked stage never moves the step", async () => {
  twoOpen();
  attempt = { ...attempt!, stepStatus: "completed" };
  await decide(fixInput());
  assert.equal(writes[0].attemptStatus, "changes_requested");
  assert.equal(writes[0].stepStatus, null);
  writes = [];
  attempt = { ...attempt, stepStatus: "locked" };
  await decide(fixInput());
  assert.equal(writes[0].stepStatus, null);
});

test("08.4: reopen of a one-paper approved attempt while another paper is open: attempt and stage changes_requested", async () => {
  paperStep.attempts = [
    paperAttempt(A1, 1, "approved", ["your-nrc"], [{ paperCode: "your-nrc", status: "approved" }]),
    paperAttempt(A2, 2, "submitted", ["fathers-nrc"]),
  ];
  attempt = { ...attempt!, status: "approved", stepStatus: "submitted", reviewCount: 1 };
  own = [{ id: "r1", sequence: 1, reviewerId: REVIEWER, reviewerName: "Su", status: "approved", reviewedAt: "2026-12-02T05:01:00.000Z" }];
  await decide(reopenInput());
  assert.equal(writes[0].attemptStatus, "changes_requested");
  assert.equal(writes[0].stepStatus, "changes_requested");
});

test("08.4: a Legalized stage that unlocks takes the stage rule over its carried papers", async () => {
  // Notary was carried locked with your-nrc flagged and fathers-nrc approved.
  otherSteps.set("S-notary", {
    papers: paperStep.papers,
    attempts: [
      paperAttempt(A2, 1, "changes_requested", ["your-nrc", "fathers-nrc"], [
        { paperCode: "your-nrc", status: "changes_requested" },
        { paperCode: "fathers-nrc", status: "approved" },
      ]),
    ],
  });
  decided(A1, "your-nrc", "approved");
  decided(A1, "employment-letter", "approved");
  attempt = { ...attempt!, reviewCount: 2 };
  await decide(input({ paperId: P.father }));
  assert.equal(writes[0].stepStatus, "completed");
  assert.deepEqual(writes[0].steps, [{ id: "S-notary", status: "changes_requested" }]);
});

test("08.4: an unlocked stage whose carried papers are all Approved completes and opens the next one", async () => {
  checklist.steps.push(
    step("S-mofa", "legalized-papers:stage-mofa", "locked", [{ key: "legalized-papers:stage-notary" }]),
  );
  otherSteps.set("S-notary", {
    papers: paperStep.papers,
    attempts: [
      paperAttempt(A2, 1, "approved", ["your-nrc", "fathers-nrc"], [
        { paperCode: "your-nrc", status: "approved" },
        { paperCode: "fathers-nrc", status: "approved" },
      ]),
    ],
  });
  otherSteps.set("S-mofa", { papers: paperStep.papers, attempts: [] });
  decided(A1, "your-nrc", "approved");
  decided(A1, "employment-letter", "approved");
  attempt = { ...attempt!, reviewCount: 2 };
  await decide(input({ paperId: P.father }));
  assert.deepEqual(writes[0].steps, [
    { id: "S-notary", status: "completed" },
    { id: "S-mofa", status: "current" },
  ]);
});

// ---------- concurrency, retries, stale ----------

test("ALREADY_DECIDED per paper: another reviewer decided it since the page loaded; says who", async () => {
  own = [{ id: "r1", sequence: 1, reviewerId: 9, reviewerName: "Staff Su", status: "approved", reviewedAt: "2026-12-02T05:01:00.000Z" }];
  attempt = { ...attempt!, reviewCount: 1 };
  assert.deepEqual(await decide(fixInput()), {
    ok: false,
    code: "ALREADY_DECIDED",
    decidedBy: { name: "Staff Su", status: "approved", reviewedAt: "2026-12-02T05:01:00.000Z" },
  });
  assert.deepEqual(writes, []);
});

test("idempotent retry: the same decision by the same reviewer returns the first review", async () => {
  own = [{ id: "r1", sequence: 4, reviewerId: REVIEWER, reviewerName: "Su", status: "approved", reviewedAt: "2026-12-02T05:01:00.000Z" }];
  attempt = { ...attempt!, reviewCount: 4 };
  assert.deepEqual(await decide(input()), { ok: true, reviewId: "r1", sequence: 4 });
  assert.deepEqual(writes, []);
});

test("STALE_ATTEMPT: plan replaced (attempt off the active checklist); expectedPaperCount ahead of the store", async () => {
  attempt = { ...attempt!, active: false };
  assert.deepEqual(await decide(input()), { ok: false, code: "STALE_ATTEMPT" });
  attempt = { ...attempt, active: true };
  assert.deepEqual(await decide(input({ expectedPaperCount: 2 })), {
    ok: false,
    code: "STALE_ATTEMPT",
  });
  assert.deepEqual(writes, []);
});

test("form rules: paperDecisionIssue is the server's rule", () => {
  const ids = ["check-1-1"];
  assert.equal(paperDecisionIssue({ decision: "approved", reasons: [] }, ids), null);
  assert.equal(paperDecisionIssue({ decision: "changes_requested", reasons: [], feedback: "x" }, ids), "REASON_REQUIRED");
  assert.equal(paperDecisionIssue({ decision: "changes_requested", reasons: ["other"] }, ids), "FEEDBACK_REQUIRED");
  assert.equal(paperDecisionIssue({ decision: "changes_requested", reasons: ["other"], feedback: "x".repeat(2001) }, ids), "FEEDBACK_REQUIRED");
  assert.equal(paperDecisionIssue({ decision: "changes_requested", reasons: ["check-1-1"], feedback: "x" }, ids), null);
  assert.equal(paperDecisionIssue({ decision: "approved", reasons: ["check-2-1"] }, ids), "INVALID");
});

// ---------- intent, carried attempts, two reopens ----------

test("intent: A opens Fix on a decided paper, B closes the attempt with the last paper, A's Fix is STALE_ATTEMPT (not a silent reopen)", async () => {
  // Paper 3 (employment) was approved; A's page has it with expectedPaperCount 1.
  decided(A1, "employment-letter", "approved");
  decided(A1, "your-nrc", "approved");
  attempt = { ...attempt!, reviewCount: 2 };
  // B decides the last paper: the attempt closes.
  const closing = await decide(input({ paperId: P.father }), 9);
  assert.equal(closing.ok, true);
  assert.equal(writes[0].attemptStatus, "approved");
  // The store now reads the attempt closed.
  decided(A1, "fathers-nrc", "approved");
  paperStep.attempts[0].status = "approved";
  attempt = { ...attempt, status: "approved", stepStatus: "completed", reviewCount: 3 };
  own = [{ id: "r-e", sequence: 1, reviewerId: REVIEWER, reviewerName: "Su", status: "approved", reviewedAt: "2026-12-02T05:01:00.000Z" }];
  assert.deepEqual(
    await decide(fixInput({ paperId: P.employ, expectedPaperCount: 1 })),
    { ok: false, code: "STALE_ATTEMPT" },
  );
  assert.equal(writes.length, 1);
});

test("intent: reopen on an open attempt is PAPER_CHECKING, reopen with Approve STALE_ATTEMPT; a missing intent is INVALID", async () => {
  decided(A1, "your-nrc", "approved");
  own = [{ id: "r1", sequence: 1, reviewerId: REVIEWER, reviewerName: "Su", status: "approved", reviewedAt: "2026-12-02T05:01:00.000Z" }];
  assert.deepEqual(await decide(reopenInput()), { ok: false, code: "PAPER_CHECKING" });
  closedAttempt1("changes_requested", "changes_requested");
  assert.deepEqual(
    await decide(reopenInput({ decision: "approved" })),
    { ok: false, code: "STALE_ATTEMPT" },
  );
  assert.deepEqual(await decide(input({ intent: undefined })), { ok: false, code: "INVALID" });
  assert.deepEqual(writes, []);
});

test("carried submitted attempt: expectedPaperCount counts its own reviews only; the close counts carried decisions", async () => {
  // Attempt 1 carried from the old checklist: your-nrc decided there (read through carried_from_id).
  paperStep.attempts[0] = paperAttempt(A1, 1, "submitted", ["your-nrc", "fathers-nrc"], [
    { paperCode: "your-nrc", status: "approved" },
  ]);
  attempt = { ...attempt!, reviewCount: 0 };
  own = [];
  // Changing the carried decision: own count 0.
  const change = await decide(input({ expectedPaperCount: 0 }));
  assert.deepEqual(change, { ok: true, reviewId: "review-new", sequence: 1 });
  assert.equal(writes[0].attemptStatus, null, "fathers-nrc is still undecided");
  // Deciding the only undecided paper closes it, counting the carried approval.
  writes = [];
  await decide(input({ paperId: P.father }));
  assert.equal(writes[0].attemptStatus, "approved");
  assert.equal(writes[0].stepStatus, "completed");
});

test("two reopens of one paper on a closed attempt by different staff: the second is ALREADY_DECIDED", async () => {
  closedAttempt1("changes_requested", "changes_requested");
  assert.equal((await decide(reopenInput())).ok, true);
  // Staff B's page still has expectedPaperCount 1; the store now holds A's reopen.
  own = [
    ...own,
    { id: "r-reopen", sequence: 3, reviewerId: REVIEWER, reviewerName: "Staff Su", status: "changes_requested", reviewedAt: "2026-12-02T06:00:00.000Z" },
  ];
  assert.deepEqual(await decide(reopenInput(), 9), {
    ok: false,
    code: "ALREADY_DECIDED",
    decidedBy: { name: "Staff Su", status: "changes_requested", reviewedAt: "2026-12-02T06:00:00.000Z" },
  });
  // A's own retry succeeds with the same review.
  assert.deepEqual(await decide(reopenInput()), { ok: true, reviewId: "r-reopen", sequence: 3 });
  assert.equal(writes.length, 1);
});

// ---------- 09.0: issue date, bank certificate step, visa reuse close ----------

const BANK = {
  cert: "bbbbbbbb-0000-4000-8000-000000000001",
  statement: "bbbbbbbb-0000-4000-8000-000000000002",
};
function bankBalance() {
  attempt = { ...attempt!, taskId: "T-bank", stepId: "S-up", stepKey: "bank-balance:upload", reasonIds: ["check-1-1"] };
  paperStep = {
    papers: [
      { id: BANK.cert, code: "bank-certificate", requirement: "required" },
      { id: BANK.statement, code: "bank-statement", requirement: "required" },
    ],
    attempts: [paperAttempt(A1, 1, "submitted", ["bank-certificate", "bank-statement"])],
  };
  const bankStep = (id: string, key: string, status: Checklist["steps"][number]["status"], prerequisites: { key: string }[] = []) => ({
    ...step(id, key, status, prerequisites),
    taskId: "T-bank",
  });
  checklist = {
    tasks: [{ id: "T-bank", key: "bank-balance", stage: "documents", required: true, completion: "children", prerequisites: [], status: "submitted" }],
    steps: [
      bankStep("S-up", "bank-balance:upload", "submitted"),
      bankStep("S-cert", "bank-balance:certificate", "current"),
    ],
  };
}
const bankInput = (over: Record<string, unknown> = {}) => input({ paperId: BANK.cert, ...over });

test("issuedOn: approving the bank certificate needs a date in the last year, not in the future", async () => {
  bankBalance();
  assert.deepEqual(await decide(bankInput()), { ok: false, code: "ISSUE_DATE_REQUIRED" });
  assert.deepEqual(await decide(bankInput({ issuedOn: "2026-12-04" })), { ok: false, code: "ISSUE_DATE_INVALID" });
  assert.deepEqual(await decide(bankInput({ issuedOn: "2025-12-02" })), { ok: false, code: "ISSUE_DATE_INVALID" });
  assert.deepEqual(await decide(bankInput({ issuedOn: "26-12-01" })), { ok: false, code: "INVALID" });
  assert.equal(writes.length, 0);
  // Fix needs no date; the boundary a year back is allowed and written for that paper only.
  assert.equal((await decide(fixInput({ paperId: BANK.cert, reasons: ["check-1-1"] }))).ok, true);
  assert.equal(writes[0].issuedOn, null);
  writes = [];
  assert.equal((await decide(bankInput({ issuedOn: "2025-12-03" }))).ok, true);
  assert.deepEqual(writes[0].issuedOn, { paperId: BANK.cert, date: "2025-12-03" });
});

test("N6: files already dated refuse a different typed date (ISSUE_DATE_INVALID); the same date is ok", async () => {
  bankBalance();
  filesIssued = new Map([[BANK.cert, ["2026-11-20"]]]);
  try {
    assert.deepEqual(await decide(bankInput({ issuedOn: "2026-11-21" })), { ok: false, code: "ISSUE_DATE_INVALID" });
    assert.equal(writes.length, 0);
    assert.equal((await decide(bankInput({ issuedOn: "2026-11-20" }))).ok, true);
  } finally {
    filesIssued = new Map();
  }
});

test("approvalCompletesStep: the bank upload's approval also completes bank-balance:certificate", async () => {
  bankBalance();
  decided(A1, "bank-statement", "approved");
  assert.equal((await decide(bankInput({ issuedOn: "2026-11-30" }))).ok, true);
  const [w] = writes;
  assert.equal(w.stepStatus, "completed");
  assert.deepEqual(w.steps, [{ id: "S-cert", status: "completed" }]);
  assert.deepEqual(w.tasks, [{ id: "T-bank", status: "completed" }]);
});

const VISA = {
  bank: "cccccccc-0000-4000-8000-000000000001",
  form: "cccccccc-0000-4000-8000-000000000002",
  passport: "cccccccc-0000-4000-8000-000000000003",
};
function visaPapers(passportSource: VisaFacts["sources"][string]) {
  attempt = { ...attempt!, taskId: "T-visa", stepId: "S-papers", stepKey: "visa-papers", reasonIds: ["check-1-1"] };
  paperStep = {
    papers: [
      { id: VISA.bank, code: "bank", requirement: "required" },
      { id: VISA.form, code: "form", requirement: "required" },
      { id: VISA.passport, code: "passport", requirement: "required" },
    ],
    attempts: [paperAttempt(A1, 1, "submitted", ["bank", "form"])],
  };
  visaFacts = {
    today: "2026-12-03",
    anchor: { embassyDate: "2026-12-20" },
    moreDocuments: null,
    config: { bank: { reuse: true, fresh: true }, form: { reuse: false, fresh: false }, passport: { reuse: true, fresh: false } },
    sources: { bank: null, passport: passportSource },
    issuedOn: {},
  };
  const visaStep = (id: string, key: string, status: Checklist["steps"][number]["status"], prerequisites: { key: string }[] = []) => ({
    ...step(id, key, status, prerequisites),
    taskId: "T-visa",
  });
  checklist = {
    tasks: [{ id: "T-visa", key: "visa-application", stage: "visa", required: true, completion: "children", prerequisites: [], status: "submitted" }],
    steps: [
      visaStep("S-papers", "visa-papers", "submitted"),
      visaStep("S-embassy", "embassy-submit", "locked", [{ key: "visa-papers" }]),
    ],
  };
}
const visaInput = (over: Record<string, unknown> = {}) => input({ paperId: VISA.bank, ...over });

test("visa bank: the date must be fresh for the embassy date (EVIDENCE_TOO_OLD)", async () => {
  visaPapers({ approved: true, ref: { attemptId: "passport-attempt" }, issuedOn: null });
  // Embassy 2026-12-20 → fresh from 2026-11-20.
  assert.deepEqual(await decide(visaInput({ issuedOn: "2026-11-19" })), { ok: false, code: "EVIDENCE_TOO_OLD" });
  assert.equal((await decide(visaInput({ issuedOn: "2026-11-20" }))).ok, true);
  assert.deepEqual(writes[0].issuedOn, { paperId: VISA.bank, date: "2026-11-20" });
});

test("visa close: reused passport counts as Approved, so closing all own papers completes the step", async () => {
  visaPapers({ approved: true, ref: { attemptId: "passport-attempt" }, issuedOn: null });
  decided(A1, "form", "approved");
  assert.equal((await decide(visaInput({ issuedOn: "2026-12-01" }))).ok, true);
  const [w] = writes;
  assert.equal(w.attemptStatus, "approved");
  assert.equal(w.stepStatus, "completed");
  assert.deepEqual(w.steps, [{ id: "S-embassy", status: "current" }]);
});

test("visa close: all decided Approved but a required paper still To do (source not approved) → current", async () => {
  visaPapers({ approved: false, ref: { attemptId: "" }, issuedOn: null });
  decided(A1, "form", "approved");
  assert.equal((await decide(visaInput({ issuedOn: "2026-12-01" }))).ok, true);
  const [w] = writes;
  assert.equal(w.attemptStatus, "approved");
  assert.equal(w.stepStatus, "current");
  assert.deepEqual(w.steps, []);
});

test("settle reads outcomes: a task gated on an outcome unlocks only when the latest record has it", async () => {
  checklist.tasks.push({
    id: "T-next", key: "next", stage: "documents", required: true, completion: "children",
    prerequisites: [{ key: "legalized-papers:stage-originals", outcome: "accepted" }], status: "locked",
  });
  checklist.steps.push({ ...step("S-next", "next:one", "locked"), taskId: "T-next" });
  decided(A1, "fathers-nrc", "approved");
  decided(A1, "employment-letter", "approved");
  await decide(input());
  assert.ok(!writes[0].tasks.some((t) => t.id === "T-next"));
  writes = [];
  outcomeKeys.set("legalized-papers:stage-originals", "accepted");
  paperStep.attempts[0].reviews.length = 0;
  decided(A1, "fathers-nrc", "approved");
  decided(A1, "employment-letter", "approved");
  await decide(input());
  assert.ok(writes[0].tasks.some((t) => t.id === "T-next" && t.status === "current"));
});

// ---------- 09.0 B4: parent support as the send saved it ----------

const PARENT = "bbbbbbbb-0000-4000-8000-000000000003";
const OWNER_RULE = { requiredWhenAccountOwner: ["father", "mother"] };
function bankWithParent(requirement: "required" | "not_required" | "pending_decision", codes: string[]) {
  bankBalance();
  paperStep.papers.push({ id: PARENT, code: "parent-support", requirement, config: OWNER_RULE });
  paperStep.attempts = [paperAttempt(A1, 1, "submitted", codes)];
}

test("B4 father: parent support required and Fix needed keeps the step changes_requested; certificate step unchanged", async () => {
  bankWithParent("required", ["bank-certificate", "bank-statement", "parent-support"]);
  decided(A1, "bank-statement", "approved");
  decided(A1, "parent-support", "changes_requested");
  assert.equal((await decide(bankInput({ issuedOn: "2026-11-30" }))).ok, true);
  const [w] = writes;
  assert.equal(w.attemptStatus, "changes_requested");
  assert.equal(w.stepStatus, "changes_requested");
  assert.ok(!w.steps.some((s) => s.id === "S-cert"));
});

test("B4 father: all three Approved completes the step", async () => {
  bankWithParent("required", ["bank-certificate", "bank-statement", "parent-support"]);
  decided(A1, "bank-statement", "approved");
  decided(A1, "parent-support", "approved");
  await decide(bankInput({ issuedOn: "2026-11-30" }));
  assert.equal(writes[0].stepStatus, "completed");
  assert.deepEqual(writes[0].steps, [{ id: "S-cert", status: "completed" }]);
});

test("B4 mine: parent support not_required, two Approved completes the step", async () => {
  bankWithParent("not_required", ["bank-certificate", "bank-statement"]);
  decided(A1, "bank-statement", "approved");
  await decide(bankInput({ issuedOn: "2026-11-30" }));
  assert.equal(writes[0].stepStatus, "completed");
});

test("B4 (T1): a pending_decision owner-rule paper is not part of the stage, keyed on config; without the rule it stays optional", () => {
  assert.equal(papers.stageRequirement("pending_decision", OWNER_RULE), null);
  assert.equal(papers.stageRequirement("pending_decision", { title: { en: "Parent support" } }), "optional");
  assert.equal(papers.stageRequirement("pending_decision", null), "optional");
  assert.equal(papers.stageRequirement("required", OWNER_RULE), "required");
  assert.equal(papers.stageRequirement("not_required", OWNER_RULE), null);
});
