import { routeSettingsResponse } from "@/features/universities/catalog-routes";
import { getRouteSettings } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ routeId: string }> },
) {
  const { routeId } = await params;
  return routeSettingsResponse(routeId, {
    getStaff,
    getRouteSettings: (id) => getRouteSettings(id),
  });
}
