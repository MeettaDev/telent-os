"use client";

import { Copy, MoreHorizontal, Pencil, Reply, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { reactionOptions } from "../lib/reactions";

type Props = {
  /** Emoji the session user already reacted with. */
  selected: string[];
  onReact: (emoji: string) => void;
  onReply: () => void;
  /** Hidden when the message has no caption. */
  onCopy?: () => void;
  /** Own messages only. */
  onEdit?: () => void;
  onDelete?: () => void;
  /** The ⋯ menu; a tap on the bubble opens it on touch screens. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Hover bar (mouse and keyboard): six reactions, Reply and ⋯ (everything, plus Copy, Edit, Delete). Touch screens get only the menu. */
export function MessageActions({ selected, onReact, onReply, onCopy, onEdit, onDelete, open, onOpenChange }: Props) {
  const { dictionary } = useLocale();
  const t = dictionary.inboxWorkspace;
  return (
    <div className="flex items-center gap-0.5 rounded-full border border-border bg-card p-1 shadow-md">
      {reactionOptions.map(({ emoji }) => (
        <button
          key={emoji}
          type="button"
          aria-label={t.react.replace("{emoji}", emoji)}
          aria-pressed={selected.includes(emoji)}
          onClick={() => onReact(emoji)}
          className={cn(
            "flex size-8 cursor-pointer items-center justify-center rounded-full text-base transition-transform hover:scale-115 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
            selected.includes(emoji) && "bg-primary-tint",
          )}
        >
          {emoji}
        </button>
      ))}
      <Button type="button" size="icon" variant="ghost" aria-label={t.reply} onClick={onReply} className="size-8 rounded-full">
        <Reply aria-hidden="true" />
      </Button>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="icon" variant="ghost" aria-label={t.actionsLabel} className="size-8 rounded-full">
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        {/* Opens upward so the message itself stays in view (Radix flips it near the top). */}
        <DropdownMenuContent side="top" align="end">
          <div className="flex gap-1 px-1 py-1">
            {reactionOptions.map(({ emoji }) => (
              <DropdownMenuItem
                key={emoji}
                aria-label={t.react.replace("{emoji}", emoji)}
                onSelect={() => onReact(emoji)}
                className={cn("size-9 justify-center p-0 text-lg pointer-coarse:size-11", selected.includes(emoji) && "bg-primary-tint")}
              >
                {emoji}
              </DropdownMenuItem>
            ))}
          </div>
          <DropdownMenuItem onSelect={onReply} className="pointer-coarse:min-h-11">
            <Reply aria-hidden="true" /> {t.reply}
          </DropdownMenuItem>
          {onCopy && (
            <DropdownMenuItem onSelect={onCopy} className="pointer-coarse:min-h-11">
              <Copy aria-hidden="true" /> {t.copy}
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem onSelect={onEdit} className="pointer-coarse:min-h-11">
              <Pencil aria-hidden="true" /> {t.edit}
            </DropdownMenuItem>
          )}
          {onDelete && (
            <DropdownMenuItem onSelect={onDelete} className="text-destructive pointer-coarse:min-h-11">
              <Trash2 aria-hidden="true" /> {t.delete}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
