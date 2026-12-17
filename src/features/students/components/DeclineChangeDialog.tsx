"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { declineChangeRequest } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { NotifyStudentCheckbox } from "@/features/notifications/components";
import { useConfirmNotifyCopy } from "@/features/notifications/useConfirmNotifyCopy";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { clearPlanDrafts } from "@/features/students/lib/plan-form";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

const MAX = 500;

/** Decline a change request with the message the student reads in the app. */
export function DeclineChangeDialog({
  studentId,
  studentName,
  requestId,
  loggedBy = false,
  onClose,
  returnFocus,
}: {
  studentId: number;
  studentName: string;
  requestId: string;
  /** 36.5: staff logged this request, so the student gets no notification; her plan page still shows the note. */
  loggedBy?: boolean;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.planChange;
  const queryClient = useQueryClient();
  const id = useId();
  const [message, setMessage] = useState("");
  const [touched, setTouched] = useState(false);
  const [notify, setNotify] = useState(false);
  const notifyCopy = useConfirmNotifyCopy();
  const [error, setError] = useState<string | null>(null);
  const empty = message.trim() === "";

  const decline = useMutation({
    mutationFn: async () => {
      try {
        return await declineChangeRequest({
          studentId,
          requestId,
          messageToStudent: message,
          notifyStudent: loggedBy ? false : notify,
        });
      } catch {
        return { ok: false as const, code: "NETWORK" as const };
      }
    },
    async onSuccess(result) {
      if (result.ok) {
        toast.success(t.success);
        onClose();
        await queryClient.invalidateQueries({ queryKey: studentKeys.all });
        return;
      }
      if (result.code === "FORBIDDEN") {
        queryClient.clear();
        clearPlanDrafts();
        window.location.replace(
          `/login?next=${encodeURIComponent(window.location.pathname)}`,
        );
        return;
      }
      if (result.code === "ALREADY_RESOLVED") {
        toast.error(t.resolved);
        onClose();
        await queryClient.invalidateQueries({ queryKey: studentKeys.all });
        return;
      }
      // 16.1: the student's account is closed (the request is frozen).
      const text =
        result.code === "STUDENT_DEACTIVATED"
          ? dictionary.errors.studentDeactivated
          : t.errors[result.code];
      setError(text);
      toast.error(text);
    },
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (empty || decline.isPending) return;
    setError(null);
    decline.mutate();
  }

  const formId = id + "form";
  const showRequired = touched && empty;
  return (
    <StudentDialogFrame
      title={t.dialogTitle}
      description={studentName}
      busy={decline.isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            <Button
              type="submit"
              form={formId}
              className="h-11 px-5 sm:px-10"
              disabled={decline.isPending}
            >
              {decline.isPending ? t.submitting : t.submit}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={decline.isPending}
              onClick={onClose}
            >
              {t.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="min-h-0 space-y-2 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={submit}
      >
        <label htmlFor={id + "msg"} className="text-sm font-semibold">
          {t.messageLabel}
        </label>
        <Textarea
          id={id + "msg"}
          value={message}
          maxLength={MAX}
          disabled={decline.isPending}
          aria-invalid={showRequired}
          aria-describedby={id + "help" + (showRequired ? " " + id + "err" : "")}
          onChange={(event) => setMessage(event.target.value)}
          onBlur={() => setTouched(true)}
        />
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <p id={id + "help"} className="text-muted-foreground">
            {loggedBy ? dictionary.bookingForStudent.decline.loggedHelp : t.messageHelp}
          </p>
          <p aria-hidden="true" className="tabular-nums text-muted-foreground">
            {t.counter.replace("{count}", String(message.length))}
          </p>
        </div>
        {showRequired && (
          <p id={id + "err"} role="alert" className="text-sm text-destructive">
            {t.required}
          </p>
        )}
        {loggedBy ? (
          <p className="text-sm text-muted-foreground">{dictionary.bookingForStudent.decline.loggedNotice}</p>
        ) : (
          <NotifyStudentCheckbox
            checked={notify}
            disabled={decline.isPending}
            helper={notifyCopy.notifyHelper}
            label={notifyCopy.notifyLabel}
            onCheckedChange={setNotify}
          />
        )}
      </form>
    </StudentDialogFrame>
  );
}
