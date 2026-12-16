import assert from "node:assert/strict";
import test from "node:test";
import { dictionaries } from "@/common/i18n/dictionaries";
import { notificationHref } from "./notification-target";
import { messageText, notificationText, timeAgo } from "./notification-text";

const en = dictionaries.en.notifications;
const my = dictionaries.my.notifications;
const item = (eventCode: string, params: Record<string, unknown>, target: Record<string, unknown> = {}) => ({
  id: "1",
  eventCode,
  studentId: 7,
  studentName: "Mya",
  params,
  target,
  createdAt: "2026-12-10T03:00:00.000Z",
  read: false,
});

test("rows read in English and Myanmar with the student and title", () => {
  const row = item("evidence_received", { title: { en: "Passport", mm: "ပတ်စပို့" } });
  assert.equal(notificationText(row, en, "en"), "Mya sent Passport for review");
  assert.match(notificationText(row, my, "my"), /ပတ်စပို့/);
  assert.equal(messageText("Mya", en), "Mya sent a message");
});

test("an unknown event still reads, a missing title falls back", () => {
  assert.equal(notificationText(item("future", {}), en, "en"), "Mya has a new update");
  assert.equal(notificationText(item("evidence_received", {}), en, "en"), "Mya sent a document for review");
});

test("time ago buckets", () => {
  const now = Date.parse("2026-12-10T12:00:00.000Z");
  assert.equal(timeAgo("2026-12-10T11:59:50.000Z", en.time, now), "Just now");
  assert.equal(timeAgo("2026-12-10T11:30:00.000Z", en.time, now), "30m ago");
  assert.equal(timeAgo("2026-12-10T09:00:00.000Z", en.time, now), "3h ago");
  assert.equal(timeAgo("2026-12-08T12:00:00.000Z", en.time, now), "2d ago");
  assert.equal(timeAgo("not a date", en.time, now), "");
});

test("targets: review opens its page, unknown opens the student", () => {
  assert.equal(notificationHref(item("evidence_received", {}, { kind: "review", stepKey: "passport-copy:upload" })), "/students/7/review/passport");
  assert.equal(notificationHref(item("change_requested", {}, { kind: "review", stepKey: "gone" })), "/students/7");
  // 35.4: a staff-added upload's send opens its review page; an unknown key on any other event opens the student.
  assert.equal(notificationHref(item("evidence_received", {}, { kind: "review", stepKey: "uat35-seed-upload" })), "/students/7/review/item-uat35-seed-upload");
  assert.equal(notificationHref(item("change_requested", {}, { kind: "review", stepKey: "uat35-seed-upload" })), "/students/7");
  assert.equal(notificationHref(item("change_requested", {}, { kind: "plan" })), "/students/7/plan");
  assert.equal(notificationHref(item("booking_student_booked", {}, { kind: "student" })), "/students/7");
});
