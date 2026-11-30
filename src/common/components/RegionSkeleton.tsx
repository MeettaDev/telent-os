"use client";

import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

/** One pulsing placeholder bar; size it with Tailwind classes. The pulse stops with reduced motion. */
export function SkeletonBlock({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block rounded-lg bg-muted motion-safe:animate-pulse",
        className,
      )}
    />
  );
}

/** Screen-reader "loading" text for a region whose placeholders are SkeletonBlocks. */
export function LoadingStatus() {
  const { dictionary } = useLocale();
  return (
    <p role="status" className="sr-only">
      {dictionary.loadingPage}
    </p>
  );
}
