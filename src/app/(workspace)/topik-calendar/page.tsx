import { TopikCalendarView } from "@/features/topik-calendar/components/TopikCalendarView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  await requireStaff();
  return <TopikCalendarView />;
}
