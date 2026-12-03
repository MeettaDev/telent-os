import { cn } from "@/lib/utils";
import type { ThreadMessage } from "../lib/messages";

type Props = {
  reactions: ThreadMessage["reactions"];
  onToggle: (emoji: string) => void;
  getLabel: (reaction: ThreadMessage["reactions"][number]) => string;
};

/** Reactions under a bubble with counts; clicking one toggles the session user's own. */
export function ReactionChips({ reactions, onToggle, getLabel }: Props) {
  if (reactions.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {reactions.map((reaction) => (
        <button
          key={reaction.emoji}
          type="button"
          aria-label={getLabel(reaction)}
          aria-pressed={reaction.mine}
          onClick={() => onToggle(reaction.emoji)}
          className={cn(
            "inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border px-2 text-xs focus-visible:ring-2 focus-visible:ring-ring",
            reaction.mine ? "border-primary bg-primary-tint" : "border-border bg-card",
          )}
        >
          <span aria-hidden="true">{reaction.emoji}</span>
          <span className="font-semibold">{reaction.count}</span>
        </button>
      ))}
    </div>
  );
}
