// Which booking pills the student page offers (36.5): pure, so node --test covers it.
export type BookingFacts = {
  openBooking: { id: string; startsAt: string } | null;
  openPractice: { id: string; startsAt: string } | null;
  /** The active checklist's school-interview step; null when there is none. */
  practice: { stepStatus: string; done: boolean } | null;
};

export type PracticePill = "bookPractice" | "movePractice" | "cancelBooking";

/** The interview-practice row's pills: Book (nothing open, step current, not done), Move (open practice, same rule), Cancel (open practice, any time). */
export function practicePills(s: BookingFacts): PracticePill[] {
  const stepOpen = s.practice?.stepStatus === "current" && !s.practice.done;
  if (s.openPractice) return [...(stepOpen ? (["movePractice"] as const) : []), "cancelBooking"];
  return stepOpen && !s.openBooking ? ["bookPractice"] : [];
}

/** The consultation's Cancel pill: any open call, any time. */
export const consultationCanCancel = (s: Pick<BookingFacts, "openBooking">) => s.openBooking !== null;
