import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/server/staff";

// Guides and Templates are their own pages now; old links and bookmarks land there.
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireStaff();
  const { tab } = await searchParams;
  redirect(tab === "templates" ? "/templates" : "/guides");
}
