// The one banner state of the student detail page (feature doc 02.5, order from 02.7). Pure: the view passes `now`.

export type BannerKind =
  | "noJourney"
  | "confirmed"
  | "changeRequested"
  | "planSent"
  | "recordOutcome"
  | "planToWrite"
  | "consultationDone"
  | "booked"
  | "notBooked";

export type BannerButton = "openChecklist" | "openPlan" | "recordOutcome";

/** The slice of the detail read the banner needs. */
export type DetailBannerInput = {
  journey: object | null;
  /** Any pending change request on the journey. */
  changePending: boolean;
  /** The scheduled or delayed booking, if any. */
  openBooking: { startsAt: string } | null;
  /** The last completed booking (including a walk-in). */
  lastCompleted: object | null;
  /** The latest `completed` outcome row of that booking. */
  latestOutcome: { outcome: string | null } | null;
  /** The latest non-draft plan version: a draft counts as no plan; a replacement sent over a confirmed plan is "sent". */
  plan: { status: "sent" | "confirmed" } | null;
};

/** The status badge kinds: "recordOutcome" shows the Plan to write badge. */
export type BannerBadge = Exclude<BannerKind, "noJourney" | "recordOutcome">;

export type DetailBannerState = {
  kind: BannerKind;
  button: BannerButton | null;
  /** The status badge; none without a journey. */
  badge: BannerBadge | null;
};

const state = (
  kind: BannerKind,
  button: BannerButton | null = null,
): DetailBannerState => ({
  kind,
  button,
  badge: kind === "noJourney" ? null : kind === "recordOutcome" ? "planToWrite" : kind,
});

/** First match wins, in the order of the doc's banner table. */
export function detailBannerState(
  detail: DetailBannerInput,
  now: Date | number,
): DetailBannerState {
  if (!detail.journey) return state("noJourney");
  if (detail.plan?.status === "confirmed" && !detail.changePending)
    return state("confirmed", "openChecklist");
  if (detail.changePending && detail.plan)
    return state("changeRequested", "openPlan");
  if (detail.plan?.status === "sent") return state("planSent", "openPlan");
  if (detail.lastCompleted && !detail.latestOutcome) return state("recordOutcome", "recordOutcome");
  // Only Ready for a plan asks for a plan (user, 02 UAT 2026-12-03).
  if (detail.lastCompleted && detail.latestOutcome?.outcome === "ready_for_plan")
    return state("planToWrite", "openPlan");
  if (detail.lastCompleted) return state("consultationDone");
  if (detail.openBooking) {
    const started = Date.parse(detail.openBooking.startsAt) <= +now;
    return state("booked", started ? "recordOutcome" : null);
  }
  return state("notBooked");
}
