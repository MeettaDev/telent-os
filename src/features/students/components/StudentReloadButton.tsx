"use client";

import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export function StudentReloadButton({
  fetching,
  onReload,
  errorMessage,
  className,
}: {
  fetching: boolean;
  onReload: () => Promise<unknown>;
  errorMessage: string;
  /** Replaces the list page's sizing (the detail header passes its own). */
  className?: string;
}) {
  const label = useLocale().dictionary.students.reload;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn("shrink-0", className ?? "pointer-coarse:h-11")}
      disabled={fetching}
      aria-busy={fetching}
      onClick={() => void onReload().catch(() => toast.error(errorMessage))}
    >
      <RefreshCw
        aria-hidden="true"
        className={fetching ? "motion-safe:animate-spin" : undefined}
      />
      {label}
    </Button>
  );
}
