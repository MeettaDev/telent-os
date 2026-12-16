"use client";

import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Ellipsis,
  GripVertical,
  Lock,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { MAX_STAGES } from "../tree-schema";
import { useRouteNames } from "@/features/universities/route-names";
import { usedInText } from "../used-in";
import { useTemplateLabels } from "../labels";
import type { PageItem, TemplatePage } from "../schemas";
import { DRAG_TYPE, dragStore, finalIndex, useDragged } from "./drag";
import { builtInStageIcons, stageIcons } from "./stage-icons";

type PageStage = TemplatePage["stages"][number];

/** A stage drag carries this type, so an item drag never lights the reorder line (and the other way round). */
const STAGE_DRAG_TYPE = "application/x-meetta-template-stage";

/** One muted line: who a stage's items are for. */
function StageUsedIn({ items }: { items: PageItem[] }) {
  const { dictionary } = useLocale();
  const { routes } = useRouteNames();
  return (
    <span className="block max-w-48 truncate text-xs font-normal leading-normal text-muted-foreground [html[lang=my]_&]:leading-relaxed">
      {usedInText(items, routes, dictionary.taskTemplates.master.stages)}
    </span>
  );
}

/**
 * The Stages card: the stages in order, each opens its items. On the draft, staff reorder them by a grip handle
 * (built-in HTML5 drag) or the menu's Move up/down, and manage their own stages. Consultation is pinned first.
 */
