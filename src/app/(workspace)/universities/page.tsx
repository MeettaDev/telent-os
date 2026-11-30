import { UniversitiesView } from "@/features/universities/components/UniversitiesView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  // Guard only: the list loads in the client (useUniversities) and stays cached across page switches.
  await requireStaff();
  return <UniversitiesView />;
}
