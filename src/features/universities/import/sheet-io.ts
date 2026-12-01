import { spawn } from "node:child_process";
import ExcelJS from "exceljs";
import { z } from "zod";
import {
  IMPORT_MAX_COLUMNS,
  IMPORT_MAX_ROWS,
  type ImportCell,
  type ImportFileError,
  type ImportSheet,
  IMPORT_MAX_CELL,
} from "./types";
import { unescapeFormula } from "./values";

// 17.5 file reading and writing: csv and xlsx through ExcelJS, json through JSON.parse. Server only
// (the dialog sends the file; it never parses rows itself). Every cell comes back as text.
// A small file can still unpack or parse into gigabytes, so csv and xlsx are parsed in a child
// process with its own memory cap and a time limit, and every format is capped on rows and columns
// before any per-cell work. A child process, not a worker thread: a worker that runs out of heap on
// a large allocation can take the whole server down with it (seen with a 105 MB xlsx cell).

type ReadError = Extract<
  ImportFileError,
  | "FILE_TYPE"
  | "FILE_UNREADABLE"
  | "JSON_NOT_ARRAY"
  | "EMPTY_FILE"
  | "TOO_MANY_ROWS"
  | "TOO_MANY_COLUMNS"
  | "BUSY"
>;
type ReadResult =
  { ok: true; sheet: ImportSheet } | { ok: false; error: ReadError };

/** "csv", "xlsx" or "json" from a file name, any case; null for anything else. */
export function fileFormat(name: string): "csv" | "xlsx" | "json" | null {
  const ext = name.toLowerCase().match(/\.([a-z]+)$/)?.[1];
  return ext === "csv" || ext === "xlsx" || ext === "json" ? ext : null;
}

const isBlank = (cells: ImportCell[]) =>
  cells.every((cell) =>
    Array.isArray(cell) ? cell.length === 0 : cell.trim() === "",
  );

/** Rows by sheet row number. Row 1 = headers; fully blank rows are dropped. */
function toSheet(table: [number, string[]][]): ReadResult {
  const width = Math.max(0, ...table.map(([, cells]) => cells.length));
  const headerRow = table.find(([row]) => row === 1)?.[1] ?? [];
  const headers = Array.from({ length: width }, (_, i) =>
    (headerRow[i] ?? "").trim(),
  );
  const rows = table
    .filter(([row]) => row > 1)
    .map(([row, cells]) => ({
      row,
      cells: headers.map((_, column) => unescapeFormula(cells[column] ?? "")),
    }))
    .filter((row) => !isBlank(row.cells));
  return rows.length
    ? { ok: true, sheet: { headers, rows } }
    : { ok: false, error: "EMPTY_FILE" };
}

/**
 * The child's script: plain CommonJS run with node -e, so it needs no bundler entry; it requires
 * exceljs from node_modules at run time. Reads the file from stdin, writes JSON to stdout:
 * { ok, rows: [rowNumber, cells][] } or { ok: false, error }. csv: values kept as typed (identity
 * map), at most rawMax + 1 lines parsed. Only non-blank rows count toward maxRows; blank ones are
 * dropped here. xlsx: only the first sheet becomes rows; dates become
 * their calendar day (ExcelJS dates are UTC midnight). Cells are cut at maxCell + 1 characters, so
 * the checks still see them as too long.
 */
