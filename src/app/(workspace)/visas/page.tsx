import { VisasView } from "@/features/visas/components/VisasView";
import { requireStaff } from "@/lib/server/staff";
import { listVisas } from "@/lib/server/visas";

export default async function Page() {
  await requireStaff();
  return <VisasView visas={await listVisas()} />;
}
