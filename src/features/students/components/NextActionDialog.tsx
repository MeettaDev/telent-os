"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { setNextAction } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import {
  ActionField,
  DueDateField,
  OwnerField,
  fieldLabel,
  useOwnerField,
} from "@/features/students/components/NextActionFields";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { studentKeys } from "@/features/students/queries";
import {
  setNextActionInputSchema,
  type SetNextActionResult,
  type StudentJourney,
} from "@/features/students/types/detail";
import { actorSchema } from "@/features/students/types/student";
import { useLocale } from "@/providers/locale-provider";

/** Set the next action, whose turn, check date and owner on a student's active journey. */
export function NextActionDialog({
  studentId,
  studentName,
  journey,
  onClose,
  returnFocus,
}: {
  studentId: number;
  studentName: string;
  journey: StudentJourney;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.students;
  const t = dictionary.studentWorkspace;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [action, setAction] = useState(journey.customAction ?? "");
  const [turn, setTurn] = useState(journey.turn);
  const [date, setDate] = useState(journey.nextCheck ?? "");
  const ownerField = useOwnerField(prefix + "owner", journey.owner);
  const [error, setError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const save = useMutation({
    mutationFn: async (
      input: Parameters<typeof setNextAction>[0],
    ): Promise<SetNextActionResult | { ok: false; code: "NETWORK" }> => {
      try {
        return await setNextAction(input);
      } catch {
        return { ok: false, code: "NETWORK" };
      }
    },
    onSuccess(result) {
      if (result.ok) {
        toast.success(s.detailDialogSuccess);
        onClose();
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        return;
      }
      if (result.code === "STALE" || result.code === "NOT_FOUND") {
        // Show what the other person saved, and make this form read-only.
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        setDone(true);
      }
      setError(
        result.code === "STALE"
          ? s.detailDialogStale
          : result.code === "NOT_FOUND"
            ? s.detailDialogGone
            : result.code === "FORBIDDEN"
              ? s.addErrors.forbidden
              : result.code === "NETWORK"
                ? s.detailDialogNetwork
                : s.addErrors.failed,
      );
    },
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (save.isPending || done) return;
    setError(null);
    setDateError(null);
    if (!ownerField.check(s.addOwnerPick)) return;
    const parsed = setNextActionInputSchema.safeParse({
      studentId,
      journeyId: journey.id,
      customAction: action,
      nextCheck: date || null,
      turn,
      ownerId: ownerField.owner?.id ?? null,
      expectedRevision: journey.revision,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (issue?.path[0] === "ownerId") {
        ownerField.setError(s.detailDialogOwnerNeeded);
        document.getElementById(ownerField.id)?.focus();
      } else if (issue?.path[0] === "nextCheck") {
        setDateError(s.addErrors.pastDueDate);
        document.getElementById(prefix + "date")?.focus();
      } else setError(s.addErrors.failed);
      return;
    }
    save.mutate(parsed.data);
  }

  const formId = prefix + "form";
  return (
    <StudentDialogFrame
      title={s.detailDialogTitle}
      description={studentName}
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
            {!done && (
              <Button
                type="submit"
                form={formId}
                className="h-11 px-5 sm:px-10"
                disabled={save.isPending}
              >
                {save.isPending ? s.addSaving : s.detailDialogSave}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={save.isPending}
              onClick={onClose}
            >
              {done ? t.close : t.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={submit}
      >
        <fieldset
          disabled={save.isPending || done}
          aria-busy={save.isPending}
          className="min-w-0 space-y-4"
        >
          <ActionField
            id={prefix + "action"}
            label={s.detailDialogAction}
            value={action}
            onChange={(event) => setAction(event.target.value)}
          />
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-6">
            <label className={`${fieldLabel} min-w-0 space-y-1.5`}>
              <span className="block">{s.detailDialogTurn}</span>
              <NativeSelect
                className="h-11"
                value={turn}
                onChange={(event) => {
                  setTurn(actorSchema.parse(event.target.value));
                  ownerField.setError(null);
                }}
              >
                {actorSchema.options.map((actor) => (
                  <option key={actor} value={actor}>
                    {t[actor]}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <DueDateField
              getMinDate={yangonToday}
              id={prefix + "date"}
              label={s.detailDialogDate}
              value={date}
              onChange={(value) => {
                setDate(value);
                setDateError(null);
              }}
              error={dateError ?? undefined}
            />
          </div>
          <OwnerField field={ownerField} label={s.detailDialogOwner} />
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
