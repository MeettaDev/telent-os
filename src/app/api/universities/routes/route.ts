import { routesResponse } from "@/features/universities/catalog-routes";
import { listRoutes } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return routesResponse(new URL(request.url).searchParams, {
    getStaff,
    listRoutes: (query) => listRoutes(query),
  });
}
