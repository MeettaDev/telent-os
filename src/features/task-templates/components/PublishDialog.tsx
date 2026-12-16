"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { publishDraft } from "../actions";
import { draftErrorMessage, type Problem } from "../labels";
import { invalidateTemplates, isNotFound, usePublishCheck } from "../queries";
import { ChangeSummary } from "./ChangeSummary";
import { ProblemList } from "./ProblemList";

/**
 * Publish, in two steps: the check (problems first, then the change summary), then a confirm.
 * The version it publishes is the one the check saw, so staff publish what they reviewed.
 * Mount it only while open: the check refetches on every mount.
 */
export function PublishDialog({
  onOpenChange,
  onOpenProblem,
  titleFor,
  canOpen,
  stageName,
}: {
  onOpenChange: (open: boolean) => void;
  /** Staff chose a problem's link: the caller closes the dialog and shows the item. */
  onOpenProblem: (problem: Problem) => void;
  titleFor: (nodeKey?: string, paperCode?: string) => string | undefined;
  canOpen: (problem: Problem) => boolean;
  stageName?: (key: string) => string;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.publish;
  const queryClient = useQueryClient();
  const check = usePublishCheck();
  const data = check.data;
  const pending = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState("");
  const next = data ? data.liveRevision + 1 : 0;
  // The draft was discarded while the dialog was open: the check is a 404.
  const gone = isNotFound(check.error);
  useEffect(() => {
    if (!gone) return;
    toast.error(draftErrorMessage("NO_DRAFT", dictionary));
    void invalidateTemplates(queryClient);
    onOpenChange(false);
  }, [gone, dictionary, queryClient, onOpenChange]);
  const blocked = !data || data.problems.length > 0;

  async function publish() {
    if (!data || pending.current) return;
    pending.current = true;
    setIsPending(true);
    setError("");
    try {
      const result = await publishDraft({ version: data.version });
      if (result.ok) {
        toast.success(
          dictionary.taskTemplates.master.toast.published.replace(
            "{revision}",
            String(result.revision),
          ),
        );
        await invalidateTemplates(queryClient);
        return onOpenChange(false);
      }
      // Whatever went wrong, reload the page and the check so they show the real state.
      if (result.error === "NO_DRAFT") {
        toast.error(draftErrorMessage(result.error, dictionary));
        await invalidateTemplates(queryClient);
        return onOpenChange(false);
      }
      setError(draftErrorMessage(result.error, dictionary));
      setConfirming(false);
      await invalidateTemplates(queryClient);
    } catch {
      setError(draftErrorMessage("FAILED", dictionary));
      setConfirming(false);
      await invalidateTemplates(queryClient).catch(() => undefined);
    } finally {
      pending.current = false;
      setIsPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!pending.current) onOpenChange(open);
      }}
    >
      <DialogContent closeLabel={t.close} className="max-w-xl">
        <DialogTitle>
          {confirming
            ? t.confirmTitle.replace("{revision}", String(next))
            : t.title}
        </DialogTitle>
        <DialogDescription>
          {confirming ? t.confirmBody : t.description}
        </DialogDescription>
        {!confirming && (
          <div className="mt-4 space-y-5">
            {check.isPending ? (
              <p
                role="status"
                className="flex items-center gap-2 text-sm text-muted-foreground"
              >
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
                {t.checking}
              </p>
            ) : !data ? (
              <p role="alert" className="text-sm text-destructive">
                {t.checkFailed}
              </p>
            ) : (
              <>
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                )}
                {data.problems.length === 0 ? (
                  <p className="text-sm font-medium">{t.noProblems}</p>
                ) : (
                  <ProblemList
                    problems={data.problems}
                    titleFor={titleFor}
                    canOpen={canOpen}
                    onOpen={onOpenProblem}
                  />
                )}
                <section className="space-y-2">
                  <h3 className="text-base font-semibold">{t.changesTitle}</h3>
                  <ChangeSummary changes={data.changes} stageName={stageName} />
                </section>
              </>
            )}
          </div>
        )}
        {confirming && error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="mt-2">
          {!data && !check.isPending ? (
            <Button type="button" onClick={() => void check.refetch()}>
              {t.retry}
            </Button>
          ) : confirming ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => setConfirming(false)}
              >
                {t.back}
              </Button>
              <Button
                type="button"
                disabled={isPending}
                onClick={() => void publish()}
              >
                {isPending && (
                  <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                )}
                {isPending
                  ? t.publishing
                  : t.confirm.replace("{revision}", String(next))}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                {t.cancel}
              </Button>
              <Button
                type="button"
                disabled={blocked || check.isFetching}
                onClick={() => setConfirming(true)}
              >
                {t.review}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
