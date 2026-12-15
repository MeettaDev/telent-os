import { z } from "zod";
import {
  degreeCodes,
  PAGE_FIELDS,
  programInputSchema,
  universityFieldsSchema,
  type Degree,
  type ProgramInput,
  type UniversityFields,
} from "../catalog-schemas";
import {
  IMPORT_COLUMNS,
  type ImportColumnKey,
  type ImportMapping,
} from "./columns";
import {
  IMPORT_MAX_CELL,
  type ImportCell,
  type ImportIssue,
  type ImportLine,
  type ImportPreview,
  type ImportSheet,
  type ImportWarning,
} from "./types";
import { listItems, matchField, normalizeName } from "./values";

// 17.5 checks: a parsed file + mapping + database lookups → the preview lines and, when nothing
// blocks, the plan the writer runs. Value rules are the 17.3 zod schemas; this file only turns
// cells into the values those schemas take.

/** What the checks need from the database. Names compare case-insensitively. */
export type ImportLookups = {
  /** University names already in the database that appear in the file. */
  existingNames: string[];
  /** routes.id */
  routes: string[];
  visas: { id: string; code: string }[];
  /** fields.field codes. */
  fields: string[];
  /** departments.name */
  departments: string[];
};

/** A program as the 17.3 writer takes it, plus the two columns its dialog does not edit. */
export type ImportProgram = ProgramInput & {
  length: string | null;
  seats: number | null;
};
export type ImportPlan = {
  fields: UniversityFields;
  programs: ImportProgram[];
}[];

const LENGTH_MAX = 50;
/** Issue values longer than this are cut (with …) in the preview. */
const VALUE_ECHO_MAX = 200;
const SEATS_MAX = 100_000;

const columnIndex = new Map<ImportColumnKey | null, number>(
  IMPORT_COLUMNS.map((column, i) => [column.key, i]),
);
const programKeys: readonly ImportColumnKey[] = IMPORT_COLUMNS.filter(
  (c) => c.group === "program",
).map((c) => c.key);
const emptyPage = Object.fromEntries(PAGE_FIELDS.map(({ key }) => [key, null]));

/** 17.3 schema keys → our columns, for zod issues (from the column list). */
const schemaPath = (
  group: "university" | "program",
): Record<string, ImportColumnKey> =>
  Object.fromEntries(
    IMPORT_COLUMNS.filter((c) => c.group === group).map((c) => [
      "schema" in c ? c.schema : c.field,
      c.key,
    ]),
  );
const universityPath = schemaPath("university");
const programPath = schemaPath("program");

type Column = (typeof IMPORT_COLUMNS)[number];
type UniversityColumn = Extract<Column, { group: "university" }>;
/** Program values compared across the rows of one program: all but its identity and lists. */
type ValueColumn = Exclude<
  Extract<Column, { group: "program" }>,
  { key: "program" | "route" | "departments" | "fields" }
>;
const universityColumns = IMPORT_COLUMNS.filter(
  (c): c is UniversityColumn => c.group === "university",
);
const programValueColumns = IMPORT_COLUMNS.filter(
  (c): c is ValueColumn =>
    c.group === "program" &&
    !["program", "route", "departments", "fields"].includes(c.key),
);

type Facts = {
  name: string;
  nameKo: string | null;
  city: string | null;
  region: UniversityFields["region"];
  ownership: UniversityFields["ownership"];
  regionalVisa: boolean;
};
/** Program values compared across the rows of one program (everything but the lists). */
type ProgramValues = Omit<ImportProgram, "departments" | "fields">;

type ParsedRow = {
  row: number;
  text: Partial<Record<ImportColumnKey, string>>;
  universityKey: string | null;
  facts: Facts;
  program:
    (ProgramValues & { routeText: string; visaCode: string | null }) | null;
  departments: string[];
  fields: string[];
  errors: ImportIssue[];
};

const lower = (text: string) => text.trim().toLowerCase();
/** Names (university, program, department) compare and store with spaces collapsed. */
const NAME_KEYS: readonly ImportColumnKey[] = ["universityName", "program"];

/**
 * Collects the mapped cells of one row: scalars as trimmed text, lists as items. A cell or item over
 * IMPORT_MAX_CELL characters is left out and reported in tooLong (its column), so no later check
 * works on it.
 */
