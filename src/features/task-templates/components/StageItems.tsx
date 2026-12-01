"use client";

import { Fragment } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Ellipsis,
  Info,
  Lock,
  MapPin,
  Plus,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { kindIcon, useTemplateLabels } from "../labels";
import type { PageItem, PageNode } from "../schemas";
import { PencilButton } from "./PencilButton";
import { TemplateText } from "./TemplateText";
import { WarningMark } from "./Warnings";

export type Direction = "up" | "down";
export type RowActions = {
  /** An item with sub-items expands or collapses; anything else opens its dialog. */
  onOpen: (node: PageNode, parent: PageItem | null) => void;
  onDetails: (node: PageNode, parent: PageItem | null) => void;
  onEdit: (node: PageNode, parent: PageItem | null) => void;
  onAddSub: (item: PageItem) => void;
  /** Items only: opens "Where is it used". */
  onApplies: (item: PageItem) => void;
  onMove: (node: PageNode, parent: PageItem | null, dir: Direction) => void;
  onDelete: (node: PageNode, parent: PageItem | null) => void;
};

// Requirement drops out of the table on narrow screens; the dialog still shows it.
// Fixed widths: expanding a row never reflows the columns.
const wide = "hidden w-32 xl:table-cell";
const fromSm = "hidden w-48 sm:table-cell";
// The actions cell stays in view when the table scrolls sideways.
const actionsCell =
  "sticky end-0 w-12 pe-2 text-end bg-card group-data-[state=selected]:bg-primary-tint";

function NodeRow({
  node,
  parent,
  index,
  count,
  expanded,
  actions,
  disabled,
  readOnly,
}: {
  node: PageNode | PageItem;
  parent: PageItem | null;
  index: number;
  count: number;
  expanded: boolean;
  actions: RowActions;
  disabled: boolean;
  readOnly: boolean;
}) {
  const { dictionary } = useLocale();
  const m = dictionary.taskTemplates.master;
  const l = useTemplateLabels();
  const Icon = node.kind ? kindIcon[node.kind] : null;
  const name = l.text(node.text.title);
  const subCount = "subItems" in node ? node.subItems.length : 0;
  const expandable = subCount > 0;
  const open = () => actions.onOpen(node, parent);
  return (
    <TableRow
      onClick={open}
      data-state={expanded ? "selected" : undefined}
      className={cn(
        "group cursor-pointer data-[state=selected]:bg-primary-tint data-[state=selected]:hover:bg-primary-tint",
      )}
    >
      <TableCell className="relative min-w-44 md:pe-10">
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-1.5 gap-y-0.5",
            parent && "ms-14",
          )}
        >
          {/* The chevron expands; the title always opens the dialog. Top-level rows keep the chevron's room so titles line up. */}
          {expandable ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={m.subItems.label.replace("{item}", () => name)}
              className="-ms-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
              onClick={(event) => {
                event.stopPropagation();
                open();
              }}
            >
              <ChevronRight
                aria-hidden="true"
                className={cn(
                  "size-4 transition-transform motion-reduce:transition-none",
                  expanded && "rotate-90",
                )}
              />
            </button>
          ) : (
            !parent && (
              <span aria-hidden="true" className="-ms-1 size-6 shrink-0" />
            )
          )}
          <button
            type="button"
            className="min-w-0 cursor-pointer rounded text-left font-semibold text-primary-hover break-words hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            onClick={(event) => {
              event.stopPropagation();
              actions.onDetails(node, parent);
            }}
          >
            <TemplateText text={node.text.title} />
          </button>
          {expandable && (
            <span className="shrink-0 text-xs font-normal text-muted-foreground">
              {(subCount === 1 ? m.subItemsOne : m.subItemsMany).replace(
                "{count}",
                String(subCount),
              )}
            </span>
          )}
          {node.protected && (
            <span
              role="img"
              tabIndex={0}
              aria-label={m.protected}
              title={m.protected}
              className="shrink-0 rounded text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
              onClick={(event) => event.stopPropagation()}
            >
              <Lock aria-hidden="true" className="size-3.5" />
            </span>
          )}
          <WarningMark
            warnings={node.warnings}
            applies={node.applies}
            extra={
              [node, ...("subItems" in node ? node.subItems : [])].some((n) =>
                n.papers.some((p) => p.warnings.length > 0),
              )
                ? [m.paperWarning]
                : []
            }
          />
          {/* From md the pencil sits over the cell's end, so it takes no room while hidden. */}
          {!readOnly && (
            <PencilButton
              title={name}
              className="md:absolute md:end-1 md:top-1/2 md:-translate-y-1/2"
              onClick={() => actions.onEdit(node, parent)}
            />
          )}
        </div>
      </TableCell>
      <TableCell className={fromSm}>
        {node.kind && Icon ? (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
            {l.kind(node.kind)}
          </span>
        ) : (
          "—"
        )}
      </TableCell>
      <TableCell className={wide}>
        <Badge
          variant={node.required ? "tint" : "secondary"}
          className="text-xs"
        >
          {l.requirement(node.required ? "required" : "optional")}
        </Badge>
      </TableCell>
      {!readOnly && (
        <TableCell className={actionsCell}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                disabled={disabled}
                aria-label={m.row.actions.replace("{title}", () => name)}
                className="size-8 rounded-lg p-0"
                onClick={(event) => event.stopPropagation()}
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="min-w-48"
              onClick={(event) => event.stopPropagation()}
            >
              <DropdownMenuItem
                onSelect={() => actions.onDetails(node, parent)}
              >
                <Info aria-hidden="true" />
                {m.row.openDetails}
              </DropdownMenuItem>
              {!parent && "subItems" in node && (
                <DropdownMenuItem onSelect={() => actions.onApplies(node)}>
                  <MapPin aria-hidden="true" />
                  {m.row.appliesAction}
                </DropdownMenuItem>
              )}
              {!parent && "subItems" in node && !node.protected && (
                <DropdownMenuItem onSelect={() => actions.onAddSub(node)}>
                  <Plus aria-hidden="true" />
                  {m.row.addSubItem}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                disabled={index === 0}
                onSelect={() => actions.onMove(node, parent, "up")}
              >
                <ArrowUp aria-hidden="true" />
                {m.row.moveUp}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={index === count - 1}
                onSelect={() => actions.onMove(node, parent, "down")}
              >
                <ArrowDown aria-hidden="true" />
                {m.row.moveDown}
              </DropdownMenuItem>
              {!node.protected && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => actions.onDelete(node, parent)}
                  >
                    <Trash2 aria-hidden="true" />
                    {m.row.delete}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </TableCell>
      )}
    </TableRow>
  );
}

