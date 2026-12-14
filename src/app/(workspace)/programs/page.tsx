import { ProgramsView } from "@/features/universities/components/ProgramsView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  // Guard only: the list loads in the client (usePrograms) from a guarded route handler.
  await requireStaff();
  return <ProgramsView />;
}
