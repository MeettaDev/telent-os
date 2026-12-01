import {
  decodeKey,
  redirectLegacy,
} from "@/features/task-templates/lib/legacy-redirect";
import { requireStaff } from "@/lib/server/staff";

// 18.1's task page: the master page now shows tasks as items.
export default async function Page({
  params,
}: {
  params: Promise<{ taskKey: string }>;
}) {
  await requireStaff();
  const taskKey = decodeKey((await params).taskKey);
  return redirectLegacy(taskKey ?? "");
}
