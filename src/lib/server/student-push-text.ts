import "server-only";
import { prop } from "./pg-errors";

// 27.1 push text (meetta-v3 docs/features/27-direct-pushes-remind.md, Push message): English on both
// platforms, built from the row's event_code and payload. The Notifications row keeps the student's
// language; these strings mirror the app's en.json notifications.events.

/** "Mon, Dec 14, 3:30 PM" on the Asia/Yangon clock (the app's formatStartsAt), or null. */
function yangonStart(iso: unknown) {
  const date = typeof iso === "string" ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Yangon",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

const count = (value: unknown) => (typeof value === "number" && Number.isInteger(value) ? value : 0);

/** The push body for a student row (36.4: `target` picks the hospital variant), or null when the event has no push text. */
export function studentPushBody(eventCode: string, payload: unknown, target?: unknown): string | null {
  const en = prop(prop(payload, "title"), "en");
  const title = typeof en === "string" && en ? en : "Your document";
  switch (eventCode) {
    case "plan_sent":
      return count(prop(payload, "planVersion")) > 1
        ? "Your counselor sent an updated plan"
        : "Your counselor sent your plan";
    case "review_approved":
      return `${title} was approved`;
    case "review_fix":
      return `${title} needs a fix`;
    case "papers_closed": {
      const fix = count(prop(payload, "fix"));
      return fix === 0
        ? `${title}: all papers approved`
        : `${title}: ${count(prop(payload, "approved"))} approved, ${fix} need a fix`;
    }
    case "change_request_declined":
      return "Your plan change request was declined";
    case "booking_staff_booked":
    case "booking_staff_moved":
    case "booking_staff_cancelled":
    case "booking_staff_practice": {
      const at = yangonStart(prop(payload, "startsAt"));
      if (!at) return null;
      return {
        booking_staff_booked: `Your call is booked for ${at}`,
        booking_staff_moved: `Your call moved to ${at}`,
        // 36.5: a staff cancel (any purpose) and a staff practice booking or move.
        booking_staff_cancelled: `Meetta cancelled your booking on ${at}`,
        booking_staff_practice: `Meetta booked your interview practice for ${at}`,
      }[eventCode];
    }
    case "booking_completed":
      return "Your call is marked as completed";
    case "booking_no_show":
      return "Your call was marked as missed";
    // 36.2: a staff send on a complete-on-send step.
    case "staff_sent":
      return `Meetta sent your ${title}`;
    // 36.4: a staff confirm or choice; tb-test is the hospital choice.
    case "staff_confirmed":
      return prop(target, "stepKey") === "tb-test" ? `Meetta chose your hospital for ${title}` : `Meetta confirmed your ${title}`;
    case "task_reminder":
      return `Reminder: ${title} is waiting for you`;
    default:
      return null;
  }
}
