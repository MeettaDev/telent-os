import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type RequestableStatus = "needs_fix" | "to_send" | "checking" | "approved" | "locked";

type Props = {
  title: string;
  /** "Legalized papers · paper 2 of 10", "Not sent · due Oct 3" or "Opens after <step>". */
  subLine: string;
  status: RequestableStatus;
  /** Localized badge text; Locked shows no badge. */
  statusLabel?: string;
  selected?: boolean;
  /** Checking, Approved and Locked are disabled by the caller (or pass it). */
  disabled?: boolean;
  onSelect?: () => void;
  className?: string;
};

/** One file choice in the Ask for a file drawer (SCREEN-009). */
export function RequestableFileRow({ title, subLine, status, statusLabel, selected, disabled, onSelect, className }: Props) {
  const off = disabled ?? (status === "checking" || status === "approved" || status === "locked");
  return (
    <button
      type="button"
      disabled={off}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-transparent bg-muted px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected && "border-primary bg-primary-tint",
        off && "cursor-not-allowed opacity-60",
        className,
      )}
    >
      <span className="min-w-0">
        <span className="block text-base font-medium wrap-anywhere">{title}</span>
        <span className="block text-sm text-muted-foreground wrap-anywhere">{subLine}</span>
      </span>
      {statusLabel && status !== "locked" ? (
        status === "needs_fix" || status === "approved" ? (
          <Badge variant={status === "approved" ? "success" : "warning"}>{statusLabel}</Badge>
        ) : status === "to_send" ? (
          <Badge variant="warning" className="border border-amber-300 bg-transparent dark:border-amber-700 dark:bg-transparent">
            {statusLabel}
          </Badge>
        ) : (
          <span className="shrink-0 text-sm font-semibold text-muted-foreground">{statusLabel}</span>
        )
      ) : null}
    </button>
  );
}
