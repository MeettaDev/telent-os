import { EmployersView } from "@/features/employers/components/EmployersView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  // Guard only: the list loads in the client (useEmployers) and stays cached across page switches.
  await requireStaff();
  return <EmployersView />;
}
