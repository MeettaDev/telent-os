import assert from "node:assert/strict";
import { test } from "node:test";
import type { VisaCase } from "@/lib/server/visa-case";
import type { ChecklistStep, ChecklistTask } from "@/features/students/types/checklist";
import { findStep, orderSteps, stageStepEntries, stepState } from "./stage-step-entries";
import { bankWarningFor, visaRows } from "./visa-card-rows";

const attempt = (status: "submitted" | "changes_requested" | "approved", n = 1) => ({
  id: "a" + n,
  attempt: n,
  status,
  submittedAt: "2026-12-01T00:00:00Z",
});
const details = { applicationNumber: "KV-1", embassyAt: "2026-12-20T09:00:00+06:30", location: { en: "Yangon" } };
const appointment = { id: "p1", details, staffNote: null, recordedAt: "2026-12-01T00:00:00Z" };

function make(over: Partial<VisaCase["steps"]> = {}, top: Partial<VisaCase> = {}): VisaCase {
  return {
    taskId: "t",
    taskStatus: "current",
    embassyAt: null,
    arrivalHasActivity: false,
    paperOptions: [],
    steps: {
      visaNumber: { stepId: "s1", status: "current", appointment: null },
      tbTest: { stepId: "s2", status: "locked", hospitalId: null, documentId: "tb-test", latestAttempt: null, latestRecordId: null, acceptedHospitals: ["nine-star", "bawga"], openAttempt: false },
      visaPapers: {
        stepId: "s3", status: "locked", documentId: "visa-papers",
        counts: { approved: 0, total: 3, reused: 0 }, openAttempt: false, flagged: false, latestAttempt: null, bankIssuedOn: null, latestRecordId: null, requiredApproved: false,
      },
      embassySubmit: {
        stepId: "s4", status: "locked", documentId: "embassy-receipt", hasAttempt: false, handedInAt: null, latestAttempt: null, send: null,
      },
      visaResult: { stepId: "s5", status: "locked", result: null, resent: false },
      ...over,
    },
    ...top,
  };
}
const row = (rows: ReturnType<typeof visaRows>, key: string) => rows.find((r) => r.key === key);

test("a fresh case: add embassy details, nothing else to do", () => {
  const rows = visaRows(make(), 7);
  assert.deepEqual(rows.map((r) => r.key), ["embassy", "tb", "papers", "handIn", "result"]);
  assert.deepEqual(row(rows, "embassy")?.action, { kind: "addEmbassy" });
  assert.equal(row(rows, "embassy")?.badge, "todo");
  assert.deepEqual(row(rows, "embassy")?.detail, { kind: "notAdded" });
  for (const k of ["tb", "papers", "handIn", "result"]) assert.equal(row(rows, k)?.action, null);
  assert.equal(row(rows, "result")?.badge, "locked");
  assert.equal(row(rows, "result")?.detail, null);
});

test("embassy details: Change until the student hands in", () => {
  const open = make({ visaNumber: { stepId: "s1", status: "completed", appointment } });
  assert.deepEqual(row(visaRows(open, 7), "embassy")?.action, { kind: "changeEmbassy" });
  const handedIn = make({
    visaNumber: { stepId: "s1", status: "completed", appointment },
    embassySubmit: { stepId: "s4", status: "completed", documentId: "embassy-receipt", hasAttempt: true, handedInAt: "x", latestAttempt: attempt("approved"), send: null },
  });
  assert.equal(row(visaRows(handedIn, 7), "embassy")?.action, null);
});

