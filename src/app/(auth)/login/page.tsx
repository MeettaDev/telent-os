import { redirect } from "next/navigation";
import { LoginPage } from "@/features/auth/components/LoginPage";
import { getStaff } from "@/lib/server/staff";

export default async function Page() {
  if (await getStaff()) redirect("/");
  return <LoginPage />;
}
