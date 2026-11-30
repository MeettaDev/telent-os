import { PlaceholderPage } from "@/features/navigation/components/PlaceholderPage";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  await requireStaff();
  return <PlaceholderPage titleKey="settings" />;
}
