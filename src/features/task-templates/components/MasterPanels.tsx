"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { formatTimestamp } from "@/features/universities/format";
import type { useTemplateHistory } from "../queries";

export function Panel({
  title,
  action,
  children,
  className,
  variant = "default",
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /**
   * compact: side-column cards, tighter padding and a smaller title.
   * list: a nav-like card (Stages, History); a small label and rows that run nearly edge to edge.
   */
  variant?: "default" | "compact" | "list";
}) {
  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader
        className={cn(
          "min-h-12 flex-row items-center justify-between gap-2 pb-2",
          variant === "compact" && "min-h-0 px-4 pt-4",
          variant === "list" && "min-h-9 px-4 pb-1 pt-3",
        )}
      >
        <CardTitle
          className={cn(
            variant === "compact" && "text-base",
            variant === "list" &&
              "text-xs font-semibold uppercase tracking-wider text-muted-foreground",
          )}
        >
          {title}
        </CardTitle>
        {action}
      </CardHeader>
      <CardContent
        className={cn(
          "pt-0",
          variant === "compact" && "px-4 pb-4",
          variant === "list" && "px-2 pb-2",
        )}
      >
        {children}
      </CardContent>
    </Card>
  );
}

type Revision = NonNullable<
  ReturnType<typeof useTemplateHistory>["data"]
>["revisions"][number];

/** Published revisions, newest first; each links to its read-only view. */
export function HistoryList({
  revisions,
  current,
  liveRevision,
}: {
  revisions: Revision[];
  current: number | null;
  liveRevision: number | undefined;
}) {
  const { dictionary } = useLocale();
  const m = dictionary.taskTemplates.master;
  const pathname = usePathname();
  return (
    <ul aria-label={m.history.label} className="space-y-0.5">
      {revisions.map((r, i) => (
        <li key={r.revision} className="relative">
          {/* Timeline: a dot per revision, joined by a line to the next one. */}
          {i < revisions.length - 1 && (
            <span
              aria-hidden="true"
              className="absolute start-[0.8125rem] top-6 -bottom-3 w-px bg-border"
            />
          )}
          <span
            aria-hidden="true"
            className={cn(
              "absolute start-2 top-3 size-2.5 rounded-full border-2 border-card ring-1",
              r.revision === liveRevision
                ? "bg-primary ring-primary"
                : "bg-card ring-muted-foreground/50",
            )}
          />
          <Link
            href={`${pathname}?revision=${r.revision}`}
            aria-current={r.revision === current || undefined}
            aria-label={m.history.open.replace(
              "{revision}",
              String(r.revision),
            )}
            className={cn(
              "block rounded-lg py-1.5 ps-7 pe-2 text-sm transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring",
              r.revision === current && "bg-primary-tint text-primary-hover",
            )}
          >
            <span className="flex items-center gap-2 font-semibold">
              v{r.revision}
              {r.revision === liveRevision && (
                <Badge variant="tint" className="text-xs">
                  {m.history.live}
                </Badge>
              )}
            </span>
            <span className="block text-xs text-muted-foreground wrap-anywhere">
              {r.publishedByName ?? m.history.seeded}
            </span>
            <span className="block text-xs text-muted-foreground wrap-anywhere">
              {[
                formatTimestamp(r.publishedAt),
                r.publishedByName === null
                  ? null
                  : (r.changes === 1
                      ? m.history.changesOne
                      : m.history.changesMany
                    ).replace("{count}", String(r.changes)),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-2 text-sm first:pt-0 last:pb-0"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
