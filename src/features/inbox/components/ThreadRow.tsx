"use client";

import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { ThreadAvatar } from "./ThreadAvatar";

export type ThreadRowProps = {
  name: string;
  studentId: number;
  image?: string | null;
  /** Last message time, already formatted ("09:12", "Yesterday", "Sep 30"). */
  time: string;
  preview: string;
  /** Leading icon for an attachment message; the text already says what it is. */
  previewIcon?: "photo" | "file";
  /** The student sent the last message: time in the overdue colour. */
  waiting?: boolean;
  /** Student messages this staff member has not read; hidden at 0. */
  unread?: number;
  selected?: boolean;
  onSelect: () => void;
};

export function ThreadRow({
  name,
  studentId,
  image,
  time,
  preview,
  previewIcon,
  waiting,
  unread,
  selected,
  onSelect,
}: ThreadRowProps) {
  const { dictionary } = useLocale();
  const unreadCount = unread ?? 0;
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={cn(
        "flex min-h-11 w-full min-w-0 cursor-pointer items-start gap-3 rounded-2xl px-3 py-3 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        selected && "bg-primary-tint hover:bg-primary-tint",
      )}
    >
      <ThreadAvatar name={name} studentId={studentId} image={image} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-[15px] font-semibold">{name}</span>
          <span
            className={cn(
              "shrink-0 text-xs",
              waiting ? "font-semibold text-warning" : "text-muted-foreground",
            )}
          >
            {time}
          </span>
        </span>
        <span className="mt-1 flex items-start gap-2">
          <span
            className={cn(
              "line-clamp-2 block min-w-0 flex-1 text-sm leading-5 wrap-anywhere",
              waiting ? "text-foreground/85" : "text-muted-foreground",
            )}
          >
            {previewIcon && (
              <span aria-hidden="true">
                {previewIcon === "photo" ? "📷 " : "📄 "}
              </span>
            )}
            {preview}
          </span>
          {unreadCount > 0 && (
            <span
              role="img"
              aria-label={dictionary.inboxWorkspace.unreadLabel.replace(
                "{count}",
                String(unreadCount),
              )}
              className="ml-auto min-w-5 shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums text-primary-foreground"
            >
              {unreadCount}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
