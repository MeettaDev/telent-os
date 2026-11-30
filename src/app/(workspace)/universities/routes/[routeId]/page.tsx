import { RouteSettingsView } from "@/features/universities/components/RouteSettingsView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page({
  params,
}: {
  params: Promise<{ routeId: string }>;
}) {
  await requireStaff();
  const { routeId } = await params;
  // An unknown id is a 404 from the API; the view turns that into not-found.
  return <RouteSettingsView key={routeId} id={routeId} />;
}
