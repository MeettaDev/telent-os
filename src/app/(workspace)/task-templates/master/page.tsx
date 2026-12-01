import { MasterTemplateView } from "@/features/task-templates/components/MasterTemplateView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  await requireStaff();
  return <MasterTemplateView />;
}