test("TB: Open review while submitted or sent back, View when done", () => {
  const tb = (status: "current" | "submitted" | "changes_requested" | "completed", a: ReturnType<typeof attempt> | null) =>
    make({ tbTest: { stepId: "s2", status, hospitalId: "nine-star", documentId: "tb-test", latestAttempt: a, latestRecordId: null, acceptedHospitals: ["nine-star"], openAttempt: a?.status === "submitted" } });
  assert.deepEqual(row(visaRows(tb("submitted", attempt("submitted")), 7), "tb")?.action, { kind: "openReview", href: "/students/7/review/tb-test" });
  assert.equal(row(visaRows(tb("changes_requested", attempt("changes_requested", 2)), 7), "tb")?.badge, "fixNeeded");
  assert.equal(row(visaRows(tb("changes_requested", attempt("changes_requested", 2)), 7), "tb")?.action?.kind, "openReview");
  assert.deepEqual(row(visaRows(tb("completed", attempt("approved")), 7), "tb")?.action, { kind: "view", href: "/students/7/review/tb-test" });
  // 36.1 Q7: an open TB step opens its review page with no attempt (staff upload there); locked stays empty.
  assert.deepEqual(row(visaRows(tb("current", null), 7), "tb")?.action, { kind: "openReview", href: "/students/7/review/tb-test" });
  assert.deepEqual(row(visaRows(tb("completed", attempt("approved", 2)), 7), "tb")?.detail, { kind: "tb", hospitalId: "nine-star", attempt: 2 });
});

test("Visa papers: Open review when open or flagged, View when done, counts as sent", () => {
  const papers = (over: Partial<NonNullable<VisaCase["steps"]["visaPapers"]>>) =>
    make({
      visaPapers: {
        stepId: "s3", status: "current", documentId: "visa-papers",
        counts: { approved: 2, total: 5, reused: 1 }, openAttempt: false, flagged: false, latestAttempt: null, ...over,
        bankIssuedOn: over.bankIssuedOn ?? null, latestRecordId: null, requiredApproved: false,
      },
    });
  assert.equal(row(visaRows(papers({ openAttempt: true, status: "submitted" }), 7), "papers")?.action?.kind, "openReview");
  assert.equal(row(visaRows(papers({ flagged: true, status: "changes_requested" }), 7), "papers")?.action?.kind, "openReview");
  assert.equal(row(visaRows(papers({ status: "completed" }), 7), "papers")?.action?.kind, "view");
  assert.equal(row(visaRows(papers({}), 7), "papers")?.action, null);
  assert.deepEqual(row(visaRows(papers({}), 7), "papers")?.detail, { kind: "papers", approved: 2, total: 5, reused: 1 });
});

test("Hand in: View receipt only when completed", () => {
  const submit = (status: "current" | "completed") =>
    make({ embassySubmit: { stepId: "s4", status, documentId: "embassy-receipt", hasAttempt: status === "completed", handedInAt: "2026-12-10T00:00:00Z", latestAttempt: null, send: null } });
  assert.deepEqual(row(visaRows(submit("completed"), 7), "handIn")?.action, { kind: "viewReceipt", href: "/students/7/review/embassy-receipt" });
  assert.equal(row(visaRows(submit("current"), 7), "handIn")?.action, null);
});

test("Result: Record when current, Change while Arrival is untouched, badge per outcome", () => {
  const result = (status: "current" | "completed", outcome: "issued" | "more_documents" | "refused" | null, arrival = false) =>
    make(
      {
        visaResult: {
          stepId: "s5", status, resent: false,
          result: outcome && {
            id: "r1", outcome, details: outcome === "issued" ? { issuedOn: "2026-12-21" } : outcome === "refused" ? {} : { paperCodes: ["bank"], message: "m" },
            staffNote: null, recordedAt: "2026-12-21T00:00:00Z",
          },
        },
      },
      { arrivalHasActivity: arrival },
    );
  const wait = row(visaRows(result("current", null), 7), "result");
  assert.deepEqual(wait?.action, { kind: "recordResult" });
  assert.equal(wait?.badge, "waiting");
  assert.deepEqual(wait?.detail, { kind: "waiting" });
  const issued = row(visaRows(result("completed", "issued"), 7), "result");
  assert.equal(issued?.badge, "issued");
  assert.deepEqual(issued?.action, { kind: "changeResult" });
  assert.equal(row(visaRows(result("completed", "issued", true), 7), "result")?.action, null);
  assert.equal(row(visaRows(result("current", "more_documents"), 7), "result")?.badge, "moreDocuments");
  assert.equal(row(visaRows(result("current", "refused"), 7), "result")?.badge, "refused");
  assert.equal(row(visaRows(result("current", "refused"), 7), "result")?.action?.kind, "changeResult");
});

