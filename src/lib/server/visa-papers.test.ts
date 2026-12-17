import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Prisma } from "./generated/prisma/client";
import { testEnv } from "./auth-test-utils";
import type { VisaAttempt } from "./visa-papers";

// 11.1 / 11.2 review: the latest more_documents row wins (flag date and bank window). Same cases as
// meetta-v3 server/evidence/visa-papers.test.ts.

let mod: typeof import("./visa-papers");
let records: typeof import("./step-records");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./visa-papers");
  records = await import("./step-records");
});

const T1 = "2027-03-01T03:00:00.000Z"; // first request
const T2 = "2027-03-03T03:00:00.000Z"; // the student re-sends plan
const T4 = "2027-03-10T03:00:00.000Z"; // a later more_documents row: Yangon 2027-03-10, bank fresh from 2027-02-08
const now = new Date("2027-03-11T03:00:00.000Z");

const papers = [
  { id: "p-bank", code: "bank", requirement: "required", config: { requiresFreshIssueDate: true } },
  { id: "p-plan", code: "plan", requirement: "required", config: {} },
];
// Bank approved in attempt 1 (issued 2027-01-30).
const round1: VisaAttempt = {
  id: "a1",
  attempt: 1,
  status: "approved",
  papers: ["bank", "plan"],
  reviews: [
    { paperCode: "bank", status: "approved" },
    { paperCode: "plan", status: "approved" },
  ],
  submittedAt: "2027-02-10T03:00:00.000Z",
};

async function derive(attempts: VisaAttempt[], latest: { at: string; message: string }) {
  const latestText = records.latestRecordSql("j1", "visa-result", "visa_result").text;
  const run = async (query: Prisma.Sql): Promise<unknown[]> => {
    const text = query.text;
    if (text.includes("FROM task_papers p WHERE p.task_step_id")) return papers;
    if (text === latestText)
      return query.values.includes("visa_result")
        ? [{ id: "r-latest", outcome: "more_documents", details: { paperCodes: ["plan"], message: latest.message }, recordedAt: new Date(latest.at) }]
        : [];
    if (text.includes("max(e.issued_on)")) return [{ issuedOn: "2027-01-30" }];
    if (text.includes("s.step_key IN")) return [];
    throw new Error(`unexpected statement: ${text.trim().slice(0, 60)}`);
  };
  const facts = await mod.loadVisaFacts(run, { journeyId: "j1", checklistId: "c1", stepId: "s-visa-papers" }, attempts, now);
  return mod.deriveVisa(papers, attempts, facts, false);
}

test("a second real request after a finished round flags the paper again and anchors the bank window to it", async () => {
  // More documents (T1) -> plan re-sent (T2) and approved -> More documents again with plan (T4).
  const resentApproved: VisaAttempt = {
    id: "a2",
    attempt: 2,
    status: "approved",
    papers: ["plan"],
    reviews: [{ paperCode: "plan", status: "approved" }],
    submittedAt: T2,
  };
  const derived = await derive([round1, resentApproved], { at: T4, message: "Second request" });
  assert.equal(derived.get("plan")?.status, "changes_requested");
  assert.equal(derived.get("plan")?.feedback?.message, "Second request");
  assert.equal(derived.get("bank")?.status, "to_do");
  assert.deepEqual(derived.get("bank")?.renewal, { issuedOn: "2027-01-30", freshFrom: "2027-02-08" });
});

test("a message-only correction after the re-send flags the paper again (accepted behaviour)", async () => {
  const resent: VisaAttempt = { id: "a2", attempt: 2, status: "submitted", papers: ["plan"], reviews: [], submittedAt: T2 };
  const derived = await derive([round1, resent], { at: T4, message: "Corrected message" });
  assert.equal(derived.get("plan")?.status, "changes_requested");
  assert.equal(derived.get("plan")?.feedback?.message, "Corrected message");
  // Before the correction, the re-send is Checking.
  assert.equal((await derive([round1, resent], { at: T1, message: "First" })).get("plan")?.status, "checking");
});

// 36.3: one issue-date rule for the visa bank, shared by staff Approve and the staff upload.
test("visaBankIssueDate: missing, outside the year window, not fresh against the anchor, fresh", () => {
  const today = "2026-12-16";
  const embassy = { embassyDate: "2026-12-31" };
  assert.equal(mod.visaBankIssueDate(today, embassy, null), "ISSUE_DATE_REQUIRED");
  assert.equal(mod.visaBankIssueDate(today, embassy, "2026-12-17"), "ISSUE_DATE_INVALID", "future");
  assert.equal(mod.visaBankIssueDate(today, embassy, "2025-12-15"), "ISSUE_DATE_INVALID", "over a year");
  assert.equal(mod.visaBankIssueDate(today, embassy, "2026-11-30"), "EVIDENCE_TOO_OLD", "before freshFrom");
  assert.equal(mod.visaBankIssueDate(today, null, "2026-12-10"), "EVIDENCE_TOO_OLD", "no anchor");
  assert.equal(mod.visaBankIssueDate(today, embassy, "2026-12-01"), null);
  assert.equal(mod.visaBankIssueDate(today, { requestDate: "2026-12-10" }, "2026-12-16"), null);
});

test("issueDateIssue: the bank certificate's rule without freshness", () => {
  assert.equal(mod.issueDateIssue("2026-12-16", null), "ISSUE_DATE_REQUIRED");
  assert.equal(mod.issueDateIssue("2026-12-16", "2026-12-17"), "ISSUE_DATE_INVALID");
  assert.equal(mod.issueDateIssue("2026-12-16", "2025-12-15"), "ISSUE_DATE_INVALID");
  assert.equal(mod.issueDateIssue("2026-12-16", "2025-12-16"), null);
});
