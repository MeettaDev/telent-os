import { TaskTemplatesView } from "@/features/task-templates/components/TaskTemplatesView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  // Guard only: the list loads in the client (useTemplateSummary) and stays cached across page switches.
  await requireStaff();
  return <TaskTemplatesView />;
}
