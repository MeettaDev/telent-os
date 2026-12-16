import assert from "node:assert/strict";
import { test } from "node:test";
import { applicationBadge, applicationRows } from "./application-rows";
import type { SendBlock } from "@/lib/server/staff-upload-steps";
import type { ApplicationRecord, ApplicationCase, StepStatus } from "./application-types";

const stepOf: Record<string, ApplicationRecord["stepKey"]> = {
  application_sent: "application-submit", practice_done: "school-interview", school_interview: "school-interview",
  application_result: "application-result", tuition_invoice: "acceptance-tuition", admission_certificate: "acceptance-tuition",
};
const rec = (kind: ApplicationRecord["kind"], details = {}, outcome: string | null = null): ApplicationRecord => ({
  id: kind, stepId: stepOf[kind], stepKey: stepOf[kind], kind, outcome, details, staffNote: null,
  recordedBy: { id: 1, name: "Su" }, recordedAt: "2026-12-01T00:00:00Z", files: [],
});
const keys = ["application-introduction", "application-submit", "school-interview", "application-result", "acceptance-tuition"];
function make(status: Record<string, StepStatus>, records: ApplicationRecord[] = [], over: Partial<ApplicationCase> = {}, taskStatus: StepStatus = "current"): ApplicationCase {
  return {
    task: { id: "t", status: taskStatus }, school: "Yonsei", program: "KLP",
    steps: keys.map((key) => ({ id: key, key, parentKey: null, status: status[key] ?? "locked", title: { en: key, mm: key } })),
    records,
    attempts: { selfIntroduction: null, studyPlan: null, tuitionReceipt: null },
    send: { tuitionReceipt: null },
    practice: { bookings: [], open: null }, visaStarted: false, pendingReplacementPlan: null, earlierApplications: [], ...over,
  };
}
const ids = (t: ApplicationCase, i: number) => applicationRows(t, 1)[i].buttons.map((b) => b.id + (b.disabled ? "!" : ""));

test("sent row: record while open, change until the interview has a record", () => {
  assert.deepEqual(ids(make({ "application-submit": "current" }), 1), ["recordSent"]);
  const sent = rec("application_sent", { sentOn: "2026-12-01" });
  const t = make({ "application-submit": "completed", "school-interview": "current" }, [sent]);
  assert.deepEqual(ids(t, 1), ["changeSent", "history"]);
  t.records = [rec("practice_done"), sent];
  assert.deepEqual(ids(t, 1), ["changeSent!", "history"]);
});

test("result row: change locked once the receipt has an attempt", () => {
  const t = make({ "application-result": "completed" }, [rec("application_result", {}, "accepted")]);
  assert.deepEqual(ids(t, 3), ["changeResult", "history"]);
  t.attempts.tuitionReceipt = { id: "r", attempt: 1, status: "submitted", submittedAt: "2026-12-02T00:00:00Z", files: [] };
  assert.deepEqual(ids(t, 3), ["changeResult!", "history"]);
});

test("certificate button waits for the receipt", () => {
  const t = make({ "acceptance-tuition": "current" }, [rec("application_result", {}, "accepted"), rec("tuition_invoice", { amountMinor: 100, currency: "KRW", payBy: "2026-12-20" })]);
  assert.deepEqual(ids(t, 4), ["changeInvoice", "recordCertificate!", "history"]);
});

test("badge follows the first open step", () => {
  const badge = (t: ApplicationCase) => applicationBadge(t, applicationRows(t, 1));
  assert.equal(badge(make({}, [], {}, "locked")), "locked");
  assert.equal(badge(make({ "application-introduction": "current" })), "writing");
  assert.equal(badge(make({ "application-introduction": "completed", "application-submit": "current" })), "toSend");
  const t = make({ "application-introduction": "completed", "application-submit": "completed", "school-interview": "completed", "application-result": "current" }, [rec("application_result", {}, "rejected")]);
  assert.equal(badge(t), "notAccepted");
});

test("tuition row shows nothing after Accepted -> Not accepted relocked it", () => {
  const t = make({ "acceptance-tuition": "locked", "application-result": "current" }, [
    rec("application_result", {}, "rejected"),
    rec("tuition_invoice", { amountMinor: 100, currency: "KRW", payBy: "2026-12-20" }),
  ]);
  const row = applicationRows(t, 1)[4];
  assert.deepEqual(row.lines, []);
  assert.deepEqual(row.buttons, []);
});

test("Change result hides once the receipt step started, even without an attempt", () => {
  const t = make({ "application-result": "completed", "tuition-receipt": "submitted" }, [rec("application_result", {}, "accepted")]);
  t.steps.push({ id: "r", key: "tuition-receipt", parentKey: "acceptance-tuition", status: "submitted", title: { en: "r", mm: "r" } });
  assert.deepEqual(ids(t, 3), ["changeResult!", "history"]);
});

const sendBlock: SendBlock = { stepId: "r1", formats: ["image", "pdf"], maxBytes: 10_000_000, minFiles: 1, maxFiles: 5, guidance: [] };

test("36.2: Send for student sits in the tuition row whenever the receipt step is current, before an invoice too", () => {
  const accepted = rec("application_result", {}, "accepted");
  const before = make({ "application-result": "completed", "acceptance-tuition": "current" }, [accepted], { send: { tuitionReceipt: sendBlock } });
  assert.deepEqual(ids(before, 4), ["sendForStudent"]);
  const invoiced = make({ "acceptance-tuition": "current" }, [accepted, rec("tuition_invoice", { amountMinor: 100, currency: "KRW", payBy: "2026-12-20" })], { send: { tuitionReceipt: sendBlock } });
  assert.deepEqual(ids(invoiced, 4), ["changeInvoice", "recordCertificate!", "sendForStudent", "history"]);
});

test("36.2: no Send for student while the server gives no send block (locked, sent, completed)", () => {
  const t = make({ "acceptance-tuition": "current" }, [rec("application_result", {}, "accepted")]);
  assert.deepEqual(ids(t, 4), []);
});
