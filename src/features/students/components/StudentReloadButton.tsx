"use client";

import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";

export function StudentReloadButton({
  fetching,
  onReload,
  errorMessage,
}: {
  fetching: boolean;
  onReload: () => Promise<unknown>;
  errorMessage: string;
}) {
  const label = useLocale().dictionary.students.reload;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="shrink-0 pointer-coarse:h-11"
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
