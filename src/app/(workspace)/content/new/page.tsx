import { ContentEditor } from "@/features/content/components/ContentEditor";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  await requireStaff();
  return <ContentEditor />;
}
