import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/server/staff";

export default async function TodayRedirect() {
  await requireStaff();
  redirect("/");
}
