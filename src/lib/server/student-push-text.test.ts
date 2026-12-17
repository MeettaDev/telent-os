import assert from "node:assert/strict";
import { test } from "node:test";
import { studentPushBody } from "./student-push-text";

// 27.1 push text (mobile 27, Push message table): English, from event_code and the row's payload.

const title = { en: "Passport", mm: "ပတ်စ်ပို့" };
// 09:00Z = 15:30 in Yangon (UTC+6:30).
const startsAt = "2026-12-14T09:00:00.000Z";

test("plan_sent: first version and an updated one", () => {
  assert.equal(studentPushBody("plan_sent", { planVersion: 1 }), "Your counselor sent your plan");
  assert.equal(studentPushBody("plan_sent", { planVersion: 3 }), "Your counselor sent an updated plan");
});

test("review_approved and review_fix use the English title", () => {
  assert.equal(studentPushBody("review_approved", { title }), "Passport was approved");
  assert.equal(studentPushBody("review_fix", { title }), "Passport needs a fix");
});

test("papers_closed: all approved, or the counts", () => {
  assert.equal(studentPushBody("papers_closed", { title, approved: 3, fix: 0 }), "Passport: all papers approved");
  assert.equal(studentPushBody("papers_closed", { title, approved: 2, fix: 1 }), "Passport: 2 approved, 1 need a fix");
});

test("change_request_declined", () => {
  assert.equal(studentPushBody("change_request_declined", { requestId: "x" }), "Your plan change request was declined");
});

test("booking_staff_booked and booking_staff_moved: the start in Yangon time, the app's format", () => {
  assert.equal(studentPushBody("booking_staff_booked", { startsAt }), "Your call is booked for Mon, Dec 14, 3:30 PM");
  assert.equal(studentPushBody("booking_staff_moved", { startsAt }), "Your call moved to Mon, Dec 14, 3:30 PM");
});

test("booking_completed and booking_no_show", () => {
  assert.equal(studentPushBody("booking_completed", { startsAt }), "Your call is marked as completed");
  assert.equal(studentPushBody("booking_no_show", { startsAt }), "Your call was marked as missed");
});

test("task_reminder (27.2)", () => {
  assert.equal(studentPushBody("task_reminder", { title }), "Reminder: Passport is waiting for you");
});

test("staff_sent (36.2): Meetta sent your {title}", () => {
  assert.equal(studentPushBody("staff_sent", { title: { en: "Flight ticket", mm: "x" } }), "Meetta sent your Flight ticket");
});

test("staff_confirmed (36.4): Meetta confirmed your {title}; the hospital variant by target.stepKey tb-test", () => {
  assert.equal(studentPushBody("staff_confirmed", { title: { en: "Before you fly", mm: "x" } }, { kind: "task", stepKey: "before-flight" }), "Meetta confirmed your Before you fly");
  assert.equal(studentPushBody("staff_confirmed", { title: { en: "TB test", mm: "x" } }, { kind: "task", stepKey: "tb-test" }), "Meetta chose your hospital for TB test");
  assert.equal(studentPushBody("staff_confirmed", { title }), "Meetta confirmed your Passport");
});

test("a missing English title falls back to the app's 'Your document'", () => {
  assert.equal(studentPushBody("review_fix", {}), "Your document needs a fix");
  assert.equal(studentPushBody("review_fix", { title: { en: "", mm: "x" } }), "Your document needs a fix");
});

test("an unknown event (announcement included) or a booking without a start has no push text", () => {
  assert.equal(studentPushBody("announcement", { announcementId: 4 }), null);
  assert.equal(studentPushBody("something_else", {}), null);
  assert.equal(studentPushBody("booking_staff_moved", { startsAt: "not a date" }), null);
  assert.equal(studentPushBody("booking_staff_cancelled", {}), null);
  assert.equal(studentPushBody("booking_staff_practice", { startsAt: "not a date" }), null);
});

// Drift guard: the push bodies mirror meetta-v3 en.json notifications.events. The fixture holds those
// strings; meetta-v3 keeps an identical fixture with a twin test against its en.json.
test("drift: every push body matches the app's English row text (student-push-text.fixture.json)", async () => {
  const { readFile } = await import("node:fs/promises");
  const en = JSON.parse(await readFile(new URL("./student-push-text.fixture.json", import.meta.url), "utf8")) as Record<string, string>;
  const fill = (key: string, params: Record<string, string | number> = {}) =>
    en[key].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));
  const at = "Mon, Dec 14, 3:30 PM";
  const cases: [string, unknown, string, unknown?][] = [
    ["plan_sent", { planVersion: 1 }, fill("plan_sent")],
    ["plan_sent", { planVersion: 2 }, fill("plan_sent_updated")],
    ["review_approved", { title }, fill("review_approved", { title: "Passport" })],
    ["review_fix", { title }, fill("review_fix", { title: "Passport" })],
    ["review_fix", {}, fill("review_fix", { title: en.titleFallback })],
    ["task_reminder", { title }, fill("task_reminder", { title: "Passport" })],
    ["papers_closed", { title, approved: 3, fix: 0 }, fill("papers_closed_all", { title: "Passport" })],
    ["papers_closed", { title, approved: 2, fix: 1 }, fill("papers_closed", { title: "Passport", approved: 2, fix: 1 })],
    ["change_request_declined", {}, fill("change_request_declined")],
    ["staff_sent", { title }, fill("staff_sent", { title: "Passport" })],
    ["staff_confirmed", { title }, fill("staff_confirmed", { title: "Passport" })],
    ["booking_staff_booked", { startsAt }, fill("booking_staff_booked", { startsAt: at })],
    ["booking_staff_moved", { startsAt }, fill("booking_staff_moved", { startsAt: at })],
    ["booking_staff_cancelled", { startsAt }, fill("booking_staff_cancelled", { startsAt: at })],
    ["booking_staff_practice", { startsAt }, fill("booking_staff_practice", { startsAt: at })],
    ["booking_completed", { startsAt }, fill("booking_completed")],
    ["booking_no_show", { startsAt }, fill("booking_no_show")],
  ];
  cases.push(["staff_confirmed", { title }, fill("staff_confirmed_hospital", { title: "Passport" }), { kind: "task", stepKey: "tb-test" }]);
  for (const [code, payload, expected, target] of cases) assert.equal(studentPushBody(code, payload, target), expected, code);
});
