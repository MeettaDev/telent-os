/** "Someone already changed this" codes: toast, refetch and close. The rest stay inline in the dialog. */
export const conflictCodes: ReadonlySet<string> = new Set([
  "NOT_CANCELLABLE",
  "BOOKING_CHANGED",
  "NOT_FOUND",
  "NOT_PRACTICE",
  "BUSY",
  "STALE_PLAN",
  // A request appeared while the Log dialog was open: the panel now shows it.
  "CHANGE_PENDING",
]);
