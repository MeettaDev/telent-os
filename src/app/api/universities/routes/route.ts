import { routesResponse } from "@/features/universities/catalog-routes";
import { listRoutes } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return routesResponse({ getStaff, listRoutes: () => listRoutes() });
}
