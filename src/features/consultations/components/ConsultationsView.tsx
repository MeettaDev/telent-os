"use client";

import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BlockDatesDialog } from "@/features/consultations/components/BlockDatesDialog";
import { ConsultationCalendar } from "@/features/consultations/components/ConsultationCalendar";
import { ConsultationDaySheet } from "@/features/consultations/components/ConsultationDaySheet";
import { useConsultationsUrlState } from "@/features/consultations/hooks/useConsultationsUrlState";
import { consultationKeys } from "@/features/consultations/queries";
import { StudentWorkspace } from "@/features/students/components/StudentWorkspace";
import { useLocale } from "@/providers/locale-provider";

export function ConsultationsView() {
  const t = useLocale().dictionary.consultations;
  const { month, day, cancelled, setMonth, setDay, setCancelled } =
    useConsultationsUrlState();
  const queryClient = useQueryClient();
  const fetching = useIsFetching({ queryKey: consultationKeys.all }) > 0;
  return (
    <StudentWorkspace>
      <main id="main-content">
        <WorkspacePageHeader
          title={t.title}
          description={t.description}
          actions={
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                disabled={fetching}
                aria-label={t.refresh}
                onClick={() =>
                  queryClient.invalidateQueries({
                    queryKey: consultationKeys.all,
                  })
                }
              >
                <RefreshCw
                  className={fetching ? "size-4 animate-spin" : "size-4"}
                  aria-hidden="true"
                />
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={cancelled}
                  onChange={(event) => setCancelled(event.target.checked)}
                />
                {t.showCancelled}
              </label>
            </div>
          }
        />
        <div className="space-y-3 px-4 pb-10 md:px-6 xl:px-8">
          <div className="flex justify-end">
            <BlockDatesDialog />
          </div>
          <Card>
            <CardContent className="p-0">
              <ConsultationCalendar
                month={month}
                cancelled={cancelled}
                selectedDay={day}
                onMonthChange={setMonth}
                onDayClick={setDay}
              />
            </CardContent>
          </Card>
        </div>
        <ConsultationDaySheet
          date={day}
          cancelled={cancelled}
          onClose={() => setDay(null)}
        />
      </main>
    </StudentWorkspace>
  );
}
