import "server-only";
import { z } from "zod";
import {
  exampleUniversities,
  exportRecords,
  jsonRows,
  sheetRows,
  type ExportUniversity,
} from "./export-rows";
import { writeCsv, writeXlsx } from "./sheet-io";
import { IMPORT_FORMATS, type ImportFormat } from "./types";

// GET /api/universities/import-template and GET /api/universities/export (any staff member).

type GetStaff = () => Promise<{ userId: number } | null>;

const noStore = { "Cache-Control": "no-store" };
const contentTypes: Record<ImportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  json: "application/json; charset=utf-8",
};
const formatSchema = z.enum(IMPORT_FORMATS);
/** The example rows' visa. */
const EXAMPLE_VISA = "D-2-1";

async function download(
  universities: ExportUniversity[],
  format: ImportFormat,
  filename: string,
): Promise<Response> {
  const records = exportRecords(universities);
  const body =
    format === "json"
      ? new TextEncoder().encode(JSON.stringify(jsonRows(records), null, 2))
      : format === "csv"
        ? await writeCsv(sheetRows(records, { escape: true }))
        : await writeXlsx(sheetRows(records, { escape: false }));
  return new Response(new Blob([body]), {
    headers: {
      ...noStore,
      "Content-Type": contentTypes[format],
      "Content-Disposition": `attachment; filename="${filename}.${format}"`,
    },
  });
}

/** Staff check first (401 JSON), then the format (400 JSON otherwise). */
async function guard(
  params: URLSearchParams,
  getStaff: GetStaff,
): Promise<Response | ImportFormat> {
  if (!(await getStaff()))
    return Response.json(
      { error: "unauthorized" },
      { status: 401, headers: noStore },
    );
  const format = formatSchema.safeParse(params.get("format"));
  if (!format.success)
    return Response.json(
      { error: "invalid_format" },
      { status: 400, headers: noStore },
    );
  return format.data;
}

/** ?format=csv|xlsx|json: the two example rows, from the same column list as the reader. */
export async function importTemplateResponse(
  params: URLSearchParams,
  deps: { getStaff: GetStaff; visaCodes: () => Promise<string[]> },
): Promise<Response> {
  const format = await guard(params, deps.getStaff);
  if (format instanceof Response) return format;
  const codes = await deps.visaCodes();
  const visa = codes.includes(EXAMPLE_VISA) ? EXAMPLE_VISA : (codes[0] ?? null);
  return download(exampleUniversities(visa), format, "example");
}

const yangonDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yangon" });

/** ?format=csv|xlsx|json: the whole catalog in the import shape, dated with the Myanmar day. */
export async function exportResponse(
  params: URLSearchParams,
  deps: {
    getStaff: GetStaff;
    readCatalog: () => Promise<ExportUniversity[]>;
    now: () => Date;
  },
): Promise<Response> {
  const format = await guard(params, deps.getStaff);
  if (format instanceof Response) return format;
  return download(
    await deps.readCatalog(),
    format,
    `meetta-universities-${yangonDay.format(deps.now())}`,
  );
}
