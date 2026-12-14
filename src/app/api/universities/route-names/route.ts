import { routeNamesResponse } from "@/features/universities/catalog-routes";
import { listRouteNames } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return routeNamesResponse({
    getStaff,
    listRouteNames: () => listRouteNames(),
  });
}
