import { ProgramTypesView } from "@/features/universities/components/ProgramTypesView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  // Guard only: the list loads in the client (useProgramTypes) from a guarded route handler.
  await requireStaff();
  return <ProgramTypesView />;
}