test("a null step has no row", () => {
  const rows = visaRows(make({ tbTest: null, embassySubmit: null }), 7);
  assert.deepEqual(rows.map((r) => r.key), ["embassy", "papers", "result"]);
  // No embassy-submit step means no attempt: Change stays available once added.
  const added = visaRows(make({ embassySubmit: null, visaNumber: { stepId: "s1", status: "completed", appointment } }), 7);
  assert.equal(row(added, "embassy")?.action?.kind, "changeEmbassy");
});

test("bank warning: only when papers are completed, a bank date is known and it is outside the new window", () => {
  const papers = (status: "current" | "completed", bankIssuedOn: string | null) =>
    make({
      visaPapers: {
        stepId: "s3", status, documentId: "visa-papers",
        counts: { approved: 3, total: 3, reused: 0 }, openAttempt: false, flagged: false, latestAttempt: null, bankIssuedOn, latestRecordId: null, requiredApproved: true,
      },
    });
  // Window for 2026-12-20 is 2026-11-20 to 2026-12-20.
  assert.equal(bankWarningFor(papers("completed", "2026-11-20"), "2026-12-20"), false);
  assert.equal(bankWarningFor(papers("completed", "2026-11-19"), "2026-12-20"), true);
  assert.equal(bankWarningFor(papers("completed", "2026-12-21"), "2026-12-20"), true);
  assert.equal(bankWarningFor(papers("current", "2026-11-01"), "2026-12-20"), false);
  assert.equal(bankWarningFor(papers("completed", null), "2026-12-20"), false);
  assert.equal(bankWarningFor(papers("completed", "2026-11-01"), ""), false);
  assert.equal(bankWarningFor(make({ visaPapers: null }), "2026-12-20"), false);
});

test("a locked step offers no Change; an Issued row shows its issue date", () => {
  const locked = make({ visaNumber: { stepId: "s1", status: "locked", appointment } });
  assert.equal(row(visaRows(locked, 7), "embassy")?.action, null);
  const result = (status: "locked" | "completed") =>
    make({
      visaResult: {
        stepId: "s5", status, resent: false,
        result: { id: "r1", outcome: "issued", details: { issuedOn: "2026-12-21" }, staffNote: null, recordedAt: "2026-12-22T00:00:00Z" },
      },
    });
  assert.equal(row(visaRows(result("locked"), 7), "result")?.action, null);
  const issued = row(visaRows(result("completed"), 7), "result");
  assert.equal(issued?.action?.kind, "changeResult");
  assert.deepEqual(issued?.detail, { kind: "result", outcome: "issued", at: "2026-12-22T00:00:00Z", issuedOn: "2026-12-21" });
});

test("36.2: the hand-in row offers Send for student only while the server gives a send block", () => {
  const send = { stepId: "s4", formats: ["image" as const], maxBytes: 1, minFiles: 1, maxFiles: 5, guidance: [] };
  const open = make({ embassySubmit: { stepId: "s4", status: "current", documentId: "embassy-receipt", hasAttempt: false, handedInAt: null, latestAttempt: null, send } });
  assert.deepEqual(row(visaRows(open, 7), "handIn")?.action, { kind: "sendForStudent" });
  assert.equal(row(visaRows(make(), 7), "handIn")?.action, null);
});

test("36.4: Choose hospital shows on an open TB step with no waiting attempt, beside the review link", () => {
  const tb = (status: "locked" | "current" | "submitted" | "changes_requested" | "completed", openAttempt: boolean) =>
    make({
      tbTest: { stepId: "s2", status, hospitalId: null, documentId: "tb-test", latestAttempt: null, latestRecordId: null, acceptedHospitals: ["bawga"], openAttempt },
    });
  assert.deepEqual(row(visaRows(tb("current", false), 7), "tb")?.confirm, { kind: "chooseHospital" });
  assert.equal(row(visaRows(tb("current", false), 7), "tb")?.action?.kind, "openReview");
  assert.deepEqual(row(visaRows(tb("changes_requested", false), 7), "tb")?.confirm, { kind: "chooseHospital" });
  for (const hidden of [tb("current", true), tb("submitted", true), tb("locked", false), tb("completed", false)])
    assert.equal(row(visaRows(hidden, 7), "tb")?.confirm, null);
});

