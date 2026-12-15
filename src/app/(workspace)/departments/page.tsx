import { DepartmentsView } from "@/features/departments/components/DepartmentsView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  // Guard only: the list loads in the client (useDepartmentPage) from a guarded route handler.
  await requireStaff();
  return <DepartmentsView />;
}
