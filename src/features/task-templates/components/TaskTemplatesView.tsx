"use client";

import Link from "next/link";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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
import { useTemplateSummary } from "../queries";

const columns = [
  "template",
  "revision",
  "tasks",
  "steps",
  "papers",
  "published",
] as const;
const numericColumns = new Set<string>(["tasks", "steps", "papers"]);

export function TaskTemplatesView() {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.list;
  const { data } = useTemplateSummary();

  return (
    <main id="main-content">
      <WorkspacePageHeader title={t.title} description={t.description} />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {!data ? (
              <TableSkeleton
                rows={1}
                label={t.tableLabel}
                className="min-w-3xl"
                compact
                columns={[
                  {
                    label: t.columns.template,
                    placeholder: "text",
                    width: "w-48",
                  },
                  {
                    label: t.columns.revision,
                    placeholder: "badge",
                    width: "w-10",
                  },
                  {
                    label: t.columns.tasks,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.columns.steps,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.columns.papers,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.columns.published,
                    placeholder: "text",
                    width: "w-24",
                  },
                ]}
              />
            ) : (
              <Table className="min-w-3xl" aria-label={t.tableLabel} compact>
                <TableHeader>
                  <TableRow>
                    {columns.map((key) => (
                      <TableHead key={key} numeric={numericColumns.has(key)}>
                        {t.columns[key]}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell>
                      <Link
                        href="/task-templates/master"
                        className="font-semibold text-primary-hover wrap-anywhere hover:underline"
                      >
                        {t.masterName}
                      </Link>
                      {data.draft && (
                        <Badge variant="warning" className="ml-2 text-xs">
                          {t.draftBadge}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="text-xs">
                        v{data.revision}
                      </Badge>
                    </TableCell>
                    <TableCell numeric className="font-semibold">
                      {data.counts.tasks}
                    </TableCell>
                    <TableCell numeric className="font-semibold">
                      {data.counts.steps}
                    </TableCell>
                    <TableCell numeric className="font-semibold">
                      {data.counts.papers}
                    </TableCell>
                    <TableCell>{formatTimestamp(data.publishedAt)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
