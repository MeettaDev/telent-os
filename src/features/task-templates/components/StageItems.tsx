"use client";

import { Fragment, useState } from "react";
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Ellipsis,
  GripVertical,
  Info,
  Lock,
  MapPin,
  MoveRight,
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSubTrigger,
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
import { taskPerItem } from "../tree-schema";
import type { PageItem, PageNode } from "../schemas";
import {
  DRAG_TYPE,
  dragStore,
  finalIndex,
  useDragged,
} from "./drag";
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
  /** Drag: puts the row at `toIndex` among its siblings. The row shows busy until it settles. */
  onReorder: (
    node: PageNode,
    parent: PageItem | null,
    toIndex: number,
  ) => Promise<void> | void;
  /** An item (never a sub-item) to the end of another stage. */
  onMoveToStage: (item: PageItem, stage: string) => void;
};

export type StageOption = { stage: string; label: string };

/** Only staff-added items change stage: not the item, nor any of its sub-items, may be protected. */
const canChangeStage = (node: PageNode | PageItem) =>
  !node.protected &&
  (!("subItems" in node) || node.subItems.every((s) => !s.protected));

type Over = { id: string; after: boolean };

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
  siblings,
  expanded,
  actions,
  disabled,
  readOnly,
  stageKey,
  stages,
  over,
  setOver,
  dropping,
  setDropping,
}: {
  node: PageNode | PageItem;
  parent: PageItem | null;
  index: number;
  count: number;
  /** Ids of the row's list, in their current order. */
  siblings: string[];
  expanded: boolean;
  actions: RowActions;
  disabled: boolean;
  readOnly: boolean;
  stageKey: string;
  stages: StageOption[];
  over: Over | null;
  setOver: (over: Over | null) => void;
  dropping: string | null;
  setDropping: (id: string | null) => void;
}) {
  const { dictionary } = useLocale();
  const m = dictionary.taskTemplates.master;
  const l = useTemplateLabels();
  const dragged = useDragged();
  const Icon = node.kind ? kindIcon[node.kind] : null;
  const name = l.text(node.text.title);
  const subCount = "subItems" in node ? node.subItems.length : 0;
  const expandable = subCount > 0;
  const open = () => actions.onOpen(node, parent);

  // Stage moves: staff-added items only, to any stage but Consultation and their own.
  const targets =
    !parent &&
    "subItems" in node &&
    canChangeStage(node) &&
    stageKey !== "consultation"
      ? stages.filter((s) => s.stage !== "consultation" && s.stage !== stageKey)
      : [];
  // An item with sub-items only moves to a stage that stores items the same way (taskPerItem).
  const refused = (target: string) =>
    subCount > 0 && taskPerItem(stageKey) !== taskPerItem(target);
  const someRefused = targets.some((s) => refused(s.stage));
  const canReorder = count > 1;
  const showHandle = !readOnly && (canReorder || targets.length > 0);

  // Drop between rows of the same parent: the pointer's half of the row picks before or after.
  const sameList = (d: NonNullable<typeof dragged>) =>
    d.stage === stageKey && d.parentId === (parent?.id ?? null);
  const dropTarget = dragged !== null && sameList(dragged) && !disabled;
  const above = over?.id === node.id && !over.after;
  const below = over?.id === node.id && over.after;
  const isDropping = dropping === node.id;
  const lineClass = "[&>td]:shadow-[inset_0_2px_0_0_var(--color-primary)]";
  const lineBelowClass =
    "[&>td]:shadow-[inset_0_-2px_0_0_var(--color-primary)]";

  return (
    <TableRow
      onClick={open}
      data-state={expanded ? "selected" : undefined}
      aria-busy={isDropping || undefined}
      className={cn(
        "group cursor-pointer data-[state=selected]:bg-primary-tint data-[state=selected]:hover:bg-primary-tint",
        isDropping && "opacity-60",
        dragged?.node.id === node.id && "opacity-40",
        above && lineClass,
        below && lineBelowClass,
      )}
      onDragOver={(event) => {
        if (
          !dragged ||
          !dropTarget ||
          !event.dataTransfer.types.includes(DRAG_TYPE)
        )
          return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        const box = event.currentTarget.getBoundingClientRect();
        const after = event.clientY > box.top + box.height / 2;
        if (over?.id !== node.id || over.after !== after)
          setOver({ id: node.id, after });
      }}
      onDrop={(event) => {
        if (!dragged || !dropTarget) return;
        event.preventDefault();
        const slot = index + (over?.id === node.id && over.after ? 1 : 0);
        // Where the dragged row is now, not where the drag began (the list may have refetched).
        const from = siblings.indexOf(dragged.node.id);
        const toIndex = finalIndex(from, slot);
        const id = dragged.node.id;
        setOver(null);
        dragStore.set(null);
        if (from < 0 || toIndex === from) return;
        setDropping(id);
        void Promise.resolve(
          actions.onReorder(dragged.node, parent, toIndex),
        ).finally(() => setDropping(null));
      }}
    >
      <TableCell className="relative min-w-44 md:pe-10">
        <div
          className={cn(
            "flex items-center gap-x-1.5",
            parent && "ms-14",
          )}
        >
          {/* Drag handle: hover or focus shows it (always on narrow screens); arrows with Alt move the row by keyboard. */}
          {!readOnly && (
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center",
                !showHandle && "invisible",
              )}
            >
              {showHandle && (
                <button
                  type="button"
                  draggable={!disabled}
                  disabled={disabled}
                  aria-label={m.row.drag.replace("{title}", () => name)}
                  title={m.row.drag.replace("{title}", () => name)}
                  className="flex size-6 cursor-grab items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-muted focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing disabled:cursor-not-allowed group-hover:opacity-100 max-md:opacity-100 [@media(pointer:coarse)]:opacity-100"
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => {
                    if (!event.altKey) return;
                    const dir =
                      event.key === "ArrowUp"
                        ? "up"
                        : event.key === "ArrowDown"
                          ? "down"
                          : null;
                    if (!dir) return;
                    event.preventDefault();
                    if (dir === "up" ? index > 0 : index < count - 1)
                      actions.onMove(node, parent, dir);
                  }}
                  onDragStart={(event) => {
                    const row = event.currentTarget.closest("tr");
                    event.dataTransfer.setData(DRAG_TYPE, node.id);
                    event.dataTransfer.effectAllowed = "move";
                    if (row) event.dataTransfer.setDragImage(row, 16, 16);
                    dragStore.set({
                      node,
                      parentId: parent?.id ?? null,
                      stage: stageKey,
                      canCross: targets.length > 0,
                      hasSubItems: subCount > 0,
                    });
                  }}
                  onDragEnd={() => {
                    dragStore.set(null);
                    setOver(null);
                  }}
                >
                  <GripVertical aria-hidden="true" className="size-4" />
                </button>
              )}
            </span>
          )}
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
              {targets.length > 0 && (
                <DropdownMenuPrimitive.Sub>
                  <DropdownMenuSubTrigger>
                    <MoveRight
                      aria-hidden="true"
                      className="me-2 size-4 text-muted-foreground"
                    />
                    {m.row.moveToStage}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuPrimitive.Portal>
                    <DropdownMenuPrimitive.SubContent
                      sideOffset={4}
                      className="z-50 min-w-44 overflow-hidden rounded-xl border border-border bg-card p-1.5 text-card-foreground shadow-lg shadow-slate-900/10 data-[state=open]:animate-in data-[state=open]:fade-in-0"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {someRefused && (
                        <DropdownMenuLabel className="max-w-56 text-xs font-normal text-muted-foreground">
                          {m.row.moveToStageHint}
                        </DropdownMenuLabel>
                      )}
                      {targets.map((t) => (
                        <DropdownMenuItem
                          key={t.stage}
                          disabled={refused(t.stage)}
                          onSelect={() =>
                            actions.onMoveToStage(node as PageItem, t.stage)
                          }
                        >
                          {t.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuPrimitive.SubContent>
                  </DropdownMenuPrimitive.Portal>
                </DropdownMenuPrimitive.Sub>
              )}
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
  stageKey,
  stages,
}: {
  /** The stage's name. */
  stage: string;
  /** The stage's key, and every stage an item can be named as a target. */
  stageKey: string;
  stages: StageOption[];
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
  const [over, setOver] = useState<Over | null>(null);
  const [dropping, setDropping] = useState<string | null>(null);
  const rowProps = { stageKey, stages, over, setOver, dropping, setDropping };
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
                  <span className={readOnly ? "ms-[1.625rem]" : "ms-[3.5rem]"}>
                    {m.columns.item}
                  </span>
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
                      siblings={items.map((x) => x.id)}
                      expanded={expanded}
                      actions={actions}
                      disabled={disabled}
                      readOnly={readOnly}
                      {...rowProps}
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
                            siblings={item.subItems.map((x) => x.id)}
                            expanded={false}
                            actions={actions}
                            disabled={disabled}
                            readOnly={readOnly}
                            {...rowProps}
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
