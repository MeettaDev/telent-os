import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/server/staff";

// The plan editor is mock-only until area 04 makes it real: no mock data is reachable by URL.
export default async function PlanPage() {
  await requireStaff();
  notFound();
}
