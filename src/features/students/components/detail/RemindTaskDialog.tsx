"use client";

import { useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";

import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { yangonDate } from "@/features/students/lib/yangon-date";
import { useRemindTask, useTaskReminderInfo } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

/** 27.2: confirm dialog for the Remind pill. Mount it per open (`key`) so each open gets a fresh requestKey. */
export function RemindTaskDialog({
  studentId,
  studentName,
  taskId,
  taskTitle,
  step,
  onClose,
}: {
  studentId: number;
  studentName: string;
  taskId: string;
  /** The title the student sees: the step's when `step` is set. */
  taskTitle: string;
  /** 38.1: remind one step (its id for the send, its key for the last-reminder line). */
  step?: { id: string; key: string };
  onClose: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.detailLayout.stage.remindDialog;
  const [requestKey] = useState(() => crypto.randomUUID());
  const [failed, setFailed] = useState(false);
  const info = useTaskReminderInfo(studentId, taskId, step?.key);
  const remind = useRemindTask(studentId);
  const sending = useRef(false); // sync guard: isPending lags a render behind a second click
  const fill = (text: string) =>
    text.replace("{name}", () => studentName).replace("{task}", () => taskTitle);

  async function send() {
    if (sending.current) return;
    sending.current = true;
    setFailed(false);
    let result;
    try {
      result = await remind.mutateAsync({ taskId, stepId: step?.id, requestKey });
    } catch {
      sending.current = false;
      setFailed(true);
      return;
    }
    if (result.ok) {
      onClose();
      toast.success(t.success);
      return;
    }
    if (result.error === "INVALID" || result.error === "FAILED") {
      sending.current = false;
      setFailed(true);
      return;
    }
    onClose();
    toast.error(fill(t.errors[result.error]));
  }

  const data = info.data?.ok ? info.data : null; // a failed read leaves the lines out
  return (
    <Dialog open onOpenChange={(open) => !open && !remind.isPending && onClose()}>
      <DialogContent closeLabel={t.close} className="max-w-md">
        <DialogTitle className="pr-6 text-lg font-semibold wrap-anywhere">
          {t.title}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground wrap-anywhere">
          {fill(t.description)}
        </DialogDescription>
        <div className="mt-3 space-y-1 text-sm text-muted-foreground">
          {info.isPending ? (
            <SkeletonBlock className="h-4 w-3/4" />
          ) : (
            data && (
              <>
                {data.lastAt && (
                  <p>
                    {t.lastReminder
                      .replace("{date}", () => yangonDate(data.lastAt!, locale, true))
                      .replace("{staff}", () => data.lastByName ?? t.unknownStaff)}
                  </p>
                )}
                {!data.notifyTasks && <p>{fill(t.notifyOff)}</p>}
              </>
            )
          )}
        </div>
        {failed && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {t.errors.failed}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={remind.isPending}
            onClick={onClose}
          >
            {t.cancel}
          </Button>
          <Button type="button" disabled={remind.isPending} onClick={() => void send()}>
            {remind.isPending && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {remind.isPending ? t.sending : t.send}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
