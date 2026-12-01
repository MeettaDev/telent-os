"use client";

import Link from "next/link";
import { Fragment } from "react";
import type { Dictionary } from "@/common/i18n/dictionaries";
import { Card, CardContent } from "@/components/ui/card";
import { yangonToday } from "@/features/consultations/lib/yangon";
import { useConsultationsToday } from "@/features/consultations/queries";
import { todayMetrics } from "@/features/dashboard/mocks/my-work-data";
import { cn } from "@/lib/utils";

const tones = {
  destructive: "text-destructive",
  warning: "text-warning",
  primary: "text-primary-hover",
};

function ConsultationsTile({ dictionary }: { dictionary: Dictionary }) {
  const { data, isError } = useConsultationsToday();
  const copy = dictionary.today.metrics.consultations;
  return (
    <Card className="relative transition-colors focus-within:ring-2 focus-within:ring-primary/30 hover:bg-muted/40">
      <CardContent className="p-4 lg:p-6">
        <h2 className="text-sm font-semibold text-muted-foreground">
          <Link
            href={`/consultations?day=${yangonToday()}`}
            className="outline-none after:absolute after:inset-0 after:content-['']"
          >
            {copy.label}
          </Link>
        </h2>
        <p className="mt-1 text-2xl font-semibold tabular-nums">
          {data ? data.count : isError ? "–" : "…"}
        </p>
        <p className={cn("mt-1 text-sm font-semibold", tones.primary)}>
          {copy.hint}
        </p>
      </CardContent>
    </Card>
  );
}

export function SummaryMetrics({ dictionary }: { dictionary: Dictionary }) {
  return (
    <section
      aria-label={dictionary.today.summaryLabel}
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {todayMetrics.map(({ id, count, tone }, index) => (
        <Fragment key={id}>
          {index === 2 && <ConsultationsTile dictionary={dictionary} />}
          <Card>
            <CardContent className="p-4 lg:p-6">
              <h2 className="text-sm font-semibold text-muted-foreground">
                {dictionary.today.metrics[id].label}
              </h2>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {count}
              </p>
              <p className={cn("mt-1 text-sm font-semibold", tones[tone])}>
                {dictionary.today.metrics[id].hint}
              </p>
            </CardContent>
          </Card>
        </Fragment>
      ))}
    </section>
  );
}
