import assert from "node:assert/strict";
import { test } from "node:test";
import en from "../../../common/i18n/dictionaries/en.json";
import my from "../../../common/i18n/dictionaries/my.json";
import type { ChatEvent } from "./chat-events";
import { eventText } from "./event-text";

const at = "2026-08-12T03:00:00.000Z"; // Wed 09:30 in Yangon
const base = { bookingId: "b1", startsAt: at, mode: "online" as const };
const title = { en: "Father's NRC", mm: "" };
const name = (id: number) => (id === 3 ? "Hsu Wai" : undefined);
const t = en.inboxWorkspace;

const cases: [ChatEvent, string][] = [
  [{ kind: "consultation_booked", ...base }, "Consultation booked"],
  [{ kind: "consultation_booked", ...base, actorId: 3 }, "Hsu Wai booked the consultation"],
  [{ kind: "consultation_rescheduled", ...base, previousStartsAt: at, actorId: 3 }, "Hsu Wai moved the consultation to Wed, Aug 12 · 09:30"],
  [{ kind: "consultation_cancelled", ...base }, "Consultation cancelled"],
  [{ kind: "consultation_completed", ...base, actorId: 3 }, "Hsu Wai marked the consultation complete"],
  [{ kind: "consultation_no_show", ...base, actorId: 3 }, "Hsu Wai marked the consultation as a no-show"],
  [{ kind: "plan_sent", journeyId: "j", version: 1, actorId: 3 }, "Hsu Wai sent the plan"],
  [{ kind: "plan_confirmed", journeyId: "j", version: 1 }, "Plan confirmed"],
  [{ kind: "plan_change_requested", requestId: "r", journeyId: "j", version: 1 }, "Plan change requested"],
  [{ kind: "paper_received", attemptId: "a", title, version: 2 }, "Father's NRC v2 received"],
  [{ kind: "paper_approved", attemptId: "a", reviewId: "r", title, version: 2, actorId: 3 }, "Hsu Wai approved Father's NRC"],
  [{ kind: "paper_fix_requested", attemptId: "a", reviewId: "r", title, version: 2, actorId: 3 }, "Hsu Wai asked for a fix to Father's NRC"],
];

test("every kind reads in English, with the staff name where staff acted", () => {
  for (const [event, text] of cases) assert.equal(eventText(event, t, "en", name), text, event.kind);
});

test("an unknown staff id reads as a staff member", () => {
  const event: ChatEvent = { kind: "consultation_completed", ...base, actorId: 99 };
  assert.equal(eventText(event, t, "en", name), "A staff member marked the consultation complete");
});

test("an empty Myanmar title shows the English one; a Myanmar title wins in Myanmar", () => {
  const received = { kind: "paper_received", attemptId: "a", title, version: 1 } as const;
  assert.match(eventText(received, my.inboxWorkspace, "my"), /Father's NRC v1/);
  assert.match(eventText({ ...received, title: { en: "NRC", mm: "မှတ်ပုံတင်" } }, my.inboxWorkspace, "my"), /မှတ်ပုံတင် v1/);
});
