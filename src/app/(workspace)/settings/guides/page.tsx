import { GuidesTemplatesView } from "@/features/chat-content/components/GuidesTemplatesView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  // Guard only: the lists load in the client (useGuides, useTemplates). Any active staff member.
  await requireStaff();
  return <GuidesTemplatesView />;
}