test("36.4: Finish papers shows on an open papers step with no waiting attempt; disabled until required papers are approved", () => {
  const papers = (status: "locked" | "current" | "submitted" | "changes_requested" | "completed", openAttempt: boolean, requiredApproved: boolean) =>
    make({
      visaPapers: {
        stepId: "s3", status, documentId: "visa-papers", counts: { approved: 2, total: 5, reused: 0 },
        openAttempt, flagged: false, latestAttempt: null, bankIssuedOn: null, latestRecordId: "r1", requiredApproved,
      },
    });
  assert.deepEqual(row(visaRows(papers("current", false, true), 7), "papers")?.confirm, { kind: "finishPapers", disabled: false });
  assert.deepEqual(row(visaRows(papers("changes_requested", false, false), 7), "papers")?.confirm, { kind: "finishPapers", disabled: true });
  for (const hidden of [papers("current", true, true), papers("submitted", true, true), papers("locked", false, false), papers("completed", false, true)])
    assert.equal(row(visaRows(hidden, 7), "papers")?.confirm, null);
});

test("36.4: no other row gets a confirm pill", () => {
  for (const r of visaRows(make(), 7).filter((r) => r.key !== "tb" && r.key !== "papers")) assert.equal(r.confirm, null);
});

// 38.1: the card follows the student's checklist, not a fixed list.
const cstep = (id: string, over: Partial<ChecklistStep> = {}): ChecklistStep => ({
  id, stepKey: id, kind: "upload", actor: "student", status: "current", dueAt: null, completedAt: null,
  content: { title: { en: id, mm: "" } }, papers: [], steps: [], ...over,
});
const ctask = (id: string, stage: string, steps: ChecklistStep[]): ChecklistTask => ({
  id, taskKey: id, stage, status: "current", dueAt: null, completedAt: null, content: { title: { en: id, mm: "" } },
  steps, latestAttempt: null, skip: null,
});
const staff = { latestRecordId: null, appointment: null, doneOn: null, latestAttempt: null };

test("38.1: built-in steps come in checklist order, a known step keeps its rich row, others are generic", () => {
  const { builtIn } = stageStepEntries([ctask("visa", "visa", [cstep("s2"), cstep("extra"), cstep("s1")])], "visa");
  const rows = visaRows(make(), 7); // steps s1..s5
  const items = orderSteps(builtIn, rows);
  assert.deepEqual(items.map((i) => (i.kind === "known" ? "known:" + i.row.stepId : "generic:" + i.entry.step.id)), ["known:s2", "generic:extra", "known:s1"]);
});

test("38.1: no checklist yet shows the rich rows as given; a rich row missing from the checklist is not shown", () => {
  const rows = visaRows(make(), 7);
  assert.equal(orderSteps(null, rows).length, rows.length);
  assert.equal(orderSteps([], rows).length, 0);
});

test("38.1: staff-added steps at any depth come after the built-in ones, in their own list", () => {
  const nested = cstep("sub", { item: staff });
  const tasks = [ctask("visa", "visa", [cstep("a", { steps: [nested] }), cstep("b", { item: staff })]), ctask("other", "arrival", [cstep("z")])];
  const { builtIn, staff: items } = stageStepEntries(tasks, "visa");
  assert.deepEqual(builtIn.map((e) => e.step.id), ["a"]);
  assert.deepEqual(items.map((e) => e.step.id), ["sub", "b"]);
  assert.equal(findStep(tasks, "sub")?.task.id, "visa");
  assert.equal(findStep(tasks, "nope"), null);
});

test("38.1: circle state from the step status", () => {
  assert.deepEqual(
    (["completed", "current", "submitted", "changes_requested", "locked"] as const).map(stepState),
    ["done", "current", "current", "current", "later"],
  );
});
