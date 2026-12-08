"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { useStaffSession } from "@/common/auth/staff-session";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { QueueRow } from "@/features/dashboard/components/QueueRow";
import { useDashboard } from "@/features/dashboard/queries";
import { dashboardGroups } from "@/features/dashboard/types";
import { matchesName, withParam } from "@/features/dashboard/lib/url";
import { normalizeSearch } from "@/features/students/hooks/useStudentsUrlState";
import { Pill } from "@/features/students/components/StudentsToolbar";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export function ActionQueue() {
  const { dictionary } = useLocale();
  const t = dictionary.today;
  const me = useStaffSession();
  const router = useRouter();
  const params = useSearchParams();
  const mine = params.get("owner") === "me";
  const q = normalizeSearch(params.get("q") ?? "");
  // Opening Today always refetches; the sidebar's observer keeps the 60 s rule.
  const { data, isError, refetch } = useDashboard({ staleTime: 0 });
  // The "Waiting 5h" lines follow the clock; the minute tick keeps them current between refetches.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const setOwner = (value: boolean) =>
    router.replace(withParam(params, "owner", value ? "me" : ""), { scroll: false });

  const rows = data?.rows.filter(
    (row) => (!mine || row.journey?.owner?.id === me.id) && matchesName(row.student.name, q),
  );
  return (
    <section aria-labelledby="queue-title" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="queue-title" className="text-base font-semibold leading-6">
          {t.doFirst}
        </h2>
        <div role="group" aria-label={t.ownerFilter} className="flex gap-2">
          <Pill on={!mine} onClick={() => setOwner(false)}>
            {t.all}
          </Pill>
          <Pill on={mine} onClick={() => setOwner(true)}>
            {t.mine}
          </Pill>
        </div>
      </div>
      {!data && isError ? (
        <Card role="alert" className="flex-row flex-wrap items-center gap-3 p-3 lg:p-4">
          <p className="text-sm text-muted-foreground">{t.queueError}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
            {t.queueRetry}
          </Button>
        </Card>
      ) : !data || !rows ? (
        <Card aria-busy="true" className="divide-y">
          <LoadingStatus />
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-2 px-3 py-3 xl:px-4">
              <SkeletonBlock className="h-4 w-1/3" />
              <SkeletonBlock className="h-4 w-2/3" />
            </div>
          ))}
        </Card>
      ) : data.rows.length === 0 ? (
        <Card className="p-3 lg:p-4">
          <p className="text-sm text-muted-foreground">{t.queueEmpty}</p>
          {data.counts.chatReplies === null && (
            <p className="mt-2 text-sm text-muted-foreground">{t.chatDown}</p>
          )}
        </Card>
      ) : rows.length === 0 ? (
        <Card className="p-3 lg:p-4">
          <p className="text-sm text-muted-foreground">
            {q ? t.searchNoMatch.replace("{q}", q) : t.queueMineEmpty}
          </p>
        </Card>
      ) : (
        dashboardGroups.map((group) => {
          const inGroup = rows.filter((row) => row.group === group);
          if (inGroup.length === 0) return null;
          const red = group === "overdue" || group === "noNextAction";
          const id = `queue-group-${group}`;
          return (
            <div key={group} role="group" aria-labelledby={id} className="space-y-1.5">
              <h3 id={id} className={cn("text-xs font-semibold uppercase tracking-wide", red ? "text-destructive" : "text-primary-hover")}>
                {t.groups[group]}
              </h3>
              <Card>
                <ul className="divide-y">
                  {inGroup.map((row) => (
                    <QueueRow key={row.key} row={row} now={now} />
                  ))}
                </ul>
              </Card>
            </div>
          );
        })
      )}
    </section>
  );
}
