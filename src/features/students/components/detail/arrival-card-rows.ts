import type { Dictionary } from "@/common/i18n/dictionaries";
import type { ArrivalCase } from "@/lib/server/arrival-case";
import type { WorkflowStatus } from "@/shared/checklist/status";
import type { SendBlock } from "@/lib/server/staff-upload-steps";
import type { ArrivalRowView } from "./ArrivalCard";

// What the Arrival card shows (feature doc 12.1, "Card rows"): one row per step, derived from the
// case the server sent. Pure, so node --test covers it. Dates: Korea time once the student
// arrived, Yangon before; stored flight dates and times show as stored.

type T = Dictionary["studentWorkspace"]["arrival"];
type Badge = keyof T["badge"];

const badgeOf = {
  locked: "locked",
  current: "todo",
  submitted: "checking",
  changes_requested: "fixNeeded",
  completed: "done",
} as const satisfies Record<WorkflowStatus, Badge>;

const variant = {
  locked: "secondary",
  todo: "warning",
  checking: "tint",
  fixNeeded: "destructive",
  done: "success",
  saved: "tint",
  waiting: "secondary",
} as const satisfies Record<Badge, ArrivalRowView["badge"]["variant"]>;

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");

export type ArrivalRowOptions = {
  c: ArrivalCase;
  studentId: number;
  t: T;
  locale: "en" | "my";
  /** Opens the flight details dialog from the element that was clicked. */
  openFlight: (element: HTMLElement) => void;
  /** 36.2: the "Send for student" pill's text, and what it opens (the ticket, dorm or ARC row). */
  sendLabel: string;
  openSend: (row: SendRow, element: HTMLElement) => void;
  /** 36.4: the "Confirm for student" pill's text, and what it opens (the Before flight or Confirm arrival row). */
  confirmLabel: string;
  openConfirm: (row: ConfirmRow, element: HTMLElement) => void;
};

export type SendRow = "ticket" | "dorm" | "arc";
export type ConfirmRow = "beforeFlight" | "arrived";

export function arrivalRows({ c, studentId, t, openFlight, sendLabel, openSend, confirmLabel, openConfirm }: ArrivalRowOptions): ArrivalRowView[] {
  const { bookFlight, beforeFlight, confirmArrival, schoolCheckIn, alienRegistration } = c.steps;
  const tag = "en-GB";
  const arrived = confirmArrival?.status === "completed" ? confirmArrival.completedAt : null;
  const zone = arrived ? "Asia/Seoul" : "Asia/Yangon";
  const day = (iso: string) => new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: zone }).format(new Date(iso));
  // A stored YYYY-MM-DD day, as stored.
  const stored = (date: string) => new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  const when = (date?: string, time?: string) => (date ? [stored(date), time].filter(Boolean).join(" ") : null);
  const label = (action: string, row: string) => fill(t.actionLabel, { action, row });
  const view = (documentId: string, row: string, text: string) => ({
    label: text,
    ariaLabel: label(text, row),
    href: `/students/${studentId}/review/${documentId}`,
  });
  const badge = (key: Badge) => ({ label: t.badge[key], variant: variant[key] });
  const status = (step: { status: WorkflowStatus } | null) => badge(step ? badgeOf[step.status] : "locked");

  const confirmPill = (key: ConfirmRow, title: string, step: { status: WorkflowStatus }) =>
    step.status === "current"
      ? { label: confirmLabel, ariaLabel: label(confirmLabel, title), onClick: (element: HTMLElement) => openConfirm(key, element) }
      : null;

  const rows: ArrivalRowView[] = [];
  const upload = (
    key: "ticket" | "dorm" | "arc",
    step: { stepId: string; status: WorkflowStatus; documentId: string; latestAttempt: { submittedAt: string } | null; send: SendBlock | null },
    text: string,
    extra: string | null,
    viewLabel: string,
  ) => {
    const title = t.rows[key];
    const sentAt = step.latestAttempt?.submittedAt ?? null;
    const detail = sentAt ? fill(t.detail.sent, { date: day(sentAt) }) : (extra ?? t.detail.notSent);
    rows.push({
      key,
      stepId: step.stepId,
      status: step.status,
      title,
      detail: text ? `${detail} · ${text}` : detail,
      badge: status(step),
      action: step.latestAttempt
        ? view(step.documentId, title, viewLabel)
        : step.send
          ? { label: sendLabel, ariaLabel: label(sendLabel, title), onClick: (element: HTMLElement) => openSend(key, element) }
          : null,
    });
  };

  if (bookFlight) {
    upload("ticket", bookFlight, "", null, t.actions.viewTicket);
    const it = c.itinerary?.details;
    const leave = when(it?.departOn, it?.departTime);
    const land = when(it?.landOn, it?.landTime);
    const title = t.rows.flight;
    const action = c.itinerary ? t.actions.changeFlight : t.actions.addFlight;
    rows.push({
      key: "flight",
      stepId: bookFlight.stepId,
      status: bookFlight.status,
      title,
      detail:
        [leave && fill(t.detail.leaves, { when: leave }), land && fill(t.detail.lands, { when: land })].filter(Boolean).join(" · ") ||
        t.detail.notAdded,
      badge: badge(it && Object.keys(it).length > 0 ? "saved" : "waiting"),
      action: { label: action, ariaLabel: label(action, title), onClick: openFlight },
    });
  }
  if (beforeFlight)
    rows.push({
      key: "beforeFlight",
      stepId: beforeFlight.stepId,
      status: beforeFlight.status,
      title: t.rows.beforeFlight,
      detail: beforeFlight.completedAt ? fill(t.detail.done, { date: day(beforeFlight.completedAt) }) : t.detail.waiting,
      badge: status(beforeFlight),
      action: confirmPill("beforeFlight", t.rows.beforeFlight, beforeFlight),
    });
  if (confirmArrival) {
    const time = arrived
      ? new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }).format(new Date(arrived))
      : null;
    rows.push({
      key: "arrived",
      stepId: confirmArrival.stepId,
      status: confirmArrival.status,
      title: t.rows.arrived,
      detail: arrived && time ? fill(t.detail.arrived, { date: day(arrived), time }) : t.detail.waiting,
      badge: status(confirmArrival),
      action: confirmPill("arrived", t.rows.arrived, confirmArrival),
    });
  }
  if (schoolCheckIn) {
    const orientation = c.itinerary?.details.orientationOn;
    upload("dorm", schoolCheckIn, orientation ? fill(t.detail.orientation, { date: stored(orientation) }) : "", null, t.actions.view);
  }
  if (alienRegistration) {
    const sent = alienRegistration.latestAttempt;
    const due = c.arcDueOn && !sent ? fill(t.detail.due, { date: stored(c.arcDueOn) }) : null;
    upload("arc", alienRegistration, "", due ?? (c.arcDueOn || sent ? null : t.detail.waiting), t.actions.view);
  }
  return rows;
}
