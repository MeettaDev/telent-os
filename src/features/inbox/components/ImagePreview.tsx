"use client";

/* eslint-disable @next/next/no-img-element -- signed Stream links */
import {
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type TouchEvent,
} from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { GridImage } from "./ImageGrid";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  images: GridImage[];
  index: number;
  onIndexChange: (index: number) => void;
  labels: {
    /** Dialog title for assistive tech, e.g. "Photo 2 of 3". */
    page: (index: number, total: number) => string;
    close: string;
    download: string;
    previous: string;
    next: string;
  };
  /** File name used for the download. */
  getFileName: (image: GridImage, index: number) => string;
  /** Runs on the Download link; call preventDefault to download another way (cross-origin `download` is ignored). */
  onDownload?: (
    event: MouseEvent<HTMLAnchorElement>,
    image: GridImage,
    index: number,
  ) => void;
};

/** Full-screen dark viewer: Close, Download, previous/next (arrow keys or swipe). Esc closes. */
export function ImagePreview({
  open,
  onOpenChange,
  images,
  index,
  onIndexChange,
  labels,
  getFileName,
  onDownload,
}: Props) {
  const touchX = useRef<number | null>(null);
  const image = images[index];
  const last = images.length - 1;
  const go = (to: number) => onIndexChange(Math.min(Math.max(to, 0), last));

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowLeft") go(index - 1);
    if (event.key === "ArrowRight") go(index + 1);
  }
  function onTouchEnd(event: TouchEvent) {
    const start = touchX.current;
    touchX.current = null;
    if (start == null) return;
    const delta = event.changedTouches[0].clientX - start;
    if (Math.abs(delta) > 50) go(index + (delta < 0 ? 1 : -1));
  }

  if (!image) return null;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onKeyDown={onKeyDown}
          // One finger swipes between images; two fingers are a pinch to zoom and never change the image.
          onTouchStart={(event) => (touchX.current = event.touches.length === 1 ? event.touches[0].clientX : null)}
          onTouchEnd={onTouchEnd}
          className="fixed inset-0 z-50 flex flex-col text-white outline-none"
        >
          <DialogPrimitive.Title className="sr-only">
            {labels.page(index, images.length)}
          </DialogPrimitive.Title>
          <div className="flex shrink-0 items-center justify-between gap-2 p-3">
            <DialogPrimitive.Close
              aria-label={labels.close}
              className="flex size-11 cursor-pointer items-center justify-center rounded-full bg-white/15 hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white"
            >
              <X aria-hidden="true" className="size-5" />
            </DialogPrimitive.Close>
            <span className="text-sm text-white/80" aria-hidden="true">
              {images.length > 1 ? `${index + 1} / ${images.length}` : ""}
            </span>
            <a
              className={cn(
                buttonVariants({ variant: "outline" }),
                "min-h-11 min-h-11 border-white/30 bg-white/15 text-white hover:bg-white/25 hover:text-white",
              )}
              href={image.uri}
              download={getFileName(image, index)}
              onClick={(event) => onDownload?.(event, image, index)}
              aria-label={labels.download}
            >
              <Download aria-hidden="true" className="size-4" />
              <span className="max-sm:sr-only">{labels.download}</span>
            </a>
          </div>
          <div className="relative flex min-h-0 flex-1 touch-pan-y touch-pinch-zoom items-center justify-center px-2 pb-4 sm:px-16">
            <img
              src={image.uri}
              alt={labels.page(index, images.length)}
              className="max-h-full max-w-full object-contain"
            />
            {index > 0 && (
              <button
                type="button"
                aria-label={labels.previous}
                onClick={() => go(index - 1)}
                className="absolute left-2 top-1/2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/15 hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronLeft aria-hidden="true" className="size-6" />
              </button>
            )}
            {index < last && (
              <button
                type="button"
                aria-label={labels.next}
                onClick={() => go(index + 1)}
                className="absolute right-2 top-1/2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/15 hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronRight aria-hidden="true" className="size-6" />
              </button>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
