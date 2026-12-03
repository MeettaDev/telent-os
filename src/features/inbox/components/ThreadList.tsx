import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ThreadRow, type ThreadRowProps } from "./ThreadRow";

type Props = {
  filters: { id: string; label: string }[];
  activeFilter: string;
  onFilter: (id: string) => void;
  filterLabel: string;
  /** Search input (ParamSearchInput) rendered above the rows. */
  search?: ReactNode;
  threads: (ThreadRowProps & { id: string })[];
  listLabel: string;
  emptyLabel: string;
  /** Rendered after the rows, e.g. a "load more" sentinel or skeleton. */
  footer?: ReactNode;
  className?: string;
};

export function ThreadList({
  filters,
  activeFilter,
  onFilter,
  filterLabel,
  search,
  threads,
  listLabel,
  emptyLabel,
  footer,
  className,
}: Props) {
  return (
    <div className={cn("flex min-h-0 w-full flex-col", className)}>
      <div
        role="group"
        aria-label={filterLabel}
        className="flex shrink-0 flex-wrap gap-1.5 px-2 py-2"
      >
        {filters.map((item) => (
          <Button
            key={item.id}
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={activeFilter === item.id}
            className={cn(
              "h-auto min-h-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11 whitespace-normal rounded-full bg-muted px-3 py-1 text-sm",
              activeFilter === item.id &&
                "bg-foreground text-background hover:bg-foreground/90",
            )}
            onClick={() => onFilter(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </div>
      {search && (
        <div className="shrink-0 px-2 pb-2 [&_input]:text-sm [&_label]:gap-1.5 [&_label]:bg-muted [&_label]:px-3">
          {search}
        </div>
      )}
      <ul
        aria-label={listLabel}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain"
      >
        {threads.map(({ id, ...row }) => (
          <li key={id}>
            <ThreadRow {...row} />
          </li>
        ))}
      </ul>
      {threads.length === 0 && (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">
          {emptyLabel}
        </p>
      )}
      {footer}
    </div>
  );
}
