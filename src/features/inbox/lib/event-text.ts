import type { ChatEvent } from "./chat-events";
import { whenLabel } from "./format";

type Words = Record<string, unknown>;

const keys = {
  consultation_booked: "eventBooked",
  consultation_rescheduled: "eventRescheduled",
  consultation_cancelled: "eventCancelled",
  consultation_completed: "eventCompleted",
  consultation_no_show: "eventNoShow",
  plan_sent: "eventPlanSent",
  plan_confirmed: "eventPlanConfirmed",
  plan_change_requested: "eventPlanChangeRequested",
  change_request_declined: "eventChangeDeclined",
  paper_received: "eventPaperReceived",
  paper_approved: "eventPaperApproved",
  paper_fix_requested: "eventPaperNeedsFix",
  introduction: "eventIntroduction",
} as const;

/**
 * The event as one sentence in the staff member's language, Yangon time. With a staff action it
 * uses the `...By` wording and puts the name inside the sentence (Myanmar word order differs);
 * `actor` looks up the current name from the actor id; an unknown one reads "A staff member".
 */
export function eventText(event: ChatEvent, t: Words, locale: "en" | "my", actor?: (id: number) => string | undefined): string {
  const key = keys[event.kind];
  const id = "actorId" in event ? event.actorId : undefined;
  const by = id !== undefined && `${key}By` in t;
  const title = "title" in event ? ((locale === "my" && event.title.mm) || event.title.en) : "";
  const paper = event.kind === "paper_received" ? `${title} v${event.version}` : title;
  const when = "startsAt" in event ? whenLabel(event.startsAt, locale) : "";
  return String(t[by ? `${key}By` : key] ?? "")
    .replace("{name}", by ? (actor?.(id) ?? String(t.staffMember)) : "")
    .replace("{when}", when)
    .replace("{paper}", paper);
}
