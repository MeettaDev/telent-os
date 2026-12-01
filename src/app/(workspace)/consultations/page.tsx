import { ConsultationsView } from "@/features/consultations/components/ConsultationsView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  // Guard only: months and days load in the client (query hooks) and stay cached across page switches.
  await requireStaff();
  return <ConsultationsView />;
}
