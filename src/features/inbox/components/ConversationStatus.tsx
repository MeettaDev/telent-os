"use client";

import { Button } from "@/components/ui/button";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { useLocale } from "@/providers/locale-provider";

type Props = {
  loading: boolean;
  unavailable: boolean;
  denied: boolean;
  /** Offer "Try again" (the thread failed to load but the chat connection is fine). */
  canRetry: boolean;
  onRetry: () => void;
};

/** Skeleton while a thread loads, or the error with its retry. */
export function ConversationStatus({ loading, unavailable, denied, canRetry, onRetry }: Props) {
  const t = useLocale().dictionary.inboxWorkspace;
  return (
    <>
      {loading && (
        <div className="flex flex-col gap-3">
          <LoadingStatus />
          <SkeletonBlock className="h-12 w-2/3" />
          <SkeletonBlock className="ml-auto h-12 w-1/2" />
          <SkeletonBlock className="h-12 w-3/5" />
        </div>
      )}
      {unavailable && (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm text-destructive">
            {denied ? t.chatDenied : t.chatError}
          </p>
          {canRetry && (
            <Button type="button" size="sm" variant="outline" onClick={onRetry}>
              {t.retryLoad}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
