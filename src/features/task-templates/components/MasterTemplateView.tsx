"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale } from "@/providers/locale-provider";
import { formatTimestamp } from "@/features/universities/format";
import { useTemplateLabels } from "../labels";
import { useMasterTemplate } from "../queries";
import { AppliesTo } from "./AppliesTo";
import { TemplateText } from "./TemplateText";

// One list drives the real header and the skeleton's.
const columns = [
  { key: "stage", placeholder: "badge", width: "w-24" },
  { key: "task", placeholder: "text", width: "w-48" },
  { key: "who", placeholder: "text", width: "w-16" },
  { key: "completion", placeholder: "text", width: "w-20" },
  { key: "steps", placeholder: "text", width: "w-8" },
  { key: "appliesTo", placeholder: "text", width: "w-24" },
] as const;

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="min-w-0">
      <CardHeader className="min-h-12 flex-row items-center pb-2">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">{children}</CardContent>
    </Card>
  );
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-3 text-sm first:pt-1 last:pb-1"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function MasterTemplateView() {
  const { dictionary } = useLocale();
  const label = useTemplateLabels();
  const m = dictionary.taskTemplates.master;
  const { data } = useMasterTemplate();
  const published = data ? formatTimestamp(data.publishedAt) : "";

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={m.title}
        description={m.description}
        breadcrumbLabel={dictionary.sidebar.taskTemplates}
        breadcrumbs={[
          { label: dictionary.sidebar.taskTemplates, href: "/task-templates" },
          { label: m.title },
        ]}
      >
        {data ? (
          <Badge variant="secondary" className="text-xs">
            {m.revisionBadge
              .replace("{revision}", String(data.revision))
              .replace("{date}", published)}
          </Badge>
        ) : (
          <SkeletonBlock className="h-[22px] w-48 rounded-full" />
        )}
      </WorkspacePageHeader>
      <div className="grid gap-5 px-4 pb-10 md:px-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:px-8">
        <Card className="min-w-0 self-start overflow-hidden">
          <CardContent className="p-0">
            {!data ? (
              <TableSkeleton
                rows={11}
                label={m.tasksLabel}
                className="min-w-3xl"
                compact
                columns={columns.map(({ key, ...column }) => ({
                  label: m.columns[key],
                  ...column,
                }))}
              />
            ) : (
              <Table className="min-w-3xl" aria-label={m.tasksLabel} compact>
                <TableHeader>
                  <TableRow>
                    {columns.map(({ key }) => (
                      <TableHead key={key}>{m.columns[key]}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.tasks.map((task) => (
                    <TableRow key={task.key}>
                      <TableCell>
                        <Badge variant="secondary" className="text-xs">
                          {label.stage(task.stage)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/task-templates/master/tasks/${encodeURIComponent(task.key)}`}
                          className="font-semibold text-primary-hover wrap-anywhere hover:underline"
                        >
                          <TemplateText text={task.title} />
                        </Link>
                        <p className="text-xs text-muted-foreground wrap-anywhere">
                          {task.key}
                        </p>
                      </TableCell>
                      <TableCell>{label.actor(task.actor)}</TableCell>
                      <TableCell>{label.completion(task.completion)}</TableCell>
                      <TableCell className="font-semibold">
                        {task.stepCount}
                      </TableCell>
                      <TableCell>
                        <AppliesTo applies={task.applies} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <div className="min-w-0 space-y-5">
          <Panel title={m.revisionCard.title}>
            {data ? (
              <Rows
                rows={[
                  [m.revisionCard.live, `v${data.revision}`],
                  [m.revisionCard.published, published],
                ]}
              />
            ) : (
              <div aria-busy="true" className="space-y-3">
                <LoadingStatus />
                <SkeletonBlock className="h-5 w-full" />
                <SkeletonBlock className="h-5 w-full" />
              </div>
            )}
          </Panel>
          <Panel title={m.history.title}>
            <p className="py-2 text-sm text-muted-foreground">
              {m.history.empty}
            </p>
          </Panel>
        </div>
      </div>
    </main>
  );
}