export function StageList({
  stages,
  selected,
  readOnly,
  disabled,
  onSelect,
  onAdd,
  onEdit,
  onDelete,
  onMove,
  onDropItem,
  canDropItemOn,
}: {
  stages: PageStage[];
  selected: string | undefined;
  /** A published revision: order and names only. */
  readOnly: boolean;
  /** An action is saving. */
  disabled: boolean;
  onSelect: (stage: string) => void;
  onAdd: () => void;
  onEdit: (stage: PageStage) => void;
  onDelete: (stage: PageStage) => void;
  /** `toIndex` is the stage's final place in the list. */
  onMove: (stage: PageStage, toIndex: number) => void;
  /** A staff-added item dropped on a stage; `canDropItemOn` says which stages accept it. */
  onDropItem: (item: PageItem, stage: string) => void;
  canDropItemOn: (stage: string) => boolean;
}) {
  const { dictionary } = useLocale();
  const l = useTemplateLabels();
  const m = dictionary.taskTemplates.master;
  const t = dictionary.taskTemplates.stages;
  const dragged = useDragged();
  const [dropStage, setDropStage] = useState<string | null>(null);
  // A stage being dragged, and the gap it would land in (0 = above the first stage).
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const last = stages.length - 1;
  const full = stages.length >= MAX_STAGES;

  const move = (s: PageStage, toIndex: number) => onMove(s, toIndex);
  const endDrag = () => {
    setDragKey(null);
    setSlot(null);
  };

  return (
    <nav aria-label={m.stages.label}>
      <ul className="flex gap-1 overflow-x-auto lg:block lg:space-y-0.5 lg:overflow-visible">
        {stages.map((s, i) => {
          const pinned = s.stage === "consultation";
          const name = l.stageTitle(s);
          const Icon = s.custom ? stageIcons[s.custom.icon] : (builtInStageIcons[s.stage] ?? null);
          const active = s.stage === selected;
          return (
            <li
              key={s.stage}
              className={cn(
                "group/li relative flex shrink-0 items-center lg:w-full",
                dragKey === s.stage && "opacity-50",
              )}
              onDragOver={(event) => {
                if (
                  dragKey === null ||
                  !event.dataTransfer.types.includes(STAGE_DRAG_TYPE)
                )
                  return;
                const rect = event.currentTarget.getBoundingClientRect();
                const horizontal = !window.matchMedia("(min-width: 1024px)")
                  .matches;
                const before = horizontal
                  ? event.clientX < rect.left + rect.width / 2
                  : event.clientY < rect.top + rect.height / 2;
                // Nothing drops above Consultation: no drop zone, the cursor shows "not allowed".
                if (i === 0 && before) return setSlot(null);
                const next = before ? i : i + 1;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setSlot(next);
              }}
              onDrop={(event) => {
                if (dragKey === null || slot === null) return;
                event.preventDefault();
                const from = stages.findIndex((x) => x.stage === dragKey);
                const to = finalIndex(from, slot);
                endDrag();
                if (from >= 0 && to !== from) move(stages[from], to);
              }}
            >
              {slot === i && dragKey !== null && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1 top-[-3px] h-0.5 rounded bg-primary max-lg:inset-x-auto max-lg:inset-y-1 max-lg:start-[-3px] max-lg:h-auto max-lg:w-0.5"
                />
              )}
              {slot === i + 1 && i === last && dragKey !== null && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1 bottom-[-3px] h-0.5 rounded bg-primary max-lg:inset-x-auto max-lg:inset-y-1 max-lg:end-[-3px] max-lg:bottom-auto max-lg:h-auto max-lg:w-0.5"
                />
              )}
              {!readOnly && (
                <span className="flex size-6 shrink-0 items-center justify-center">
                  {pinned ? (
                    <span
                      role="img"
                      aria-label={t.locked}
                      title={t.locked}
                      className="text-muted-foreground"
                    >
                      <Lock aria-hidden="true" className="size-3.5" />
                    </span>
                  ) : (
                    <button
                      type="button"
                      draggable={!disabled}
                      disabled={disabled}
                      aria-label={t.drag.replace("{title}", () => name)}
                      title={t.drag.replace("{title}", () => name)}
                      className="flex size-6 cursor-grab items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-muted focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing disabled:cursor-not-allowed group-hover/li:opacity-100 max-md:opacity-100 [@media(pointer:coarse)]:opacity-100"
                      onKeyDown={(event) => {
                        if (!event.altKey) return;
                        const to =
                          event.key === "ArrowUp"
                            ? i - 1
                            : event.key === "ArrowDown"
                              ? i + 1
                              : null;
                        if (to === null) return;
                        event.preventDefault();
                        if (to >= 1 && to <= last) move(s, to);
                      }}
                      onDragStart={(event) => {
                        event.dataTransfer.setData(STAGE_DRAG_TYPE, s.stage);
                        event.dataTransfer.effectAllowed = "move";
                        const row = event.currentTarget.closest("li");
                        if (row) event.dataTransfer.setDragImage(row, 16, 16);
                        setDragKey(s.stage);
                      }}
                      onDragEnd={endDrag}
                    >
                      <GripVertical aria-hidden="true" className="size-4" />
                    </button>
                  )}
                </span>
              )}
              <button
                type="button"
                aria-current={active || undefined}
                onClick={() => onSelect(s.stage)}
                onDragOver={(event) => {
                  if (
                    !canDropItemOn(s.stage) ||
                    !event.dataTransfer.types.includes(DRAG_TYPE)
                  )
                    return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setDropStage(s.stage);
                }}
                onDragLeave={() =>
                  setDropStage((v) => (v === s.stage ? null : v))
                }
                onDrop={(event) => {
                  if (!canDropItemOn(s.stage) || !dragged) return;
                  event.preventDefault();
                  setDropStage(null);
                  dragStore.set(null);
                  onDropItem(dragged.node as PageItem, s.stage);
                }}
                className={cn(
                  dropStage === s.stage &&
                    canDropItemOn(s.stage) &&
                    "bg-primary-tint outline-2 outline-dashed outline-primary",
                  "group/stage flex min-h-9 w-auto min-w-0 flex-1 py-0.5 shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-lg px-2 text-left text-sm font-medium transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring lg:w-full",
                  active &&
                    "bg-primary-tint text-primary-hover hover:bg-primary-tint",
                )}
              >
                {/* The stage's place in the student's journey. */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular-nums text-muted-foreground",
                    active &&
                      "border-transparent bg-primary text-primary-foreground",
                  )}
                >
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 leading-normal [html[lang=my]_&]:leading-relaxed">
                    {Icon && (
                      <Icon
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    )}
                    <span className="min-w-0 whitespace-normal wrap-anywhere">
                      {name}
                    </span>
                  </span>
                  <StageUsedIn items={s.items} />
                </span>
                <span
                  className={cn(
                    "min-w-5 rounded-full bg-muted px-1.5 text-center text-xs tabular-nums text-muted-foreground",
                    active && "bg-primary/15 text-primary-hover",
                  )}
                >
                  {s.items.length}
                </span>
              </button>
              {!readOnly && !pinned && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={disabled}
                      aria-label={t.menu.replace("{title}", () => name)}
                      className="size-8 shrink-0 rounded-lg p-0"
                    >
                      <Ellipsis aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-48">
                    {s.custom && (
                      <DropdownMenuItem onSelect={() => onEdit(s)}>
                        <Pencil aria-hidden="true" />
                        {t.edit}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      disabled={i <= 1}
                      onSelect={() => move(s, i - 1)}
                    >
                      <ArrowUp aria-hidden="true" />
                      {t.moveUp}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={i >= last}
                      onSelect={() => move(s, i + 1)}
                    >
                      <ArrowDown aria-hidden="true" />
                      {t.moveDown}
                    </DropdownMenuItem>
                    {s.custom && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={s.items.length > 0}
                          onSelect={() => onDelete(s)}
                        >
                          <Trash2 aria-hidden="true" />
                          <span className="flex flex-col">
                            {t.delete}
                            {s.items.length > 0 && (
                              <span className="text-xs font-normal text-muted-foreground">
                                {t.deleteBlocked}
                              </span>
                            )}
                          </span>
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || full}
            aria-describedby={full ? "stage-limit" : undefined}
            className="mt-2 w-full"
            onClick={onAdd}
          >
            <Plus aria-hidden="true" />
            {t.add}
          </Button>
          {full && (
            <p
              id="stage-limit"
              className="mt-1 px-1 text-xs text-muted-foreground"
            >
              {t.limit.replace("{n}", String(MAX_STAGES))}
            </p>
          )}
        </>
      )}
    </nav>
  );
}
