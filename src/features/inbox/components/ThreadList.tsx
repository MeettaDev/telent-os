import type { ReactNode } from "react";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { cn } from "@/lib/utils";
import { ThreadRow, type ThreadRowProps } from "./ThreadRow";

type Props = {
  filters: { id: string; label: string; /** Badge number, e.g. the Waiting count. */ count?: number }[];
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
  /** Rows are loading: the tabs and search stay, the rows become skeletons. */
  loading?: boolean;
  /** Replaces the rows (load error with retry). */
  error?: ReactNode;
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
  loading,
  error,
  className,
}: Props) {
  return (
    <div className={cn("flex min-h-0 w-full flex-col", className)}>
      <div
        role="group"
        aria-label={filterLabel}
        className="flex shrink-0 flex-wrap gap-1.5 px-2 py-2"
      >
        {filters.map((item) => {
          const active = activeFilter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              className={cn(
                "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                active
                  ? "border-foreground bg-foreground text-background"
                  : "border-transparent bg-muted text-muted-foreground hover:bg-primary-tint hover:text-foreground",
              )}
              onClick={() => onFilter(item.id)}
            >
              {item.label}
              {item.count !== undefined && item.count > 0 && (
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1.5 text-center text-xs font-semibold tabular-nums",
                    active ? "bg-background text-foreground" : "bg-warning/15 text-warning",
                  )}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {search && (
        <div className="shrink-0 px-2 pb-2 [&_input]:text-sm [&_label]:gap-1.5 [&_label]:bg-muted [&_label]:px-3">
          {search}
        </div>
      )}
      {loading ? (
        <div aria-busy="true" className="min-h-0 flex-1 space-y-1 overflow-hidden">
          <LoadingStatus />
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="flex min-h-11 items-start gap-3 px-3 py-3">
              <SkeletonBlock className="size-9 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <SkeletonBlock className="h-4 w-2/5" />
                  <SkeletonBlock className="h-3 w-10" />
                </div>
                <SkeletonBlock className="h-4 w-4/5" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        error ?? (
          <ul aria-label={listLabel} className="inbox-scroll min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain">
            {threads.map(({ id, ...row }) => (
              <li key={id}>
                <ThreadRow {...row} />
              </li>
            ))}
          </ul>
        )
      )}
      {!loading && !error && threads.length === 0 && (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">
          {emptyLabel}
        </p>
      )}
      {footer}
    </div>
  );
}
