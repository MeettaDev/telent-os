import { importTemplateResponse } from "@/features/universities/import/download-routes";
import { listVisaCodes } from "@/lib/server/catalog-import";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return importTemplateResponse(new URL(request.url).searchParams, {
    getStaff,
    visaCodes: () => listVisaCodes(),
  });
}