function cellsOf(cells: ImportCell[], mapping: ImportMapping) {
  const text: Partial<Record<ImportColumnKey, string>> = {};
  const departments: string[] = [];
  const fields: string[] = [];
  const tooLong = new Map<ImportColumnKey, string>();
  const fits = (key: ImportColumnKey, value: string) => {
    if (value.length <= IMPORT_MAX_CELL) return true;
    if (!tooLong.has(key)) tooLong.set(key, value);
    return false;
  };
  mapping.forEach((key, i) => {
    const cell = cells[i] ?? "";
    if (!key) return;
    if (key === "departments" || key === "fields") {
      const items = listItems(cell).filter((item) => fits(key, item));
      if (key === "departments") departments.push(...items.map(normalizeName));
      else fields.push(...items);
      return;
    }
    const raw = (Array.isArray(cell) ? cell.join(", ") : cell).trim();
    if (!fits(key, raw)) return;
    text[key] = NAME_KEYS.includes(key) ? normalizeName(raw) : raw;
  });
  return { text, departments, fields, tooLong };
}

function parseRow(
  row: number,
  cells: ImportCell[],
  mapping: ImportMapping,
  lookups: ImportLookups,
): ParsedRow {
  const {
    text,
    departments,
    fields: fieldItems,
    tooLong,
  } = cellsOf(cells, mapping);
  const errors: ImportIssue[] = [...tooLong].map(([column, value]) => ({
    row,
    column,
    code: "INVALID_VALUE" as const,
    value,
  }));
  const issue = (
    column: ImportColumnKey,
    code: ImportIssue["code"],
    value?: string,
    hint?: string,
  ) =>
    errors.push({
      row,
      column,
      code,
      ...(value ? { value } : {}),
      ...(hint ? { hint } : {}),
    });
  const value = (key: ImportColumnKey) => text[key] || null;

  function choice<T extends string>(
    key: ImportColumnKey,
    options: readonly T[],
  ): T | null {
    const raw = value(key);
    if (raw === null) return null;
    const found = options.find((option) => option === lower(raw));
    if (!found) issue(key, "INVALID_VALUE", raw);
    return found ?? null;
  }
  function number(key: ImportColumnKey, pattern: RegExp): number | null {
    const raw = value(key);
    if (raw === null) return null;
    const plain = raw.replace(/[,\s]/g, "");
    if (!pattern.test(plain)) {
      issue(key, "INVALID_VALUE", raw);
      return null;
    }
    return Number(plain);
  }
  const whole = (key: ImportColumnKey) => number(key, /^\d{1,16}$/);

  // University facts.
  const name = value("universityName");
  if (name === null) {
    if (!tooLong.has("universityName")) issue("universityName", "REQUIRED");
  } else if (
    lookups.existingNames.some(
      (existing) => lower(normalizeName(existing)) === lower(name),
    )
  )
    issue("universityName", "NAME_EXISTS", name);
  if (value("region") === null && !tooLong.has("region"))
    issue("region", "REQUIRED");
  const region = choice("region", ["capital", "regional"] as const);
  const ownership = choice("ownership", ["public", "private"] as const);
  let regionalVisa = false;
  const visaText = value("regionalVisa");
  if (visaText !== null) {
    if (["yes", "y", "true", "1"].includes(lower(visaText)))
      regionalVisa = true;
    else if (!["no", "n", "false", "0"].includes(lower(visaText)))
      issue("regionalVisa", "INVALID_VALUE", visaText);
  }
  const facts: Facts = {
    name: name ?? "",
    nameKo: value("nameKo"),
    city: value("city"),
    region,
    ownership,
    regionalVisa,
  };
  const universityKey = name === null ? null : lower(name);

  const hasProgram =
    [...tooLong.keys()].some((key) => programKeys.includes(key)) ||
    departments.length > 0 ||
    fieldItems.length > 0 ||
    programKeys.some(
      (key) => key !== "departments" && key !== "fields" && value(key) !== null,
    );
  if (!hasProgram)
    return {
      row,
      text,
      universityKey,
      facts,
      program: null,
      departments: [],
      fields: [],
      errors,
    };

  const programName = value("program");
  if (programName === null && !tooLong.has("program"))
    issue("program", "REQUIRED");
  const routeText = value("route");
  let routeId = "";
  if (routeText === null) {
    if (!tooLong.has("route")) issue("route", "REQUIRED");
  } else if (lookups.routes.includes(lower(routeText)))
    routeId = lower(routeText);
  else issue("route", "UNKNOWN_ROUTE", routeText);
  const visaRaw = value("visa");
  const visa =
    visaRaw === null
      ? null
      : lookups.visas.find((v) => lower(v.code) === lower(visaRaw));
  if (visaRaw !== null && !visa) issue("visa", "UNKNOWN_VISA", visaRaw);
  const degree = choice<Degree>("degree", degreeCodes);
  const fields: string[] = [];
  for (const item of fieldItems) {
    const match = matchField(item);
    if (match.code !== null && lookups.fields.includes(match.code)) {
      if (!fields.includes(match.code)) fields.push(match.code);
    } else
      issue(
        "fields",
        "UNKNOWN_FIELD",
        item,
        match.code === null ? match.hint : undefined,
      );
  }
  const minTopik = number("minTopik", /^\d{1,2}(\.\d+)?$/);
  const bankProofKrw = whole("bankProofKrw");
  const tuitionKrw = whole("tuitionKrw");
  const applicationFeeKrw = whole("applicationFeeKrw");
  const length = value("length");
  if (length !== null && length.length > LENGTH_MAX)
    issue("length", "INVALID_VALUE", length);
  const seats = whole("seats");
  if (seats !== null && seats > SEATS_MAX)
    issue("seats", "INVALID_VALUE", text.seats);

  return {
    row,
    text,
    universityKey,
    facts,
    program: {
      name: programName ?? "",
      routeId,
      routeText: routeText ?? "",
      visaId: visa?.id ?? null,
      visaCode: visa?.code ?? visaRaw,
      degree,
      topikRequirement: value("topikRequirement"),
      minTopik,
      bankProofKrw,
      tuitionKrw,
      applicationFeeKrw,
      deadline: value("deadline"),
      rounds: value("rounds"),
      selection: value("selection"),
      source: value("source"),
      note: value("note"),
      confirmed: false,
      checkedAt: null,
      length: length !== null && length.length > LENGTH_MAX ? null : length,
      seats,
    },
    departments,
    fields,
    errors,
  };
}

