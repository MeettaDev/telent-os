import { MyAccountView } from "@/features/settings/components/MyAccountView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  await requireStaff();
  return <MyAccountView />;
}
