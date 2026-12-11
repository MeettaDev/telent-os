import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  text: string;
  /** Student messages sit left in grey; staff and Meetta system messages right. */
  from: "student" | "staff";
  /** Staff: "Hsu Wai · 08:40" above the bubble ("Meetta · 08:40" for system). Student: "May Zin · 09:12" under it. */
  meta: string;
  /** Stacked under an earlier bubble of the same run: the corner facing it tightens. */
  joinAbove?: boolean;
  /** Another bubble of the run follows: this corner tightens and the name and time wait for the last one. */
  joinBelow?: boolean;
  /** "Seen" under a staff message once the student read it. */
  seenLabel?: string;
  editedLabel?: string;
  /** Shown in place of the text ("Message deleted"). */
  deletedLabel?: string;
  /** Failed send: keeps the bubble with Retry. */
  failed?: { label: string; retryLabel: string; onRetry?: () => void };
  sending?: boolean;
  quote?: ReactNode;
  /** ImageGrid and FileRows, above the caption. */
  attachments?: ReactNode;
  reactions?: ReactNode;
  /** Hover / long-press menu trigger, positioned by the bubble. */
  actions?: ReactNode;
};

export function MessageBubble({
  text,
  from,
  meta,
  joinAbove,
  joinBelow,
  seenLabel,
  editedLabel,
  deletedLabel,
  failed,
  sending,
  quote,
  attachments,
  reactions,
  actions,
}: Props) {
  const staff = from === "staff";
  // A run shows the name and time once, under its last bubble; Seen always keeps them.
  const metaLine = [joinBelow && !seenLabel ? undefined : meta, editedLabel, seenLabel].filter(Boolean).join(" · ");
  const metaNode = metaLine ? (
    <p className="text-xs text-muted-foreground wrap-anywhere">{metaLine}</p>
  ) : null;
  return (
    <div
      className={cn(
        "group flex max-w-[85%] flex-col gap-1 md:max-w-4/5",
        staff ? "items-end self-end" : "items-start self-start",
      )}
    >
      <div className="flex min-w-0 max-w-full items-center gap-1">
        {staff && actions}
        <div
          className={cn(
            "w-fit min-w-0 max-w-full rounded-3xl px-4 py-2.5 text-[15px] leading-6 sm:px-5 sm:py-3",
            staff ? "bg-primary-tint" : "bg-muted",
            joinAbove && (staff ? "rounded-tr-md" : "rounded-tl-md"),
            joinBelow && (staff ? "rounded-br-md" : "rounded-bl-md"),
            sending && "opacity-50",
          )}
        >
          {quote}
          {!deletedLabel && attachments && (
            <div className={cn("space-y-1", text && "mb-2")}>{attachments}</div>
          )}
          {deletedLabel ? (
            <p className="italic text-muted-foreground">{deletedLabel}</p>
          ) : text ? (
            <p className="whitespace-pre-wrap wrap-anywhere">{text}</p>
          ) : null}
        </div>
        {!staff && actions}
      </div>
      {reactions}
      {metaNode}
      {failed && (
        <p className="text-xs text-destructive">
          {failed.label}
          {failed.onRetry && (
            <>
              {" · "}
              <button
                type="button"
                onClick={failed.onRetry}
                className="cursor-pointer rounded-sm font-semibold underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {failed.retryLabel}
              </button>
            </>
          )}
        </p>
      )}
    </div>
  );
}
