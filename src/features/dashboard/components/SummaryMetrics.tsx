"use client";

import Link from "next/link";
import type { Dictionary } from "@/common/i18n/dictionaries";
import { Card, CardContent } from "@/components/ui/card";
import { yangonToday } from "@/features/consultations/lib/yangon";
import { useConsultationsToday } from "@/features/consultations/queries";
import { useQueryClient } from "@tanstack/react-query";
import { studentKeys, useStudentsSummary } from "@/features/students/queries";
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
  onNavigate,
}: {
  href: string;
  label: string;
  value: number | undefined;
  isError: boolean;
  hint: string;
  tone: keyof typeof tones;
  onNavigate?: () => void;
}) {
  return (
    <Card className="relative transition-colors focus-within:ring-2 focus-within:ring-primary/30 hover:bg-muted/40">
      <CardContent className="p-4 lg:p-6">
        <h2 className="text-sm font-semibold text-muted-foreground">
          <Link
            href={href}
            onClick={onNavigate}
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
  const queryClient = useQueryClient();
  const copy = dictionary.today.metrics;
  const noAction = summary.data?.noNextAction;
  const changes = summary.data?.changeRequests;
  const toReview = summary.data?.documentsToReview;
  return (
    <section
      aria-label={dictionary.today.summaryLabel}
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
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
      <MetricTile
        href="/students?changes=1"
        label={copy.changeRequests.label}
        value={changes}
        isError={summary.isError}
        hint={copy.changeRequests.hint}
        tone={changes === 0 ? "muted" : "destructive"}
        // The list may be cached from before a request arrived: refetch so its total matches this tile.
        onNavigate={() =>
          void queryClient.invalidateQueries({ queryKey: studentKeys.all })
        }
      />
      <MetricTile
        href="/students?review=waiting"
        label={copy.documentsToReview.label}
        value={toReview}
        isError={summary.isError}
        hint={copy.documentsToReview.hint}
        tone={toReview === 0 ? "muted" : "destructive"}
        onNavigate={() =>
          void queryClient.invalidateQueries({ queryKey: studentKeys.all })
        }
      />
    </section>
  );
}