const CHILD_SOURCE = `
const { Readable } = require("node:stream");
const ExcelJS = require("exceljs");
const { format, maxRows, rawMax, maxColumns, maxCell } = JSON.parse(process.argv[1]);
const reply = (value) => process.stdout.write(JSON.stringify(value));
const day = (d) => (Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10));
function text(cell) {
  const value = cell.value;
  if (value instanceof Date) return day(value);
  if (value !== null && typeof value === "object" && "result" in value) {
    const result = value.result;
    if (result instanceof Date) return day(result);
    return result === undefined || (typeof result === "object" && result !== null) ? "" : String(result);
  }
  return cell.text == null ? "" : String(cell.text);
}
async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  const book = new ExcelJS.Workbook();
  let wide = false;
  let sheet;
  if (format === "csv") {
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    sheet = await book.csv.read(Readable.from([csv]), {
      map: (value, column) => {
        if (column >= maxColumns) { wide = true; return null; }
        return value;
      },
      parserOptions: { maxRows: rawMax + 1 },
    });
    // The parser stopped at the safety cap: never answer with part of the file.
    if (wide) return reply({ ok: false, error: "TOO_MANY_COLUMNS" });
    if (sheet.rowCount > rawMax) return reply({ ok: false, error: "TOO_MANY_ROWS" });
  } else {
    await book.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    sheet = book.worksheets[0];
  }
  const rows = [];
  let walked = 0;
  let filled = 0;
  if (sheet)
    sheet.eachRow((row, number) => {
      if (wide || ++walked > rawMax || filled > maxRows) return;
      const cells = [];
      row.eachCell((cell, column) => {
        if (column > maxColumns) wide = true;
        else cells[column - 1] = text(cell).slice(0, maxCell + 1);
      });
      const values = Array.from(cells, (cell) => (cell === undefined ? "" : cell));
      // Only rows with something in them count toward the row limit; the header (row 1) is kept.
      if (number > 1 && values.every((cell) => cell.trim() === "")) return;
      if (number > 1) filled++;
      if (filled <= maxRows) rows.push([number, values]);
    });
  if (wide) return reply({ ok: false, error: "TOO_MANY_COLUMNS" });
  if (walked > rawMax || filled > maxRows) return reply({ ok: false, error: "TOO_MANY_ROWS" });
  reply({ ok: true, rows });
}
main().catch(() => reply({ ok: false, error: "FILE_UNREADABLE" }));
`;

const CHILD_HEAP_MB = 128;
/** Safety cap on raw lines or rows read (blank ones included); past it the file is TOO_MANY_ROWS. */
const RAW_LINES_MAX = 5_000;
/** Parse children at once per server process; a third caller gets BUSY (2 × 128 MB at most). */
const CHILD_MAX = 2;
let childrenRunning = 0;
const CHILD_TIMEOUT_MS = 10_000;
/** 501 rows × 100 cells of text is far below this; more means something went wrong. */
const CHILD_OUTPUT_MAX = 32 * 1024 * 1024;

const childReply = z.union([
  z.object({
    ok: z.literal(true),
    rows: z.array(z.tuple([z.number().int(), z.array(z.string())])),
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum(["FILE_UNREADABLE", "TOO_MANY_ROWS", "TOO_MANY_COLUMNS"]),
  }),
]);

type ChildResult =
  { ok: true; rows: [number, string[]][] } | { ok: false; error: ReadError };

/** csv or xlsx → rows, in a child process; out of memory, a crash or a timeout is FILE_UNREADABLE. */
function readInChild(
  format: "csv" | "xlsx",
  bytes: Uint8Array,
): Promise<ChildResult> {
  if (childrenRunning >= CHILD_MAX)
    return Promise.resolve({ ok: false, error: "BUSY" });
  childrenRunning++;
  return new Promise<ChildResult>((resolve) => {
    const options = {
      format,
      maxRows: IMPORT_MAX_ROWS,
      rawMax: RAW_LINES_MAX,
      maxColumns: IMPORT_MAX_COLUMNS,
      maxCell: IMPORT_MAX_CELL,
    };
    // No server env (database URL, secrets) in the child.
    const child = spawn(
      process.execPath,
      [
        `--max-old-space-size=${CHILD_HEAP_MB}`,
        "-e",
        CHILD_SOURCE,
        JSON.stringify(options),
      ],
      {
        cwd: process.cwd(),
        env: { NODE_ENV: process.env.NODE_ENV },
        stdio: ["pipe", "pipe", "ignore"],
      },
    );
    const output: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (result: ChildResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill("SIGKILL");
      resolve(result);
    };
    const unreadable = () => finish({ ok: false, error: "FILE_UNREADABLE" });
    const timer = setTimeout(unreadable, CHILD_TIMEOUT_MS);
    child.on("error", unreadable);
    child.stdin.on("error", unreadable);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > CHILD_OUTPUT_MAX) return unreadable();
      output.push(chunk);
    });
    child.on("close", (code) => {
      if (code !== 0) return unreadable();
      try {
        const reply = childReply.safeParse(
          JSON.parse(Buffer.concat(output).toString("utf8")),
        );
        finish(
          reply.success ? reply.data : { ok: false, error: "FILE_UNREADABLE" },
        );
      } catch {
        unreadable();
      }
    });
    child.stdin.end(bytes);
  }).finally(() => {
    childrenRunning--;
  });
}

