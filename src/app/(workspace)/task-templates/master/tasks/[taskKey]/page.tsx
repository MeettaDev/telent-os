import { TaskTemplateTaskView } from "@/features/task-templates/components/TaskTemplateTaskView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page({
  params,
}: {
  params: Promise<{ taskKey: string }>;
}) {
  await requireStaff();
  const { taskKey: encoded } = await params;
  // Next hands over the still-encoded segment; the hooks encode once.
  const taskKey = decodeURIComponent(encoded);
  // An unknown key is a 404 from the API; the view turns that into not-found.
  return <TaskTemplateTaskView key={taskKey} taskKey={taskKey} />;
}
