import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/server/staff";

// Document review is mock-only until areas 07-11 make it real: no mock data is reachable by URL.
export default async function ReviewPage() {
  await requireStaff();
  notFound();
}
