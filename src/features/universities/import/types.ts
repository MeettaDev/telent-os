import type { Degree } from "../catalog-schemas";
import type { ImportColumnKey } from "./columns";

// 17.5 shapes the upload dialog builds against. Reason codes map to universities.import.* keys.

/** Largest upload, in bytes (2 MB). */
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
/** Most data rows a file may hold (blank rows are not counted). */
export const IMPORT_MAX_ROWS = 1000;
/** Most columns a file may have. */
export const IMPORT_MAX_COLUMNS = 100;
/** Longest cell or list item, in characters; longer is INVALID_VALUE. */
export const IMPORT_MAX_CELL = 5_000;
export const IMPORT_FORMATS = ["csv", "xlsx", "json"] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

/** A cell as read: text, or a list (a JSON array). */
export type ImportCell = string | string[];
/** A parsed file. row = the number staff see: the sheet row (header = 1) or the JSON item (first = 1). */
export type ImportSheet = {
  headers: string[];
  rows: { row: number; cells: ImportCell[] }[];
};

/** Whole-file problems: nothing is previewed. */
export type ImportFileError =
  | "FILE_MISSING"
  | "FILE_TOO_LARGE"
  | "FILE_TYPE"
  | "FILE_UNREADABLE"
  | "JSON_NOT_ARRAY"
  | "EMPTY_FILE"
  | "TOO_MANY_ROWS"
  /** More than 100 columns. */
  | "TOO_MANY_COLUMNS"
  /** Two other files are being read right now; try again in a moment. */
  | "BUSY"
  | "MAPPING_INVALID"
  | "MAPPING_MISSING_REQUIRED";
export type ImportFailure =
  | { ok: false; error: Exclude<ImportFileError, "MAPPING_MISSING_REQUIRED"> }
  | {
      ok: false;
      error: "MAPPING_MISSING_REQUIRED";
      missing: ImportColumnKey[];
    };

/** A blocking problem on one row. */
export type ImportIssueCode =
  /** A required value is blank (University name, Region; Program and Route on a program row). */
  | "REQUIRED"
  /** The value fails the 17.3 rules (number, date, region, yes/no, degree, length), or a cell is over 5,000 characters. */
  | "INVALID_VALUE"
  | "UNKNOWN_ROUTE"
  | "UNKNOWN_VISA"
  /** hint: the field code it probably meant, when one is close. */
  | "UNKNOWN_FIELD"
  /** The university name is already in the database (any case). */
  | "NAME_EXISTS"
  /** Same university + route + program + department as an earlier row; value: the department. */
  | "DUPLICATE_ROW"
  /** The same program (university + route + program) again on a row with no department; value: the program. */
  | "DUPLICATE_PROGRAM"
  /** 26: another program of the same university already has this route and degree; value: the program. */
  | "DUPLICATE_OFFERING"
  /** The university's facts differ from an earlier row; column: which fact. */
  | "CONFLICTING_FACTS"
  /** A program's own values differ from an earlier row of the same program; column: which value. */
  | "CONFLICTING_PROGRAM";
export type ImportIssue = {
  row: number;
  column: ImportColumnKey | null;
  code: ImportIssueCode;
  /** The offending text (cut to 200 characters), when there is one. */
  value?: string;
  /** For INVALID_VALUE with no text to show: the rule's limit (e.g. 20 departments). */
  limit?: number;
  hint?: string;
};
/** Not blocking: a department that will be created. */
export type ImportWarning = {
  row: number;
  column: "departments";
  code: "NEW_DEPARTMENT";
  value: string;
};

/** One preview line: a program (rows merged), or a university with no programs (program null). */
export type ImportLine = {
  /** Source rows, in file order. */
  rows: number[];
  university: string;
  program: string | null;
  route: string | null;
  /** visas.code */
  visa: string | null;
  degree: Degree | null;
  departments: { name: string; isNew: boolean }[];
  /** fields.field codes. */
  fields: string[];
  errors: ImportIssue[];
  warnings: ImportWarning[];
};
/** Lines with errors come first, then file order. */
export type ImportPreview = {
  counts: {
    universities: number;
    programs: number;
    errors: number;
    warnings: number;
  };
  lines: ImportLine[];
};

/** readUniversityImportColumns: the Map stage. */
export type ImportColumnsResult =
  | {
      ok: true;
      columns: {
        header: string;
        sample: string;
        guess: ImportColumnKey | null;
      }[];
      rowCount: number;
    }
  | ImportFailure;
export type PreviewUniversityImportResult =
  ({ ok: true } & ImportPreview) | ImportFailure;
export type ImportUniversitiesResult =
  | { ok: true; universities: number; programs: number }
  | ImportFailure
  /** The re-check found errors (the database changed since the preview). */
  | { ok: false; error: "HAS_ERRORS"; preview: ImportPreview }
  /** Someone added this university after the check; nothing was written. */
  | { ok: false; error: "NAME_EXISTS"; name: string }
  /** The write failed and was rolled back; nothing was written. */
  | { ok: false; error: "WRITE_FAILED" };
