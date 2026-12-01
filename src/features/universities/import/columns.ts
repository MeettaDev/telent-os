import { z } from "zod";

// 17.5 bulk upload and export: the one column list. It drives the example files, the reader,
// the mapping guess and the export. Client-safe (the upload dialog uses it). Value rules are the
// 17.3 zod schemas in catalog-schemas.ts.

/**
 * kind: how the reader turns a cell into a value. list cells split on new line or ; and may
 * come from more than one file column. group "program": a row with all of these blank adds the
 * university with no programs.
 */
export const IMPORT_COLUMNS = [
  {
    key: "universityName",
    field: "name",
    header: "University name",
    group: "university",
    kind: "text",
    required: true,
    aliases: ["university", "name", "school", "school name", "english name"],
  },
  {
    key: "nameKo",
    field: "nameKo",
    header: "Korean name",
    group: "university",
    kind: "text",
    aliases: [
      "korean",
      "name ko",
      "korean university name",
      "대학명",
      "학교명",
    ],
  },
  {
    key: "city",
    field: "city",
    header: "City",
    group: "university",
    kind: "text",
    aliases: ["location"],
  },
  {
    key: "region",
    field: "region",
    header: "Region",
    group: "university",
    kind: "region",
    required: true,
    aliases: ["area", "capital or regional"],
  },
  {
    key: "ownership",
    field: "ownership",
    header: "Ownership",
    group: "university",
    kind: "ownership",
    aliases: ["public private", "public or private"],
  },
  {
    key: "regionalVisa",
    field: "regionalVisa",
    header: "Regional visa",
    group: "university",
    kind: "yesNo",
    aliases: ["regional visa university"],
  },
  {
    key: "program",
    field: "name",
    header: "Program",
    group: "program",
    kind: "text",
    aliases: ["program name", "course", "course name"],
  },
  {
    key: "route",
    field: "routeId",
    header: "Route",
    group: "program",
    kind: "text",
    aliases: ["route code", "track"],
  },
  {
    key: "visa",
    field: "visa",
    schema: "visaId",
    header: "Visa",
    group: "program",
    kind: "text",
    aliases: ["visa code", "visa type"],
  },
  {
    key: "degree",
    field: "degree",
    header: "Degree",
    group: "program",
    kind: "degree",
    aliases: ["degree level"],
  },
  {
    key: "departments",
    field: "departments",
    header: "Departments",
    group: "program",
    kind: "list",
    aliases: ["department", "dept", "depts", "major", "majors"],
  },
  {
    key: "fields",
    field: "fields",
    header: "Fields",
    group: "program",
    kind: "list",
    aliases: ["field", "field code", "field codes"],
  },
  {
    key: "topikRequirement",
    field: "topikRequirement",
    header: "TOPIK requirement",
    group: "program",
    kind: "text",
    aliases: ["topik", "korean requirement", "language requirement"],
  },
  {
    key: "minTopik",
    field: "minTopik",
    header: "Min TOPIK",
    group: "program",
    kind: "number",
    aliases: ["minimum topik", "topik min", "topik level"],
  },
  {
    key: "bankProofKrw",
    field: "bankProofKrw",
    header: "Bank proof (KRW)",
    group: "program",
    kind: "number",
    aliases: ["bank proof", "bank balance", "financial proof"],
  },
  {
    key: "tuitionKrw",
    field: "tuitionKrw",
    header: "Tuition (KRW)",
    group: "program",
    kind: "number",
    aliases: ["tuition", "tuition fee"],
  },
  {
    key: "applicationFeeKrw",
    field: "applicationFeeKrw",
    header: "Application fee (KRW)",
    group: "program",
    kind: "number",
    aliases: ["application fee", "app fee"],
  },
  {
    key: "deadline",
    field: "deadline",
    header: "Deadline",
    group: "program",
    kind: "date",
    aliases: ["application deadline", "due date"],
  },
  {
    key: "rounds",
    field: "rounds",
    header: "Rounds",
    group: "program",
    kind: "text",
    aliases: ["application rounds"],
  },
  {
    key: "selection",
    field: "selection",
    header: "Selection",
    group: "program",
    kind: "text",
    aliases: ["selection method", "screening"],
  },
  {
    key: "length",
    field: "length",
    header: "Length",
    group: "program",
    kind: "text",
    aliases: ["duration", "program length"],
  },
  {
    key: "seats",
    field: "seats",
    header: "Seats",
    group: "program",
    kind: "number",
    aliases: ["quota", "capacity"],
  },
  {
    key: "source",
    field: "source",
    header: "Source",
    group: "program",
    kind: "text",
    aliases: ["reference"],
  },
  {
    key: "note",
    field: "note",
    header: "Note",
    group: "program",
    kind: "text",
    aliases: ["notes", "remarks", "comment", "comments"],
  },
] as const satisfies readonly {
  key: string;
  /** The value's name in the export records and the checks' facts/program values. */
  field: string;
  /** The 17.3 schema key, when it differs from field (visa: the code here, the id there). */
  schema?: string;
  header: string;
  group: "university" | "program";
  kind:
    | "text"
    | "region"
    | "ownership"
    | "yesNo"
    | "degree"
    | "list"
    | "number"
    | "date";
  required?: true;
  aliases: readonly string[];
}[];

