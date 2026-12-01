import { TaskTemplateStepView } from "@/features/task-templates/components/TaskTemplateStepView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page({
  params,
}: {
  params: Promise<{ taskKey: string; stepKey: string }>;
}) {
  await requireStaff();
  const encoded = await params;
  // Next hands over still-encoded segments; the hooks encode once.
  const taskKey = decodeURIComponent(encoded.taskKey);
  const stepKey = decodeURIComponent(encoded.stepKey);
  return (
    <TaskTemplateStepView
      key={`${taskKey}/${stepKey}`}
      taskKey={taskKey}
      stepKey={stepKey}
    />
  );
}