/**
 * zod issues for columns that have no error yet on this row (the parse already said why). Each
 * carries the offending text, or the rule's limit when there is no text to show.
 */
function schemaIssues(
  result: z.ZodSafeParseResult<unknown>,
  paths: Record<string, ImportColumnKey>,
  row: number,
  known: ImportIssue[],
  valueOf: (path: PropertyKey[]) => string | undefined,
): ImportIssue[] {
  if (result.success) return [];
  const out: ImportIssue[] = [];
  for (const zodIssue of result.error.issues) {
    const column = paths[String(zodIssue.path[0])];
    if (!column) continue;
    if ([...known, ...out].some((e) => e.row === row && e.column === column))
      continue;
    const value = valueOf(zodIssue.path);
    const limit =
      zodIssue.code === "too_big"
        ? Number(zodIssue.maximum)
        : zodIssue.code === "too_small"
          ? Number(zodIssue.minimum)
          : undefined;
    out.push({
      row,
      column,
      code: "INVALID_VALUE",
      ...(value ? { value } : {}),
      ...(!value && limit !== undefined ? { limit } : {}),
    });
  }
  return out;
}

const universityInput = (facts: Facts) => ({ ...facts, ...emptyPage });
const programInput = (
  p: ProgramValues,
  departments: string[],
  fields: string[],
) => ({
  name: p.name,
  routeId: p.routeId,
  visaId: p.visaId,
  degree: p.degree,
  departments,
  fields,
  topikRequirement: p.topikRequirement,
  minTopik: p.minTopik,
  bankProofKrw: p.bankProofKrw,
  tuitionKrw: p.tuitionKrw,
  applicationFeeKrw: p.applicationFeeKrw,
  deadline: p.deadline,
  rounds: p.rounds,
  selection: p.selection,
  source: p.source,
  note: p.note,
  confirmed: false,
  checkedAt: null,
});

/** A column's value in the parsed facts or program (visa compares by id). */
const factValue = (facts: Facts, column: UniversityColumn) =>
  facts[column.field];
