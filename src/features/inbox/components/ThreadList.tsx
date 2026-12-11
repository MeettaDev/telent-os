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
        className="mx-1 mb-3 grid shrink-0 grid-flow-col auto-cols-fr gap-1 rounded-full bg-muted p-1"
      >
        {filters.map((item) => {
          const active = activeFilter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              className={cn(
                "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 py-1 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                active
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => onFilter(item.id)}
            >
              {item.label}
              {item.count !== undefined && item.count > 0 && (
                <span className="tabular-nums">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {search && (
        <div className="shrink-0 px-1 pb-2 [&_input]:text-sm [&_label]:gap-1.5 [&_label]:bg-muted [&_label]:px-3">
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
