import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type ContentStatus = "draft" | "in_review" | "published" | "archived";

const look: Record<ContentStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  in_review: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  published:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  archived: "border border-border bg-transparent text-muted-foreground",
};

/** Draft grey, In review amber, Published green, Archived grey outline. `label` is the localized status. */
export function ContentStatusBadge({
  status,
  label,
  className,
}: {
  status: ContentStatus;
  label: string;
  className?: string;
}) {
  return (
    <Badge className={cn("px-2 py-0.5 text-xs", look[status], className)}>
      {label}
    </Badge>
  );
}
