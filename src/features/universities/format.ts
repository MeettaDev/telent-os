const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// Plain "YYYY-MM-DD" strings, printed by hand (no Date or Intl) so server and client agree in every locale.
export function formatDate(value: string | null) {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return "—";
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

export function formatKrw(value: number | null) {
  return value === null ? "—" : "₩" + value.toLocaleString("en-US");
}

// Catalog codes (routes, degrees, levels) map to dictionary labels; unknown codes show as stored.
export function label(map: object, code: string | null) {
  if (!code) return "—";
  return (map as Record<string, string>)[code] ?? code;
}

// Skeleton rows match what the page will show: fewer on the last page once the total is known.
export function skeletonRows(
  page: number,
  pageSize: number,
  total: number | null,
) {
  if (total === null) return pageSize;
  return Math.max(1, Math.min(pageSize, total - (page - 1) * pageSize));
}

// A stored timestamp shows as its Myanmar (Asia/Yangon) calendar day.
const yangonDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yangon" });
export function formatTimestamp(iso: string | null) {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "—"
    : formatDate(yangonDay.format(date));
}
