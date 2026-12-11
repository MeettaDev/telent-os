import { cn } from "@/lib/utils";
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
  selected,
  onSelect,
}: ThreadRowProps) {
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
        <span
          className={cn(
            "mt-1 line-clamp-2 block text-sm leading-5 wrap-anywhere",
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
      </span>
    </button>
  );
}
