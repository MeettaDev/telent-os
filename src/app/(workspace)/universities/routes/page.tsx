import { RoutesView } from "@/features/universities/components/RoutesView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  await requireStaff();
  return <RoutesView />;
}
