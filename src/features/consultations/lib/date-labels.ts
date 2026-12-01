import type { Dictionary } from "@/common/i18n/dictionaries";

type Names = Dictionary["consultations"];

const parts = (date: string) => {
  const parsed = new Date(date + "T00:00:00Z");
  return {
    weekday: parsed.getUTCDay(),
    month: parsed.getUTCMonth(),
    day: parsed.getUTCDate(),
    year: parsed.getUTCFullYear(),
  };
};

/** "Wed, Dec 2" style label from dictionary names (browser Intl data for Myanmar is unreliable). */
export function dayTitle(date: string, t: Names, full = false) {
  const p = parts(date);
  const names = full ? t.weekdays : t.weekdaysShort;
  return `${names[p.weekday]}, ${t.months[p.month]} ${p.day}`;
}

export function monthTitle(month: string, t: Names) {
  const p = parts(`${month}-01`);
  return `${t.months[p.month]} ${p.year}`;
}
