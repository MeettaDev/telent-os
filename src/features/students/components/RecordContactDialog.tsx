"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { recordContact } from "@/app/(workspace)/students/actions";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fieldLabel } from "@/features/students/components/NextActionFields";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { studentKeys } from "@/features/students/queries";
import {
  cameInByChannels,
  type CameInBy,
  type RecordContactResult,
} from "@/features/students/types/create";
import { useLocale } from "@/providers/locale-provider";

/**
 * Add one entry to a student's contact history. `requireConfirm` (the Open record path from a
 * possible existing record) makes staff confirm it is the same student first.
 */
export function RecordContactDialog({
  studentId,
  studentName,
  initialChannel,
  requireConfirm = false,
  onClose,
  returnFocus,
}: {
  studentId: number;
  studentName: string;
  initialChannel?: CameInBy;
  requireConfirm?: boolean;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.recordContact;
  const options: Record<string, string> =
    dictionary.contactHistory.options.channels;
  const queryClient = useQueryClient();
  const prefix = useId();
  // One id per opening, kept across retries, so a retry after a lost response never adds twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const [channel, setChannel] = useState<CameInBy | "">(initialChannel ?? "");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // After a failure with an unknown outcome the fields stay as sent: retry resends the same requestId.
  const [locked, setLocked] = useState(false);

  const save = useMutation({
    mutationFn: async (): Promise<RecordContactResult> => {
      if (!channel) return { ok: false, code: "INVALID" };
      try {
        return await recordContact({
          studentId,
          channel,
          note: note.trim() || null,
          requestId,
        });
      } catch {
        return { ok: false, code: "INVALID" };
      }
    },
    onSuccess(result) {
      if (result.ok) {
        toast.success(s.success.replace("{name}", result.studentName));
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        onClose();
        return;
      }
      if (result.code === "INVALID" || result.code === "STUDENT_DEACTIVATED")
        setLocked(true);
      if (result.code === "STUDENT_DEACTIVATED")
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
      setError(
        result.code === "NOT_FOUND"
          ? s.errors.notFound
          : result.code === "STUDENT_DEACTIVATED"
            ? dictionary.errors.studentDeactivated
            : result.code === "FORBIDDEN"
              ? s.errors.forbidden
              : s.errors.failed,
      );
    },
  });

  const formId = prefix + "form";
  const channelMissing = touched && !channel;
  const confirmMissing = touched && requireConfirm && !confirmed;

  return (
    <StudentDialogFrame
      title={s.title}
      description={s.intro.replace("{name}", studentName)}
      busy={save.isPending}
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
              disabled={save.isPending}
            >
              {save.isPending ? s.saving : s.save}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={save.isPending}
              onClick={onClose}
            >
              {dictionary.studentWorkspace.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          setTouched(true);
          if (!channel || (requireConfirm && !confirmed)) return;
          setError(null);
          save.mutate();
        }}
      >
        <fieldset
          disabled={save.isPending || locked}
          aria-busy={save.isPending}
          className="min-w-0 space-y-4"
        >
          <div className="min-w-0 space-y-1.5">
            <label htmlFor={prefix + "channel"} className={fieldLabel}>
              {s.channel}
            </label>
            <SelectDropdown
              id={prefix + "channel"}
              value={channel}
              invalid={channelMissing}
              onValueChange={(value) =>
                setChannel(cameInByChannels.find((c) => c === value) ?? "")
              }
              emptyLabel={dictionary.addStudent.contactChannelNone}
              options={cameInByChannels.map((option) => ({
                value: option,
                label: options[option],
              }))}
            />
            {channelMissing && (
              <span className="block text-sm text-destructive">
                {dictionary.addStudent.errors.required}
              </span>
            )}
          </div>
          <div className="min-w-0 space-y-1.5">
            <label htmlFor={prefix + "note"} className={fieldLabel}>
              {s.note}
            </label>
            <Textarea
              id={prefix + "note"}
              value={note}
              maxLength={1000}
              placeholder={s.notePlaceholder}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          {requireConfirm && (
            <div className="space-y-1.5">
              <label className="flex items-start gap-3 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={confirmed}
                  aria-invalid={confirmMissing}
                  aria-describedby={
                    confirmMissing ? prefix + "confirm-error" : undefined
                  }
                  onChange={(event) => setConfirmed(event.target.checked)}
                  className="mt-0.5 size-5 shrink-0 accent-primary"
                />
                <span>{s.confirm.replace("{name}", studentName)}</span>
              </label>
              {confirmMissing && (
                <span
                  id={prefix + "confirm-error"}
                  className="block text-sm text-destructive"
                >
                  {s.confirmRequired}
                </span>
              )}
            </div>
          )}
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
