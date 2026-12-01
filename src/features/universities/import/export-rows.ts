import { IMPORT_COLUMNS } from "./columns";
import { escapeFormula } from "./values";

// 17.5 export and example files: catalog records → rows in the import shape.

export type ExportProgram = {
  name: string;
  routeId: string | null;
  /** visas.code */
  visa: string | null;
  degree: string | null;
  departments: string[];
  fields: string[];
  topikRequirement: string | null;
  minTopik: number | null;
  bankProofKrw: number | null;
  tuitionKrw: number | null;
  applicationFeeKrw: number | null;
  deadline: string | null;
  rounds: string | null;
  selection: string | null;
  length: string | null;
  seats: number | null;
  source: string | null;
  note: string | null;
};
export type ExportUniversity = {
  name: string;
  nameKo: string | null;
  city: string | null;
  region: string | null;
  ownership: string | null;
  regionalVisa: boolean;
  /** Live programs only. */
  programs: ExportProgram[];
};

type Value = string | number | string[] | null;
/** One export row: a value per column key. */
export type ExportRecord = Record<string, Value>;

/** One record per program; a university with no programs gets one record with blank program columns. */
export function exportRecords(
  universities: readonly ExportUniversity[],
): ExportRecord[] {
  return universities.flatMap((u) => {
    const programs: (ExportProgram | null)[] = u.programs.length
      ? u.programs
      : [null];
    return programs.map((p) =>
      Object.fromEntries(
        IMPORT_COLUMNS.map((column): [string, Value] => {
          if (column.group === "university")
            return [
              column.key,
              column.field === "regionalVisa"
                ? u.regionalVisa
                  ? "yes"
                  : "no"
                : u[column.field],
            ];
          if (p) return [column.key, p[column.field]];
          return [column.key, column.kind === "list" ? [] : null];
        }),
      ),
    );
  });
}

const sheetValue = (value: Value, escape: boolean): string | number => {
  if (value === null) return "";
  if (typeof value === "number") return value;
  const text = Array.isArray(value) ? value.join("; ") : value;
  return escape ? escapeFormula(text) : text;
};

/**
 * csv and xlsx: header row, lists joined with "; ". escape (csv only): formula-like text gets a
 * leading ', which the reader removes again. xlsx string cells never run as formulas.
 */
export function sheetRows(
  records: readonly ExportRecord[],
  { escape }: { escape: boolean },
): (string | number)[][] {
  return [
    IMPORT_COLUMNS.map((column) => column.header),
    ...records.map((record) =>
      IMPORT_COLUMNS.map((column) =>
        sheetValue(record[column.key] ?? null, escape),
      ),
    ),
  ];
}

/** json: objects keyed by header; lists stay arrays; text as stored (no prefix). */
export function jsonRows(
  records: readonly ExportRecord[],
): Record<string, Value>[] {
  return records.map((record) =>
    Object.fromEntries(
      IMPORT_COLUMNS.map((column) => [
        column.header,
        record[column.key] ?? null,
      ]),
    ),
  );
}

/** The two made-up universities of the doc's example; visa = a code from the live visas table. */
export function exampleUniversities(visa: string | null): ExportUniversity[] {
  return [
    {
      name: "Hanbit University",
      nameKo: "한빛대학교",
      city: "Gwangju",
      region: "regional",
      ownership: "private",
      regionalVisa: true,
      programs: [
        {
          name: "Caregiver Associate Degree",
          routeId: "care",
          visa,
          degree: "Associate",
          departments: ["Elderly Care", "Social Welfare"],
          fields: ["care", "nurse"],
          topikRequirement: "TOPIK 2 or school test",
          minTopik: 2,
          bankProofKrw: 10000000,
          tuitionKrw: 3200000,
          applicationFeeKrw: 100000,
          deadline: "2027-01-15",
          rounds: "1st, 2nd",
          selection: "Document + interview",
          length: "2 yrs",
          seats: 30,
          source: "2027 guideline p.4",
          note: "Dorm required 1st year",
        },
      ],
    },
    {
      name: "Daeyang Polytechnic College",
      nameKo: "대양폴리텍대학",
      city: "Ulsan",
      region: "regional",
      ownership: "public",
      regionalVisa: false,
      programs: [
        {
          name: "Industrial Technology Track",
          routeId: "e7m",
          visa,
          degree: "Associate",
          departments: [
            "Automotive Engineering",
            "Electrical Engineering",
            "Shipbuilding",
          ],
          fields: ["auto", "elec", "ship"],
          topikRequirement: "TOPIK 3",
          minTopik: 3,
          bankProofKrw: 12000000,
          tuitionKrw: 2800000,
          applicationFeeKrw: 80000,
          deadline: "2027-02-10",
          rounds: "1st",
          selection: "Document + interview",
          length: "2 yrs",
          seats: 45,
          source: "2027 guideline p.7",
          note: null,
        },
      ],
    },
  ];
}
