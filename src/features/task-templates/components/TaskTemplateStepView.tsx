"use client";

import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import {
  TableSkeleton,
  type SkeletonColumn,
} from "@/common/components/TableSkeleton";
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
import { requirementVariant, useTemplateLabels } from "../labels";
import { useTemplateStep } from "../queries";
import { TemplateText } from "./TemplateText";
import { AppliesTo } from "./AppliesTo";
import { TemplateTextCard } from "./TemplateTextCard";

export function TaskTemplateStepView({
  taskKey,
  stepKey,
}: {
  taskKey: string;
  stepKey: string;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.step;
  const labels = dictionary.taskTemplates.labels;
  const label = useTemplateLabels();
  const { data: step } = useTemplateStep(taskKey, stepKey);

  const columns: SkeletonColumn[] = [
    { label: t.columns.paper, placeholder: "text", width: "w-48" },
    { label: t.columns.group, placeholder: "text", width: "w-24" },
    { label: t.columns.requirement, placeholder: "badge", width: "w-20" },
    { label: t.columns.slots, placeholder: "text", width: "w-24" },
    { label: t.columns.minimumFiles, placeholder: "text", width: "w-8" },
    { label: t.columns.appliesTo, placeholder: "text", width: "w-24" },
  ];

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={
          step ? (
            <TemplateText text={step.title} />
          ) : (
            <SkeletonBlock className="h-8 w-56" />
          )
        }
        description={
          step ? `${label.kind(step.kind)} · ${step.key}` : undefined
        }
        breadcrumbLabel={labels.taskTemplates}
        breadcrumbs={[
          { label: labels.taskTemplates, href: "/task-templates" },
          { label: labels.master, href: "/task-templates/master" },
          {
            label: step ? <TemplateText text={step.taskTitle} /> : "…",
            href: `/task-templates/master/tasks/${encodeURIComponent(taskKey)}`,
          },
          { label: step ? <TemplateText text={step.title} /> : "…" },
        ]}
      />
      <div className="grid gap-5 px-4 pb-10 md:px-6 xl:px-8 2xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 2xl:order-last">
          <TemplateTextCard content={step ?? null} />
        </div>
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="min-h-12 pb-2">
            <CardTitle>{t.papersTitle}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {!step ? (
              <TableSkeleton
                label={t.papersLabel}
                className="min-w-3xl"
                compact
                rows={6}
                columns={columns}
              />
            ) : step.papers.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted-foreground">
                {t.noPapers}
              </p>
            ) : (
              <Table className="min-w-3xl" aria-label={t.papersLabel} compact>
                <TableHeader>
                  <TableRow>
                    {columns.map((c) => (
                      <TableHead key={c.label}>{c.label}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {step.papers.map((paper) => (
                    <TableRow key={paper.code}>
                      <TableCell className="min-w-52">
                        <span className="font-semibold wrap-anywhere">
                          {<TemplateText text={paper.title} />}
                        </span>
                        <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">
                          {paper.code}
                        </p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {paper.group ? (
                          label.group(paper.group)
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={requirementVariant[paper.requirement]}>
                          {label.requirement(paper.requirement)}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {paper.slots.length ? (
                          paper.slots.map(label.slot).join(" · ")
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>{paper.minimumFiles}</TableCell>
                      <TableCell>
                        <AppliesTo applies={paper.applies} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
