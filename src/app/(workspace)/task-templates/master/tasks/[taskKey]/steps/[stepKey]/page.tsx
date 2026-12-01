import {
  decodeKey,
  redirectLegacy,
} from "@/features/task-templates/lib/legacy-redirect";
import { requireStaff } from "@/lib/server/staff";

// 18.1's step page: the master page now shows steps as items and sub-items.
export default async function Page({
  params,
}: {
  params: Promise<{ taskKey: string; stepKey: string }>;
}) {
  await requireStaff();
  const raw = await params;
  const taskKey = decodeKey(raw.taskKey);
  const stepKey = decodeKey(raw.stepKey);
  return taskKey === null || stepKey === null
    ? redirectLegacy("")
    : redirectLegacy(taskKey, stepKey);
}
