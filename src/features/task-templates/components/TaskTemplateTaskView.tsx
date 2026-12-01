"use client";

import Link from "next/link";
import { CornerDownRight } from "lucide-react";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import {
  TableSkeleton,
  type SkeletonColumn,
} from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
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
import { kindIcon, useTemplateLabels } from "../labels";
import { useTemplateTask } from "../queries";
import { TemplateText } from "./TemplateText";
import { AppliesTo } from "./AppliesTo";
import { TemplateTextCard } from "./TemplateTextCard";

export function TaskTemplateTaskView({ taskKey }: { taskKey: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.task;
  const labels = dictionary.taskTemplates.labels;
  const label = useTemplateLabels();
  const { data: task } = useTemplateTask(taskKey);
  const root = { label: labels.taskTemplates, href: "/task-templates" };
  const master = { label: labels.master, href: "/task-templates/master" };

  // 1, 1.1, 1.2, 2 ... from the depth-first order.
  const counters: number[] = [];
  const numbers = (task?.steps ?? []).map((s) => {
    counters.length = s.depth + 1;
    counters[s.depth] = (counters[s.depth] ?? 0) + 1;
    return counters.join(".");
  });

  const columns: SkeletonColumn[] = [
    { label: t.columns.number, placeholder: "text", width: "w-6" },
    {
      label: t.columns.step,
      placeholder: "text",
      width: "w-56",
    },
    { label: t.columns.kind, placeholder: "text", width: "w-24" },
    { label: t.columns.who, placeholder: "text", width: "w-20" },
    { label: t.columns.completion, placeholder: "text", width: "w-24" },
    { label: t.columns.papers, placeholder: "text", width: "w-8" },
    { label: t.columns.appliesTo, placeholder: "text", width: "w-24" },
  ];

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={
          task ? (
            <TemplateText text={task.title} />
          ) : (
            <SkeletonBlock className="h-8 w-56" />
          )
        }
        description={
          task ? `${label.stage(task.stage)} · ${task.key}` : undefined
        }
        breadcrumbLabel={labels.taskTemplates}
        breadcrumbs={[
          root,
          master,
          { label: task ? <TemplateText text={task.title} /> : "…" },
        ]}
      />
      <div className="grid gap-5 px-4 pb-10 md:px-6 xl:px-8 2xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 2xl:order-last">
          <TemplateTextCard content={task ?? null} />
        </div>
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="min-h-12 pb-2">
            <CardTitle>{t.stepsTitle}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {!task ? (
              <TableSkeleton
                label={t.stepsLabel}
                className="min-w-4xl"
                compact
                rows={11}
                columns={columns}
              />
            ) : (
              <Table className="min-w-4xl" aria-label={t.stepsLabel} compact>
                <TableHeader>
                  <TableRow>
                    {columns.map((c) => (
                      <TableHead key={c.label}>{c.label}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {task.steps.map((step, i) => {
                    const Icon = kindIcon[step.kind];
                    const title = <TemplateText text={step.title} />;
                    const opensPapers =
                      step.kind === "upload" && step.paperCount > 0;
                    return (
                      <TableRow key={step.key}>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {numbers[i]}
                        </TableCell>
                        <TableCell
                          className="min-w-56"
                          style={{ paddingLeft: `${1 + step.depth * 1.5}rem` }}
                        >
                          <div className="flex items-start gap-2">
                            {step.depth > 0 && (
                              <CornerDownRight
                                aria-hidden="true"
                                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                              />
                            )}
                            <div className="min-w-0">
                              {opensPapers ? (
                                <Link
                                  href={`/task-templates/master/tasks/${encodeURIComponent(task.key)}/steps/${encodeURIComponent(step.key)}`}
                                  className="rounded-sm font-semibold wrap-anywhere text-primary-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {title}
                                </Link>
                              ) : (
                                <span className="font-semibold wrap-anywhere">
                                  {title}
                                </span>
                              )}
                              <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">
                                {step.key}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-2 whitespace-nowrap">
                            <Icon
                              aria-hidden="true"
                              className="size-4 text-muted-foreground"
                            />
                            {label.kind(step.kind)}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {label.actor(step.actor)}
                        </TableCell>
                        <TableCell>
                          {label.completion(step.completion)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {step.paperCount > 0 ? (
                            step.paperCount
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <AppliesTo applies={step.applies} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
