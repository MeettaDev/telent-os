"use client";

import { Pencil } from "lucide-react";
import { AppliesTo } from "./AppliesTo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale } from "@/providers/locale-provider";
import { kindIcon, requirementVariant, useTemplateLabels } from "../labels";
import type { PageNode } from "../schemas";
import { TemplateText } from "./TemplateText";
import { TemplateTextCard } from "./TemplateTextCard";

/** An item or sub-item, read only, with its papers. "Edit text" calls `onEdit`; the caller owns the editor. */
export function NodeDialog({
  node,
  open,
  onOpenChange,
  onEdit,
}: {
  node: PageNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.dialog;
  const l = dictionary.taskTemplates.labels;
  const label = useTemplateLabels();
  const Icon = node.kind ? kindIcon[node.kind] : null;
  const columns = [
    t.columns.paper,
    t.columns.group,
    t.columns.requirement,
    t.columns.slots,
    t.columns.minimumFiles,
    t.columns.appliesTo,
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t.close}
        className="flex max-h-[calc(100dvh-2rem)] max-w-4xl flex-col overflow-hidden"
      >
        <DialogTitle className="wrap-anywhere">
          <TemplateText text={node.text.title} />
        </DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {l.itemId}: {node.stepKey ?? node.taskKey}
        </DialogDescription>
        <div className="-mx-6 mt-4 min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4">
          <div className="flex flex-wrap gap-2">
            {Icon && node.kind && (
              <Badge variant="tint" className="gap-1.5">
                <Icon aria-hidden="true" className="size-4" />
                {label.kind(node.kind)}
              </Badge>
            )}
            <Badge variant="secondary">{label.actor(node.actor)}</Badge>
            <Badge variant="secondary">
              {label.completion(node.completion)}
            </Badge>
            <Badge variant={node.required ? "tint" : "secondary"}>
              {label.requirement(node.required ? "required" : "optional")}
            </Badge>
          </div>
          <section className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {l.appliesToLabel}
            </h3>
            <AppliesTo applies={node.applies} />
          </section>
          <TemplateTextCard
            content={{
              description: node.text.description,
              guidance: node.text.guidance,
            }}
          />
          {node.papers.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-base font-semibold">{t.papersTitle}</h3>
              <div className="overflow-hidden rounded-xl border">
                <Table className="min-w-3xl" aria-label={t.papersLabel} compact>
                  <TableHeader>
                    <TableRow>
                      {columns.map((c) => (
                        <TableHead key={c}>{c}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {node.papers.map((paper) => (
                      <TableRow key={paper.code}>
                        <TableCell className="min-w-52">
                          <span className="font-semibold wrap-anywhere">
                            <TemplateText text={paper.title} />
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
                          <Badge
                            variant={requirementVariant[paper.requirement]}
                          >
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
              </div>
            </section>
          )}
        </div>
        <DialogFooter className="mt-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t.close}
          </Button>
          <Button type="button" onClick={onEdit}>
            <Pencil aria-hidden="true" />
            {t.editText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
