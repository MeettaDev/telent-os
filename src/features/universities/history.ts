import type { Dictionary } from "@/common/i18n/dictionaries";
import type { CatalogHistoryRow } from "./catalog-schemas";
import { formatDate, formatKrw, formatTimestamp, label } from "./format";

type Format = "text" | "date" | "krw" | "list" | "bool" | "retired";
type LabelMap = "region" | "ownership" | "routes" | "degrees" | "fields";

// The only keys the History card shows, in the dialogs' order (university, then program). Anything else is skipped.
export const HISTORY_KEYS: readonly {
  key: string;
  format: Format;
  map?: LabelMap;
}[] = [
  { key: "name", format: "text" },
  { key: "nameKo", format: "text" },
  { key: "city", format: "text" },
  { key: "region", format: "text", map: "region" },
  { key: "ownership", format: "text", map: "ownership" },
  { key: "regionalVisa", format: "bool" },
  { key: "intakeLabel", format: "text" },
  { key: "applicationOpens", format: "date" },
  { key: "applicationCloses", format: "date" },
  { key: "interviewNote", format: "text" },
  { key: "resultNote", format: "text" },
  { key: "tuitionDeadlineNote", format: "text" },
  { key: "admissionCertificateNote", format: "text" },
  { key: "orientationNote", format: "text" },
  { key: "documents", format: "text" },
  { key: "legalization", format: "text" },
  { key: "contactOffice", format: "text" },
  { key: "contactChannel", format: "text" },
  { key: "contactLast", format: "text" },
  { key: "guidelineUrl", format: "text" },
  { key: "routeId", format: "text", map: "routes" },
  { key: "degree", format: "text", map: "degrees" },
  { key: "visaId", format: "text" },
  { key: "departments", format: "list" },
  { key: "fields", format: "list", map: "fields" },
  { key: "topikRequirement", format: "text" },
  { key: "minTopik", format: "text" },
  { key: "bankProofKrw", format: "krw" },
  { key: "tuitionKrw", format: "krw" },
  { key: "applicationFeeKrw", format: "krw" },
  { key: "deadline", format: "date" },
  { key: "rounds", format: "text" },
  { key: "selection", format: "text" },
  { key: "confirmed", format: "bool" },
  { key: "checkedAt", format: "date" },
  { key: "source", format: "text" },
  { key: "note", format: "text" },
  { key: "retiredAt", format: "retired" },
];

/** One pass over the template; values are inserted as-is, so `$&` or `{after}` in a value shows as typed. */
export function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? values[name] : match,
  );
}

export type HistoryLine =
  | { kind: "change"; label: string; before: string; after: string }
  | { kind: "text"; text: string };

const shorten = (text: string) =>
  text.length > 80 ? text.slice(0, 77) + "…" : text;

/** The changes one history row shows, in the dialogs' order. */
export function historyLines(
  row: Pick<CatalogHistoryRow, "before" | "after">,
  dictionary: Dictionary,
  /** Route names by id (stored names over the dictionary); pass the dictionary names when there are no stored ones. */
  routeNames: Readonly<Record<string, string>>,
): HistoryLine[] {
  const t = dictionary.universityWorkspace;
  const d = t.detail;
  const { before, after } = row;
  if (!before) return [{ kind: "text", text: d.historyCreated }];
  // Photo rows hold only {photo: key | null}; no version, no field lines.
  if ("photo" in before || "photo" in after)
    return [
      {
        kind: "text",
        text: !before.photo
          ? d.historyPhotoAdded
          : !after.photo
            ? d.historyPhotoRemoved
            : d.historyPhotoReplaced,
      },
    ];

  const show = (
    entry: (typeof HISTORY_KEYS)[number],
    value: unknown,
  ): string => {
    const maps = {
      region: t.region,
      ownership: t.ownership,
      routes: routeNames,
      degrees: t.degrees,
      fields: t.fields,
    };
    const mapped = (v: string) =>
      entry.map ? label(maps[entry.map], v) : shorten(v);
    if (entry.format === "list") {
      const items = Array.isArray(value) ? value.map(String) : [];
      return items.length === 0
        ? entry.key === "fields"
          ? t.allFields
          : "—"
        : items.map(mapped).join(", ");
    }
    if (value === null || value === undefined || value === "") return "—";
    switch (entry.format) {
      case "bool":
        return value ? d.historyYes : d.historyNo;
      case "krw":
        return typeof value === "number" ? formatKrw(value) : "—";
      case "date":
        return typeof value !== "string"
          ? "—"
          : value.includes("T")
            ? formatTimestamp(value)
            : formatDate(value);
      default:
        return mapped(String(value));
    }
  };

  const lines: HistoryLine[] = [];
  for (const entry of HISTORY_KEYS) {
    const was = before[entry.key] ?? null;
    const now = after[entry.key] ?? null;
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    if (entry.format === "retired") {
      lines.push({
        kind: "text",
        text: now ? d.historyRetired : d.historyRestored,
      });
      continue;
    }
    lines.push({
      kind: "change",
      label: (d.historyFields as Record<string, string>)[entry.key],
      before: show(entry, was),
      after: show(entry, now),
    });
  }
  return lines;
}