/** One stage: its items, each with its sub-items expanded in place beneath it. */
export function StageItems({
  stage,
  items,
  expandedIds,
  actions,
  disabled,
  readOnly = false,
  onAddItem,
}: {
  stage: string;
  items: PageItem[];
  expandedIds: string[];
  actions: RowActions;
  disabled: boolean;
  /** A published revision: no pencils, menus or Add. */
  readOnly?: boolean;
  onAddItem: () => void;
}) {
  const { dictionary } = useLocale();
  const m = dictionary.taskTemplates.master;
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader className="min-h-12 flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex items-center gap-2">
          <CardTitle className="break-words">{stage}</CardTitle>
          <Badge variant="secondary" className="text-xs tabular-nums">
            {(items.length === 1
              ? m.items.countOne
              : m.items.countMany
            ).replace("{count}", String(items.length))}
          </Badge>
        </div>
        {!readOnly && (
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            onClick={onAddItem}
          >
            <Plus aria-hidden="true" />
            {m.items.add}
          </Button>
        )}
      </CardHeader>
      <CardContent className="p-0">
        {items.length === 0 ? (
          <div className="mx-6 mb-6 rounded-xl border border-dashed px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {m.items.empty.replace("{stage}", () => stage)}
            </p>
            {!readOnly && (
              <Button
                type="button"
                variant="outline"
                className="mt-3"
                disabled={disabled}
                onClick={onAddItem}
              >
                <Plus aria-hidden="true" />
                {m.items.add}
              </Button>
            )}
          </div>
        ) : (
          <Table
            aria-label={m.items.label.replace("{stage}", () => stage)}
            className="table-fixed"
            compact
          >
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-44">
                  <span className="ms-[1.625rem]">{m.columns.item}</span>
                </TableHead>
                <TableHead className={fromSm}>{m.columns.kind}</TableHead>
                <TableHead className={wide}>{m.columns.requirement}</TableHead>
                {!readOnly && (
                  <TableHead className="sticky end-0 w-12 bg-muted">
                    <span className="sr-only">{m.columns.actions}</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item, i) => {
                const expanded = expandedIds.includes(item.id);
                return (
                  <Fragment key={item.id}>
                    <NodeRow
                      node={item}
                      parent={null}
                      index={i}
                      count={items.length}
                      expanded={expanded}
                      actions={actions}
                      disabled={disabled}
                      readOnly={readOnly}
                    />
                    {expanded && (
                      <>
                        {item.subItems.map((sub, j) => (
                          <NodeRow
                            key={sub.id}
                            node={sub}
                            parent={item}
                            index={j}
                            count={item.subItems.length}
                            expanded={false}
                            actions={actions}
                            disabled={disabled}
                            readOnly={readOnly}
                          />
                        ))}
                        {!item.protected && !readOnly && (
                          <TableRow>
                            <TableCell colSpan={4}>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="ms-14"
                                disabled={disabled}
                                onClick={() => actions.onAddSub(item)}
                              >
                                <Plus aria-hidden="true" />
                                {m.row.addSubItem}
                              </Button>
                            </TableCell>
                          </TableRow>
                        )}
                      </>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
