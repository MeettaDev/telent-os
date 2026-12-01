"use client";

import Link from "next/link";
import type { Dictionary } from "@/common/i18n/dictionaries";
import { Card, CardContent } from "@/components/ui/card";
import { yangonToday } from "@/features/consultations/lib/yangon";
import { useConsultationsToday } from "@/features/consultations/queries";
import { useStudentsSummary } from "@/features/students/queries";
import { cn } from "@/lib/utils";

const tones = {
  primary: "text-primary-hover",
  destructive: "text-destructive",
  muted: "text-muted-foreground",
};

function MetricTile({
  href,
  label,
  value,
  isError,
  hint,
  tone,
}: {
  href: string;
  label: string;
  value: number | undefined;
  isError: boolean;
  hint: string;
  tone: keyof typeof tones;
}) {
  return (
    <Card className="relative transition-colors focus-within:ring-2 focus-within:ring-primary/30 hover:bg-muted/40">
      <CardContent className="p-4 lg:p-6">
        <h2 className="text-sm font-semibold text-muted-foreground">
          <Link
            href={href}
            className="outline-none after:absolute after:inset-0 after:content-['']"
          >
            {label}
          </Link>
        </h2>
        <p className="mt-1 text-2xl font-semibold tabular-nums">
          {value !== undefined ? value : isError ? "–" : "…"}
        </p>
        <p className={cn("mt-1 text-sm font-semibold", tones[tone])}>{hint}</p>
      </CardContent>
    </Card>
  );
}

export function SummaryMetrics({ dictionary }: { dictionary: Dictionary }) {
  const consultations = useConsultationsToday();
  const summary = useStudentsSummary();
  const copy = dictionary.today.metrics;
  const noAction = summary.data?.noNextAction;
  return (
    <section
      aria-label={dictionary.today.summaryLabel}
      className="grid gap-4 sm:grid-cols-2"
    >
      <MetricTile
        href={`/consultations?day=${yangonToday()}`}
        label={copy.consultations.label}
        value={consultations.data?.count}
        isError={consultations.isError}
        hint={copy.consultations.hint}
        tone="primary"
      />
      <MetricTile
        href="/students?attention=1"
        label={copy.noAction.label}
        value={noAction}
        isError={summary.isError}
        hint={copy.noAction.hint}
        tone={noAction === 0 ? "muted" : "destructive"}
      />
    </section>
  );
}
