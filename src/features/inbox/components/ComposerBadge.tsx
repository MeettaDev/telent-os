import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type Props = ComponentProps<"button"> & { active?: boolean };

/** Action badge above the composer (Ask for a file, Book a call). Active = its drawer is open. */
export function ComposerBadge({ active, className, ...props }: Props) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "min-h-9 shrink-0 whitespace-nowrap rounded-full border border-transparent bg-muted px-3.5 text-sm pointer-coarse:min-h-11 sm:min-h-11 sm:px-4 font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        active && "border-primary bg-primary-tint text-primary-hover",
        className,
      )}
      {...props}
    />
  );
}
