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
};

/** Hover menu on a mouse, always-visible on touch screens (and keyboard): six reactions, Reply, Copy; Edit and Delete on own messages. */
export function MessageActions({ selected, onReact, onReply, onCopy, onEdit, onDelete }: Props) {
  const { dictionary } = useLocale();
  const t = dictionary.inboxWorkspace;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={t.actionsLabel}
          className="size-8 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <div className="flex gap-1 px-1 py-1">
          {reactionOptions.map(({ emoji }) => (
            <DropdownMenuItem
              key={emoji}
              aria-label={t.react.replace("{emoji}", emoji)}
              onSelect={() => onReact(emoji)}
              className={cn("size-9 justify-center p-0 text-lg", selected.includes(emoji) && "bg-primary-tint")}
            >
              {emoji}
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuItem onSelect={onReply}>
          <Reply aria-hidden="true" /> {t.reply}
        </DropdownMenuItem>
        {onCopy && (
          <DropdownMenuItem onSelect={onCopy}>
            <Copy aria-hidden="true" /> {t.copy}
          </DropdownMenuItem>
        )}
        {onEdit && (
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil aria-hidden="true" /> {t.edit}
          </DropdownMenuItem>
        )}
        {onDelete && (
          <DropdownMenuItem onSelect={onDelete} className="text-destructive">
            <Trash2 aria-hidden="true" /> {t.delete}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
