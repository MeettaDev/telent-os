// Yangon (UTC+6:30) calendar helpers for the Consultations page. Dates are YYYY-MM-DD, months YYYY-MM.

/** Yangon date (YYYY-MM-DD) of an instant in epoch milliseconds. */
export function yangonDate(ms: number) {
  return new Date(ms + 6.5 * 3_600_000).toISOString().slice(0, 10);
}

/** Today's Yangon date. */
export function yangonToday() {
  return yangonDate(Date.now());
}

/** Current Yangon month. */
export function currentYangonMonth() {
  return yangonToday().slice(0, 7);
}

export function addDays(date: string, days: number) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function shiftMonth(month: string, delta: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + delta, 1))
    .toISOString()
    .slice(0, 7);
}

/** Monday-first grid of dates covering whole weeks of the month. */
export function gridDays(month: string) {
  const first = `${month}-01`;
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(
    Date.UTC(+month.slice(0, 4), +month.slice(5), 0),
  ).getUTCDate();
  const total = Math.ceil((offset + daysInMonth) / 7) * 7;
  return Array.from({ length: total }, (_, index) =>
    addDays(first, index - offset),
  );
}
