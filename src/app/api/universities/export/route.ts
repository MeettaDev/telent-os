import { exportResponse } from "@/features/universities/import/download-routes";
import { readExportCatalog } from "@/lib/server/catalog-import";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return exportResponse(new URL(request.url).searchParams, {
    getStaff,
    readCatalog: () => readExportCatalog(),
    now: () => new Date(),
  });
}
