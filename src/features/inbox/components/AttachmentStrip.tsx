/* eslint-disable @next/next/no-img-element -- local blob previews */
import { AlertCircle, File as FileIcon, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type StripItem = {
  id: string;
  name: string;
  kind: "image" | "file";
  /** Local object URL; the thumbnail for images. */
  uri: string;
  size: number;
  /** 0 to 1 while uploading; undefined when not uploading. */
  progress?: number;
  failed?: boolean;
  /** Stream refused this file: shows `refusedLabel`, never a Retry. */
  refused?: boolean;
};

type Props = {
  items: StripItem[];
  onRemove: (id: string) => void;
  /** Retry the failed upload of one item; the button shows when set. */
  onRetry?: (id: string) => void;
  /** "Remove Bank slip.pdf". */
  removeLabel: (name: string) => string;
  failedLabel: string;
  /** Shown instead of `failedLabel` for a refused item. */
  refusedLabel?: string;
  retryLabel: string;
};

/** Picked attachments above the input; scrolls sideways inside itself, never the page. */
export function AttachmentStrip({
  items,
  onRemove,
  onRetry,
  removeLabel,
  failedLabel,
  refusedLabel,
  retryLabel,
}: Props) {
  if (items.length === 0) return null;
  return (
    <ul className="flex max-w-full min-w-0 gap-3 overflow-x-auto px-2 pb-1 pt-3">
      {items.map((item) => (
        <li
          key={item.id}
          className={cn("relative shrink-0", item.refused && refusedLabel ? "w-32" : "w-18")}
        >
          <div
            className={cn(
              "relative flex size-18 items-center justify-center overflow-hidden rounded-xl border bg-muted",
              item.failed && "border-2 border-destructive",
            )}
          >
            {item.kind === "image" ? (
              <img src={item.uri} alt="" className="size-full object-cover" />
            ) : (
              <span className="flex w-full min-w-0 flex-col items-center gap-1 px-1">
                <FileIcon
                  aria-hidden="true"
                  className="size-6 text-muted-foreground"
                />
                <span className="w-full truncate text-center text-xs">
                  {item.name}
                </span>
              </span>
            )}
            {item.progress !== undefined && !item.failed && (
              <span
                className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 text-white"
                role="status"
              >
                <Loader2 aria-hidden="true" className="size-5 animate-spin" />
                {item.progress != null && (
                  <span className="text-xs font-bold">
                    {Math.round(item.progress * 100)}%
                  </span>
                )}
              </span>
            )}
            {item.failed && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
                <AlertCircle aria-hidden="true" className="size-6" />
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onRemove(item.id)}
            aria-label={removeLabel(item.name)}
            className="absolute left-14 -top-2 flex size-6 cursor-pointer items-center justify-center rounded-full bg-foreground text-background focus-visible:ring-2 focus-visible:ring-ring max-sm:after:absolute max-sm:after:-inset-3 max-sm:after:content-['']"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
          {item.failed && (
            <p className="mt-1 text-xs text-destructive">
              {item.refused && refusedLabel ? refusedLabel : failedLabel}
              {onRetry && !item.refused && (
                <>
                  {" · "}
                  <button
                    type="button"
                    onClick={() => onRetry(item.id)}
                    className="cursor-pointer font-semibold underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {retryLabel}
                  </button>
                </>
              )}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Drop-zone highlight laid over the conversation while files are dragged in. Put it inside a `relative` parent. */
export function DropOverlay({
  active,
  label,
}: {
  active: boolean;
  label: string;
}) {
  if (!active) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-2 z-20 pointer-coarse:hidden flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary-tint/80 text-sm font-semibold text-primary-hover backdrop-blur-[1px]"
    >
      {label}
    </div>
  );
}
