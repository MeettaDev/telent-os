// Mirrored in meetta-v3 src/features/chat/utils/ and telent-os src/features/inbox/lib/: keep both copies identical.
// Chat cards (13.3): event lines, the booking card and the introduction are Stream
// messages from the system user `meetta` carrying one typed payload under
// `meetta_event`. Apps render from the payload in the viewer's language; `text`
// is an English fallback. The same payload from any other sender is plain text.
import { z } from 'zod';

export const chatEventField = 'meetta_event';
export const chatEventAuthorId = 'meetta';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const iso = z.iso.datetime({ offset: true });
const mode = z.enum(['online', 'office']);
/** users.id of the staff member who caused it; the admin shows the current name from Neon, mobile never. */
const actorId = z.number().int().positive().optional();
/** Paper title as stored by staff/templates; empty `mm` shows the English. */
const title = z.object({ en: z.string().min(1).max(200), mm: z.string().max(200) });
const version = z.number().int().positive();

const booking = { bookingId: id, startsAt: iso, mode };
const paper = { attemptId: id, title, version };
const review = { ...paper, reviewId: id, actorId };

export const chatEventSchema = z.discriminatedUnion('kind', [
  /** Renders the "Consultation booked" line and the booking card (one message). */
  z.object({ kind: z.literal('consultation_booked'), ...booking, actorId }),
  /** `moveId`: the moved consultation_outcomes row (19.1); older lines have none. */
  z.object({ kind: z.literal('consultation_rescheduled'), ...booking, previousStartsAt: iso, moveId: id.optional(), actorId }),
  z.object({ kind: z.literal('consultation_cancelled'), ...booking, actorId }),
  z.object({ kind: z.literal('consultation_completed'), ...booking, actorId }),
  z.object({ kind: z.literal('consultation_no_show'), ...booking, actorId }),
  z.object({ kind: z.literal('plan_sent'), journeyId: id, version, actorId }),
  z.object({ kind: z.literal('plan_confirmed'), journeyId: id, version, actorId }),
  z.object({ kind: z.literal('plan_change_requested'), requestId: id, journeyId: id, version }),
  z.object({ kind: z.literal('change_request_declined'), requestId: id, journeyId: id, actorId }),
  z.object({ kind: z.literal('paper_received'), ...paper }),
  z.object({ kind: z.literal('paper_approved'), ...review }),
  z.object({ kind: z.literal('paper_fix_requested'), ...review }),
  /** Once per student (tried with every booking until Stream takes it); wording lives in each app. */
  z.object({ kind: z.literal('introduction'), studentId: z.number().int().positive(), ...booking }),
]);

export type ChatEvent = z.infer<typeof chatEventSchema>;
export type ChatEventKind = ChatEvent['kind'];

const epochSeconds = (value: string) => Math.floor(Date.parse(value) / 1000);

/**
 * The base of the fixed Stream message id; the server appends `-<HMAC of the base>`
 * (server-only, like the welcome) so a student can't take an id ahead of the server.
 */
export function chatEventBaseId(event: ChatEvent): string {
  switch (event.kind) {
    case 'consultation_booked':
      return `event-booking-${event.bookingId}-booked`;
    case 'consultation_rescheduled':
      // One line per move (A→B→A→B: three lines); older lines without moveId keyed on the new time.
      return `event-booking-${event.bookingId}-moved-${event.moveId ?? epochSeconds(event.startsAt)}`;
    case 'consultation_cancelled':
      return `event-booking-${event.bookingId}-cancelled`;
    case 'consultation_completed':
      return `event-booking-${event.bookingId}-completed`;
    case 'consultation_no_show':
      return `event-booking-${event.bookingId}-no_show`;
    case 'plan_sent':
      return `event-plan-${event.journeyId}-v${event.version}-sent`;
    case 'plan_confirmed':
      return `event-plan-${event.journeyId}-v${event.version}-confirmed`;
    case 'plan_change_requested':
      return `event-change-${event.requestId}-requested`;
    case 'change_request_declined':
      return `event-change-${event.requestId}-declined`;
    case 'paper_received':
      return `event-evidence-${event.attemptId}-received`;
    case 'paper_approved':
      return `event-review-${event.reviewId}-approved`;
    case 'paper_fix_requested':
      return `event-review-${event.reviewId}-fix`;
    case 'introduction':
      return `event-intro-${event.studentId}`;
  }
}

const enDate = (value: string) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Yangon',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));

/** English plain-text fallback stored as the message `text` (no staff name). */
export function chatEventFallbackText(event: ChatEvent): string {
  switch (event.kind) {
    case 'consultation_booked':
      return `Consultation booked · ${enDate(event.startsAt)} · ${event.mode === 'online' ? 'Online' : 'At the Yangon office'}`;
    case 'consultation_rescheduled':
      return `Consultation moved to ${enDate(event.startsAt)}`;
    case 'consultation_cancelled':
      return 'Consultation cancelled';
    case 'consultation_completed':
      return 'Consultation completed';
    case 'consultation_no_show':
      return 'Consultation missed';
    case 'plan_sent':
      return 'Your plan was sent';
    case 'plan_confirmed':
      return 'Plan confirmed';
    case 'plan_change_requested':
      return 'Plan change requested';
    case 'change_request_declined':
      return 'Your plan change request was declined.';
    case 'paper_received':
      return `${event.title.en} v${event.version} received`;
    case 'paper_approved':
      return `${event.title.en} approved`;
    case 'paper_fix_requested':
      return `${event.title.en} · needs a fix`;
    case 'introduction':
      return `Your consultation is on ${enDate(event.startsAt)}. You can write your questions here before the call.`;
  }
}

/** A Stream message as stream-chat v10 returns it: custom fields sit under `custom`. */
export type ChatEventMessageLike = {
  user?: { id?: string } | null;
  custom?: { [chatEventField]?: unknown } | null;
  /** Never at the top level in v10: a type carrying one there doesn't compile here. */
  [chatEventField]?: never;
};

/**
 * The one definition of an event message: `meetta` sent it and it carries the event
 * field under `custom`, valid or not. Never Waiting, never a preview; not unread unless
 * it is the introduction. Fits stream-chat v10 and node-sdk messages alike.
 */
export function isMeettaEvent(message: ChatEventMessageLike): boolean {
  return message.user?.id === chatEventAuthorId && message.custom?.[chatEventField] !== undefined;
}

/** The parsed event only when `meetta` sent it and the payload is valid; anything else renders as plain text. */
export function chatEventOf(message: ChatEventMessageLike): ChatEvent | null {
  if (message.user?.id !== chatEventAuthorId) return null;
  const parsed = chatEventSchema.safeParse(message.custom?.[chatEventField]);
  return parsed.success ? parsed.data : null;
}