export type ImportColumn = (typeof IMPORT_COLUMNS)[number];
export type ImportColumnKey = ImportColumn["key"];
/** One entry per file column, in file order: our field, or null = Ignore. */
export type ImportMapping = (ImportColumnKey | null)[];

export const IMPORT_COLUMN_KEYS = IMPORT_COLUMNS.map(
  (column) => column.key,
) as [ImportColumnKey, ...ImportColumnKey[]];
/** Must be mapped before Next (University name, Region). */
export const REQUIRED_COLUMN_KEYS = IMPORT_COLUMNS.filter(
  (column) => "required" in column,
).map((column) => column.key);
/** May be mapped from more than one file column (Departments, Fields). */
export const LIST_COLUMN_KEYS: readonly ImportColumnKey[] =
  IMPORT_COLUMNS.filter((column) => column.kind === "list").map(
    (column) => column.key,
  );

/** Lowercase letters and digits only (any script): "Bank proof (KRW)" → "bankproofkrw". */
export function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

const lookup = new Map<string, ImportColumnKey>();
for (const column of IMPORT_COLUMNS)
  for (const name of [column.header, column.key, ...column.aliases])
    if (!lookup.has(normalizeHeader(name)))
      lookup.set(normalizeHeader(name), column.key);

/** Our field for a file header, or null. "Dept 1", "Field2" map to the list columns. */
export function guessColumn(header: string): ImportColumnKey | null {
  const normalized = normalizeHeader(header);
  const exact = lookup.get(normalized);
  if (exact) return exact;
  const numbered = lookup.get(normalized.replace(/\d+$/, ""));
  return numbered && LIST_COLUMN_KEYS.includes(numbered) ? numbered : null;
}

/** A guess for every header; a single field goes to its first matching column only. */
export function guessMapping(headers: readonly string[]): ImportMapping {
  const used = new Set<ImportColumnKey>();
  return headers.map((header) => {
    const key = guessColumn(header);
    if (!key) return null;
    if (used.has(key) && !LIST_COLUMN_KEYS.includes(key)) return null;
    used.add(key);
    return key;
  });
}

export type MappingCheck =
  | { ok: true; mapping: ImportMapping }
  | { ok: false; error: "MAPPING_INVALID" }
  | {
      ok: false;
      error: "MAPPING_MISSING_REQUIRED";
      missing: ImportColumnKey[];
    };

const mappingSchema = z.array(z.enum(IMPORT_COLUMN_KEYS).nullable());

/** The mapping the client sent: one entry per file column, known keys, singles once, required mapped. */
export function checkMapping(
  value: unknown,
  columnCount: number,
): MappingCheck {
  const parsed = mappingSchema.length(columnCount).safeParse(value);
  if (!parsed.success) return { ok: false, error: "MAPPING_INVALID" };
  const mapping: ImportMapping = parsed.data;
  const singles = mapping.filter(
    (key): key is ImportColumnKey =>
      key !== null && !LIST_COLUMN_KEYS.includes(key),
  );
  if (new Set(singles).size !== singles.length)
    return { ok: false, error: "MAPPING_INVALID" };
  const missing = REQUIRED_COLUMN_KEYS.filter((key) => !mapping.includes(key));
  if (missing.length)
    return { ok: false, error: "MAPPING_MISSING_REQUIRED", missing };
  return { ok: true, mapping };
}