const programValue = (p: ProgramValues, column: ValueColumn) =>
  p["schema" in column ? column.schema : column.field];

/** Distinct university names in the file (trimmed, spaces collapsed), for the database lookup. */
export function universityNames(
  sheet: ImportSheet,
  mapping: ImportMapping,
): string[] {
  const column = mapping.indexOf("universityName");
  if (column < 0) return [];
  const names = new Map<string, string>();
  for (const { cells } of sheet.rows) {
    const cell = cells[column];
    if (typeof cell !== "string" || cell.length > IMPORT_MAX_CELL) continue;
    const name = normalizeName(cell);
    if (name && !names.has(name.toLowerCase()))
      names.set(name.toLowerCase(), name);
  }
  return [...names.values()];
}

type LineState = ImportLine & {
  universityKey: string | null;
  first: ParsedRow;
  seen: Set<string>;
  emptySeen: boolean;
};

/** The preview (lines, counts) and the plan the writer runs when counts.errors is 0. */
export function checkImport(
  sheet: ImportSheet,
  mapping: ImportMapping,
  lookups: ImportLookups,
): { preview: ImportPreview; plan: ImportPlan } {
  const knownDepartments = new Set(
    lookups.departments.map((d) => lower(normalizeName(d))),
  );
  const universities = new Map<string, ParsedRow>();
  const lines = new Map<string, LineState>();

  for (const { row, cells } of sheet.rows) {
    const parsed = parseRow(row, cells, mapping, lookups);
    const { errors, facts, program } = parsed;
    errors.push(
      ...schemaIssues(
        universityFieldsSchema.safeParse(universityInput(facts)),
        universityPath,
        row,
        errors,
        (path) => parsed.text[universityPath[String(path[0])]],
      ),
    );
    if (program)
      errors.push(
        ...schemaIssues(
          programInputSchema.safeParse(
            programInput(program, parsed.departments, parsed.fields),
          ),
          programPath,
          row,
          errors,
          (path) =>
            path[0] === "departments" && typeof path[1] === "number"
              ? parsed.departments[path[1]]
              : parsed.text[programPath[String(path[0])]],
        ),
      );

    // Same university on another row: its facts must match (names exactly, after spacing).
    const uniKey = parsed.universityKey;
    const firstOfUniversity =
      uniKey === null ? undefined : universities.get(uniKey);
    if (uniKey !== null && !firstOfUniversity) universities.set(uniKey, parsed);
    if (firstOfUniversity)
      for (const column of universityColumns)
        if (
          factValue(firstOfUniversity.facts, column) !==
          factValue(facts, column)
        ) {
          const text = parsed.text[column.key];
          errors.push({
            row,
            column: column.key,
            code: "CONFLICTING_FACTS",
            ...(text ? { value: text } : {}),
          });
        }

    // Rows of one program merge (case-insensitive name; the first spelling wins).
    const lineKey =
      uniKey === null
        ? `row:${row}`
        : `${uniKey}\u0000${program ? `${lower(program.routeText)}\u0000${lower(program.name)}` : ""}`;
    let line = lines.get(lineKey);
    if (!line) {
      line = {
        rows: [],
        university: facts.name,
        program: program ? program.name : null,
        route: program ? program.routeId || program.routeText || null : null,
        visa: program?.visaCode ?? null,
        degree: program?.degree ?? null,
        departments: [],
        fields: [],
        errors: [],
        warnings: [],
        universityKey: uniKey,
        first: parsed,
        seen: new Set(),
        emptySeen: false,
      };
      lines.set(lineKey, line);
    } else if (program && line.first.program) {
      const first = line.first.program;
      for (const column of programValueColumns)
        if (programValue(first, column) !== programValue(program, column)) {
          const text = parsed.text[column.key];
          errors.push({
            row,
            column: column.key,
            code: "CONFLICTING_PROGRAM",
            ...(text ? { value: text } : {}),
          });
        }
    }
    line.rows.push(row);

    if (program) {
      if (parsed.departments.length === 0) {
        if (line.emptySeen)
          errors.push({
            row,
            column: "program",
            code: "DUPLICATE_PROGRAM",
            value: program.name,
          });
        line.emptySeen = true;
      }
      const inRow = new Set<string>();
      for (const name of parsed.departments) {
        const key = lower(name);
        if (inRow.has(key)) continue;
        inRow.add(key);
        if (line.seen.has(key)) {
          errors.push({
            row,
            column: "departments",
            code: "DUPLICATE_ROW",
            value: name,
          });
          continue;
        }
        line.seen.add(key);
        const isNew = !knownDepartments.has(key);
        line.departments.push({ name, isNew });
        if (isNew)
          line.warnings.push({
            row,
            column: "departments",
            code: "NEW_DEPARTMENT",
            value: name,
          });
      }
      for (const code of parsed.fields)
        if (!line.fields.includes(code)) line.fields.push(code);
    }
    line.errors.push(...errors);
  }

  const hasPrograms = new Set(
    [...lines.values()]
      .filter((l) => l.program !== null)
      .map((l) => l.universityKey),
  );
  // A university-only row adds nothing when the same university has programs.
  const output = [...lines.values()].filter(
    (line) =>
      !(
        line.program === null &&
        line.errors.length === 0 &&
        hasPrograms.has(line.universityKey)
      ),
  );

  // 26.4: one live offering per university, route and degree (no degree counts as one degree), the
  // rule the offering dialog enforces as DUPLICATE_OFFERING. The import only creates universities,
  // so a clash can only come from two programs in the file.
  const offerings = new Set<string>();
  for (const line of output) {
    const p = line.first.program;
    if (!p || line.universityKey === null) continue;
    const key = [
      line.universityKey,
      p.routeId || lower(p.routeText),
      p.degree ?? "",
    ].join("\u0000");
    if (offerings.has(key))
      line.errors.push({
        row: line.rows[0],
        column: "degree",
        code: "DUPLICATE_OFFERING",
        value: p.name,
      });
    offerings.add(key);
  }

  const plans = new Map<string, ImportPlan[number]>();
  for (const line of output) {
    // The merged program passes the 17.3 rules too (e.g. at most 20 departments); parsed once,
    // reported on its first row.
    const p = line.first.program;
    const merged = p
      ? programInputSchema.safeParse(
          programInput(
            p,
            line.departments.map((d) => d.name),
            line.fields,
          ),
        )
      : null;
    if (merged)
      line.errors.push(
        ...schemaIssues(
          merged,
          programPath,
          line.rows[0],
          line.errors,
          () => undefined,
        ),
      );
    line.errors.sort(
      (a, b) =>
        a.row - b.row ||
        (columnIndex.get(a.column) ?? Infinity) -
          (columnIndex.get(b.column) ?? Infinity),
    );

    if (line.universityKey === null) continue;
    const university = universities.get(line.universityKey);
    if (!university) continue;
    let plan = plans.get(line.universityKey);
    if (!plan) {
      const fields = universityFieldsSchema.safeParse(
        universityInput(university.facts),
      );
      if (!fields.success) continue;
      plan = { fields: fields.data, programs: [] };
      plans.set(line.universityKey, plan);
    }
    if (p && merged?.success)
      plan.programs.push({ ...merged.data, length: p.length, seats: p.seats });
  }

  const ordered = [
    ...output.filter((l) => l.errors.length),
    ...output.filter((l) => !l.errors.length),
  ];
  // Values echo what staff typed; keep the response small.
  const clip = <T extends { value?: string }>(entry: T): T =>
    entry.value !== undefined && entry.value.length > VALUE_ECHO_MAX
      ? { ...entry, value: `${entry.value.slice(0, VALUE_ECHO_MAX)}…` }
      : entry;
  const publicLines: ImportLine[] = ordered.map((line) => ({
    rows: line.rows,
    university: line.university,
    program: line.program,
    route: line.route,
    visa: line.visa,
    degree: line.degree,
    departments: line.departments,
    fields: line.fields,
    errors: line.errors.map(clip),
    warnings: line.warnings.map(clip) satisfies ImportWarning[],
  }));
  return {
    preview: {
      counts: {
        universities: universities.size,
        programs: publicLines.filter((line) => line.program !== null).length,
        errors: publicLines.reduce((n, line) => n + line.errors.length, 0),
        warnings: publicLines.reduce((n, line) => n + line.warnings.length, 0),
      },
      lines: publicLines,
    },
    plan: [...plans.values()],
  };
}
