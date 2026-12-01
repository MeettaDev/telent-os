"use client";

import { Pencil } from "lucide-react";
import type { MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

/**
 * Edit pencil beside a title. `p-0` is needed: Button's `px-4` leaves no room for the icon in 32px. Hidden until the row (a `group`) is hovered or focused; always shown below `md` (touch).
 * `title` is plain text for the accessible name; the click does not reach the row.
 */
export function PencilButton({
  title,
  onClick,
  className,
}: {
  title: string;
  onClick: () => void;
  className?: string;
}) {
  const label = useLocale().dictionary.taskTemplates.edit.editLabel.replace(
    "{title}",
    title.replace(/\{\{(\w+)\}\}/g, "$1"), // read "level", not "{{level}}", aloud
  );
  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={label}
      title={label}
      className={cn(
        "size-8 shrink-0 rounded-lg p-0 transition-opacity motion-reduce:transition-none md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100 md:focus-visible:opacity-100",
        className,
      )}
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        onClick();
      }}
    >
      <Pencil aria-hidden="true" />
    </Button>
  );
}
