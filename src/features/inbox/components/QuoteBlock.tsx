import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
  author: string;
  text: string;
  /** Inside a bubble: clicking scrolls to the original. */
  onOpen?: () => void;
  /** Above the composer: shows a close button. */
  onClear?: () => void;
  clearLabel?: string;
};

export function QuoteBlock({ author, text, onOpen, onClear, clearLabel }: Props) {
  const body = (
    <span className="block min-w-0 border-l-[3px] border-primary pl-2 text-left">
      <span className="block truncate text-xs font-bold text-primary-hover">{author}</span>
      <span className="line-clamp-2 block text-xs text-muted-foreground wrap-anywhere">{text}</span>
    </span>
  );
  return (
    <div className="mb-2 flex items-center gap-1 rounded-lg bg-background/70 p-1">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 cursor-pointer rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
        >
          {body}
        </button>
      ) : (
        <div className="min-w-0 flex-1">{body}</div>
      )}
      {onClear && (
        <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={clearLabel} onClick={onClear}>
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
