import { UniversitiesView } from "@/features/universities/components/UniversitiesView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  await requireStaff();
  return <UniversitiesView />;
}
