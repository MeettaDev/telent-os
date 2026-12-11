"use client";

import Link from "next/link";
import type { Dictionary } from "@/common/i18n/dictionaries";
import { Card, CardContent } from "@/components/ui/card";
import { useQueryClient } from "@tanstack/react-query";
import { useDashboard } from "@/features/dashboard/queries";
import { studentKeys } from "@/features/students/queries";

function MetricTile({
  href,
  label,
  value,
  isError,
  onNavigate,
}: {
  href: string;
  label: string;
  /** undefined = loading; null = no answer (shown as –). */
  value: number | null | undefined;
  isError: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Card className="relative transition-colors focus-within:ring-2 focus-within:ring-inset focus-within:ring-primary/30 hover:bg-muted/40">
      <CardContent className="flex flex-col items-center gap-1 px-3 py-3.5 text-center">
        <h2 className="text-sm font-semibold text-muted-foreground">
          <Link
            href={href}
            onClick={onNavigate}
            className="outline-none after:absolute after:inset-0 after:content-['']"
          >
            {label}
          </Link>
        </h2>
        <p className="text-2xl font-bold leading-tight tabular-nums">
          {value === null ? "–" : value !== undefined ? value : isError ? "–" : "…"}
        </p>
      </CardContent>
    </Card>
  );
}

export function SummaryMetrics({ dictionary }: { dictionary: Dictionary }) {
  // Opening Today always refetches (staleTime 0); the tiles and the queue share this one read.
  const dashboard = useDashboard({ staleTime: 0 });
  const queryClient = useQueryClient();
  const copy = dictionary.today.metrics;
  const counts = dashboard.data?.counts;
  // The list may be cached from before a change arrived: refetch so its total matches the tile.
  const refreshStudents = () =>
    void queryClient.invalidateQueries({ queryKey: studentKeys.all });
  return (
    <section
      aria-label={dictionary.today.summaryLabel}
      className="grid grid-cols-3 gap-2 md:grid-cols-5"
    >
      <MetricTile
        href="/students?review=waiting"
        label={copy.reviews.label}
        value={counts?.reviews}
        isError={dashboard.isError}
        onNavigate={refreshStudents}
      />
      <MetricTile
        href="/inbox"
        label={copy.chatReplies.label}
        value={counts?.chatReplies}
        isError={dashboard.isError}
      />
      <MetricTile
        href={
          dashboard.data
            ? `/consultations?day=${dashboard.data.today}`
            : "/consultations"
        }
        label={copy.consultations.label}
        value={counts?.consultations}
        isError={dashboard.isError}
      />
      <MetricTile
        href="/students?plans=1"
        label={copy.plans.label}
        value={counts?.plans}
        isError={dashboard.isError}
        onNavigate={refreshStudents}
      />
      <MetricTile
        href="/students?attention=1"
        label={copy.noAction.label}
        value={counts?.noNextAction}
        isError={dashboard.isError}
        onNavigate={refreshStudents}
      />
    </section>
  );
}
