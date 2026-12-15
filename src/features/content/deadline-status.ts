// 30.1 deadline status: the one rule for the OS form, the list and the website (Yangon dates, YYYY-MM-DD).
// Closed when today > deadline; Closing soon when deadline - 7 <= today <= deadline; Upcoming when
// today < applications open; Applications open when open <= today, or no open date and a deadline.

export type DeadlineStatus = "upcoming" | "open" | "closing_soon" | "closed";

/** The date `days` before a YYYY-MM-DD date. */
function minusDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** `today` is Yangon today (yangonToday()); null when the item has no dates. */
export function deadlineStatus(
  dates: { applicationsOpenOn: string | null; deadlineOn: string | null },
  today: string,
): DeadlineStatus | null {
  const { applicationsOpenOn: open, deadlineOn: deadline } = dates;
  if (deadline !== null) {
    if (today > deadline) return "closed";
    if (today >= minusDays(deadline, 7)) return "closing_soon";
  }
  if (open !== null) return today < open ? "upcoming" : "open";
  return deadline !== null ? "open" : null;
}