const jsonScalar = (value: unknown): string | null =>
  value === null || value === undefined
    ? ""
    : typeof value === "string"
      ? value
      : typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : null;

function readJson(bytes: Uint8Array): ReadResult {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, error: "FILE_UNREADABLE" };
  }
  if (!Array.isArray(data)) return { ok: false, error: "JSON_NOT_ARRAY" };
  if (data.length > RAW_LINES_MAX) return { ok: false, error: "TOO_MANY_ROWS" };
  // Caps first: the key union is checked as it grows, before any cell is built.
  const items: Record<string, unknown>[] = [];
  const keys = new Set<string>();
  for (const item of data) {
    if (item === null || typeof item !== "object" || Array.isArray(item))
      return { ok: false, error: "JSON_NOT_ARRAY" };
    const own = Object.keys(item);
    if (own.length > IMPORT_MAX_COLUMNS)
      return { ok: false, error: "TOO_MANY_COLUMNS" };
    for (const key of own) keys.add(key);
    if (keys.size > IMPORT_MAX_COLUMNS)
      return { ok: false, error: "TOO_MANY_COLUMNS" };
    items.push(Object.fromEntries(Object.entries(item)));
  }
  const headers = [...keys];
  const rows: ImportSheet["rows"] = [];
  for (const [index, item] of items.entries()) {
    const cells: ImportCell[] = [];
    for (const header of headers) {
      const value = item[header];
      if (Array.isArray(value)) {
        const list = value.map(jsonScalar);
        if (list.some((entry) => entry === null))
          return { ok: false, error: "JSON_NOT_ARRAY" };
        cells.push(list.filter((entry): entry is string => entry !== null));
        continue;
      }
      const text = jsonScalar(value);
      if (text === null) return { ok: false, error: "JSON_NOT_ARRAY" };
      cells.push(text);
    }
    if (!isBlank(cells)) rows.push({ row: index + 1, cells });
    if (rows.length > IMPORT_MAX_ROWS)
      return { ok: false, error: "TOO_MANY_ROWS" };
  }
  return rows.length
    ? { ok: true, sheet: { headers, rows } }
    : { ok: false, error: "EMPTY_FILE" };
}

/** Parses an uploaded file by its extension. The byte limit is checked by the caller. */
export async function readImportFile(
  name: string,
  bytes: Uint8Array,
): Promise<ReadResult> {
  const format = fileFormat(name);
  if (!format) return { ok: false, error: "FILE_TYPE" };
  if (format === "json") return readJson(bytes);
  const read = await readInChild(format, bytes);
  return read.ok ? toSheet(read.rows) : read;
}

/** Header row first. Callers escape formula-like text first. */
export type SheetRows = (string | number)[][];

function workbookOf(rows: SheetRows) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Universities");
  sheet.addRows(rows);
  return book;
}

/** CSV with a UTF-8 BOM, so Excel shows Korean correctly. */
export async function writeCsv(
  rows: SheetRows,
): Promise<Uint8Array<ArrayBuffer>> {
  const body = new Uint8Array(await workbookOf(rows).csv.writeBuffer());
  const out = new Uint8Array(body.length + 3);
  out.set([0xef, 0xbb, 0xbf]);
  out.set(body, 3);
  return out;
}

export async function writeXlsx(
  rows: SheetRows,
): Promise<Uint8Array<ArrayBuffer>> {
  const book = workbookOf(rows);
  const header = book.worksheets[0].getRow(1);
  header.font = { bold: true };
  return Uint8Array.from(new Uint8Array(await book.xlsx.writeBuffer()));
}
