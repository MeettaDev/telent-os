import assert from "node:assert/strict";
import { test } from "node:test";
import { dictionaries } from "@/common/i18n/dictionaries";
import type { ArrivalCase } from "@/lib/server/arrival-case";
import type { SendBlock } from "@/lib/server/staff-upload-steps";
import { arrivalRows } from "./arrival-card-rows";

const t = dictionaries.en.studentWorkspace.arrival;
const step = (status: "locked" | "current" | "completed", completedAt: string | null = null) => ({ stepId: "s", status, completedAt, latestRecordId: null });
const upload = <D extends string>(documentId: D, status: "current" | "completed" = "current", submittedAt?: string, send: SendBlock | null = null) => ({
  ...step(status),
  documentId,
  send,
  latestAttempt: submittedAt ? { id: "a", attempt: 1, status: "approved" as const, submittedAt } : null,
});
const base: ArrivalCase = {
  taskId: "t",
  taskStatus: "current",
  steps: {
    bookFlight: upload("arrival-ticket"),
    beforeFlight: step("current"),
    confirmArrival: step("locked"),
    schoolCheckIn: upload("arrival-contract"),
    alienRegistration: upload("arrival-arc"),
  },
  itinerary: null,
  arcDueOn: null,
};
const opened: string[] = [];
const confirmed: string[] = [];
const rows = (c: ArrivalCase) =>
  arrivalRows({ c, studentId: 7, t, locale: "en", openFlight: () => {}, sendLabel: "Send for student", openSend: (r) => void opened.push(r), confirmLabel: "Confirm for student", openConfirm: (r) => void confirmed.push(r) });
const row = (c: ArrivalCase, key: string) => rows(c).find((r) => r.key === key);

test("blank card: not added, not sent, waiting; Add flight details is offered", () => {
  assert.equal(row(base, "flight")?.detail, "Not added yet");
  assert.equal(row(base, "flight")?.action?.label, "Add flight details");
  assert.equal(row(base, "ticket")?.detail, "Not sent yet");
  assert.equal(row(base, "ticket")?.action, null);
  assert.equal(row(base, "arc")?.detail, "Waiting");
});

test("arrival in Korea time shows the ARC due day and the review link", () => {
  const c: ArrivalCase = {
    ...base,
    steps: {
      ...base.steps,
      confirmArrival: step("completed", "2027-03-02T14:30:00.000Z"),
      alienRegistration: upload("arrival-arc"),
      bookFlight: upload("arrival-ticket", "completed", "2027-02-25T05:00:00.000Z"),
    },
    arcDueOn: "2027-05-31",
    itinerary: { id: "i", details: { departOn: "2027-03-01", departTime: "23:35" }, recordedAt: "x", staffNote: null },
  };
  assert.equal(row(c, "arrived")?.detail, "2 Mar · 23:30 (Korea)");
  assert.equal(row(c, "arc")?.detail, "Due 31 May");
  assert.equal(row(c, "flight")?.detail, "Leaves 1 Mar 23:35");
  assert.equal(row(c, "flight")?.action?.label, "Change");
  assert.equal(row(c, "ticket")?.action?.href, "/students/7/review/arrival-ticket");
});

test("a blank latest itinerary still reads as waiting, not saved", () => {
  const c: ArrivalCase = { ...base, itinerary: { id: "i", details: {}, recordedAt: "x", staffNote: null } };
  const flight = row(c, "flight");
  assert.equal(flight?.badge.label, t.badge.waiting);
  assert.equal(flight?.detail, t.detail.notAdded);
  const filled: ArrivalCase = { ...base, itinerary: { id: "i", details: { departOn: "2026-03-01" }, recordedAt: "x", staffNote: null } };
  assert.equal(row(filled, "flight")?.badge.label, t.badge.saved);
});

test("36.2: the ticket, dorm and ARC rows show Send for student only with a send block and no attempt", () => {
  const send: SendBlock = { stepId: "s", formats: ["pdf"], maxBytes: 1, minFiles: 1, maxFiles: 5, guidance: [] };
  const c: ArrivalCase = {
    ...base,
    steps: { ...base.steps, bookFlight: upload("arrival-ticket", "current", undefined, send), alienRegistration: upload("arrival-arc", "current", undefined, send) },
  };
  assert.equal(row(c, "ticket")?.action?.label, "Send for student");
  assert.equal(row(c, "ticket")?.action?.href, undefined);
  row(c, "arc")?.action?.onClick?.(null as unknown as HTMLElement);
  assert.deepEqual(opened, ["arc"]);
  assert.equal(row(c, "dorm")?.action, null);
});

test("36.4: Before flight and Confirm arrival show Confirm for student only while current", () => {
  assert.equal(row(base, "beforeFlight")?.action?.label, "Confirm for student");
  assert.equal(row(base, "arrived")?.action, null); // locked
  row(base, "beforeFlight")?.action?.onClick?.(null as unknown as HTMLElement);
  assert.deepEqual(confirmed, ["beforeFlight"]);
  const next: ArrivalCase = { ...base, steps: { ...base.steps, beforeFlight: step("completed", "2027-03-01T00:00:00Z"), confirmArrival: step("current") } };
  assert.equal(row(next, "beforeFlight")?.action, null);
  assert.equal(row(next, "arrived")?.action?.ariaLabel, "Confirm for student: Arrived");
  row(next, "arrived")?.action?.onClick?.(null as unknown as HTMLElement);
  assert.deepEqual(confirmed, ["beforeFlight", "arrived"]);
});
