"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { ThreadMessage } from "../lib/messages";

type Props = {
  reactions: ThreadMessage["reactions"];
  nameOf: (userId: string) => string;
  labels: { pill: string; you: string; remove: string };
  onToggle: (emoji: string) => void;
};

/** One pill on the bubble's corner (emoji, then the total above 1); clicking it shows who reacted, and "You" rows remove your own. */
export function ReactionPill({ reactions, nameOf, labels, onToggle }: Props) {
  if (reactions.length === 0) return null;
  const total = reactions.reduce((sum, r) => sum + r.count, 0);
  const mine = reactions.some((r) => r.mine);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={labels.pill.replace("{list}", reactions.map((r) => `${r.emoji} ${r.count}`).join(", "))}
          className={cn(
            "inline-flex h-7 cursor-pointer items-center gap-0.5 rounded-full border px-2 text-sm shadow-sm ring-2 ring-card focus-visible:ring-ring pointer-coarse:h-9 pointer-coarse:px-3",
            mine ? "border-primary/40 bg-primary-tint" : "border-border bg-card",
          )}
        >
          {reactions.map((r) => (
            <span key={r.emoji} aria-hidden="true">
              {r.emoji}
            </span>
          ))}
          {total > 1 && <span className="ml-0.5 text-xs font-semibold">{total}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-0.5 p-1.5">
        {reactions.map((r) => {
          const names = [...(r.mine ? [labels.you] : []), ...r.users.map(nameOf)];
          const more = r.count - names.length;
          const row = (
            <>
              <span aria-hidden="true" className="text-lg">
                {r.emoji}
              </span>
              <span className="min-w-0 flex-1 wrap-anywhere">{`${names.join(", ")}${more > 0 ? `${names.length ? " " : ""}+${more}` : ""}`}</span>
              {r.mine && <span className="text-xs text-muted-foreground">{labels.remove}</span>}
            </>
          );
          const rowClass = "flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1 text-left pointer-coarse:min-h-11";
          return r.mine ? (
            <button
              key={r.emoji}
              type="button"
              onClick={() => onToggle(r.emoji)}
              className={cn(rowClass, "cursor-pointer hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring")}
            >
              {row}
            </button>
          ) : (
            <div key={r.emoji} className={rowClass}>
              {row}
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
