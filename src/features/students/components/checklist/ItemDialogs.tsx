"use client";
import { useId, useState } from "react";
import {
  markItemDone,
  setItemAppointment,
  undoItemDone,
} from "@/app/(workspace)/students/step-record-actions";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { Input } from "@/components/ui/input";
import { DueDateField, fieldLabel } from "@/features/students/components/NextActionFields";
import { FormDialog } from "@/features/students/components/long-term/StepFormDialogs";
import type { StaffItem } from "@/features/students/types/checklist";
import { useLocale } from "@/providers/locale-provider";
import { useItemWrite } from "./useItemWrite";
import { yangonToday } from "@/shared/checklist/status";

/** Label above the control, the look of DueDateField's, with its error line. */
function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className={fieldLabel}>
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

type Props = {
  studentId: number;
  stepId: string;
  /** The item's title, shown in the dialog title. */
  title: string;
  item: StaffItem;
  onClose: () => void;
};

/** Set appointment: date, time, place. Mounted per open; a second save replaces the appointment. */
export function SetAppointmentDialog({ studentId, stepId, title, item, onClose }: Props) {
  const t = useLocale().dictionary.students.items;
  const id = useId();
  const [expectedLatestId] = useState(item.latestRecordId);
  const [date, setDate] = useState(item.appointment?.date ?? "");
  const [time, setTime] = useState(item.appointment?.time ?? "");
  const [place, setPlace] = useState(item.appointment?.place ?? "");
  const [touched, setTouched] = useState(false);
  const { submit, isPending, error } = useItemWrite(
    (requestId) =>
      setItemAppointment({
        studentId,
        stepId,
        requestId,
        expectedLatestId,
        date,
        time,
        place: place.trim(),
      }),
    t.appointment.saved,
    onClose,
  );
  const missing = (value: string) => (touched && value.trim() === "" ? t.required : undefined);
  return (
    <FormDialog
      title={t.appointment.title.replace("{item}", () => title)}
      saveLabel={t.appointment.save}
      isPending={isPending}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        setTouched(true);
        if (date && time && place.trim()) void submit();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <DueDateField id={`${id}date`} label={t.appointment.date} value={date} onChange={setDate} error={missing(date)} />
        <Field id={`${id}time`} label={t.appointment.time} error={missing(time)}>
          <Input
            id={`${id}time`}
            type="time"
            className="h-11"
            value={time}
            aria-invalid={!!missing(time)}
            aria-describedby={missing(time) ? `${id}time-error` : undefined}
            onChange={(event) => setTime(event.target.value)}
          />
        </Field>
      </div>
      <Field id={`${id}place`} label={t.appointment.place} error={missing(place)}>
        <Input
          id={`${id}place`}
          className="h-11"
          maxLength={200}
          autoComplete="off"
          value={place}
          aria-invalid={!!missing(place)}
          aria-describedby={missing(place) ? `${id}place-error` : undefined}
          onChange={(event) => setPlace(event.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

/** Mark done with the day it happened (not after today in Yangon). */
export function MarkDoneDialog({ studentId, stepId, title, item, onClose }: Props) {
  const t = useLocale().dictionary.students.items;
  const id = useId();
  const [expectedLatestId] = useState(item.latestRecordId);
  const [doneOn, setDoneOn] = useState(() => yangonToday());
  const [touched, setTouched] = useState(false);
  const { submit, isPending, error } = useItemWrite(
    (requestId) =>
      markItemDone({ studentId, stepId, requestId, expectedLatestId, doneOn }),
    t.markDone.saved,
    onClose,
  );
  const invalid = touched && (doneOn === "" || doneOn > yangonToday());
  return (
    <FormDialog
      title={t.markDone.title.replace("{item}", () => title)}
      saveLabel={t.markDone.save}
      isPending={isPending}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        setTouched(true);
        if (doneOn && doneOn <= yangonToday()) void submit();
      }}
    >
      <DueDateField
        id={`${id}date`}
        label={t.markDone.date}
        value={doneOn}
        onChange={setDoneOn}
        getMaxDate={yangonToday}
        error={invalid ? t.markDone.dateInvalid : undefined}
      />
    </FormDialog>
  );
}

/** Undo done: reopens the step; what it already unlocked stays open. */
export function UndoDoneDialog({ studentId, stepId, title, item, onClose }: Props) {
  const t = useLocale().dictionary.students.items;
  const { dictionary } = useLocale();
  const [expectedLatestId] = useState(item.latestRecordId);
  const { submit, isPending, error } = useItemWrite(
    (requestId) =>
      undoItemDone({ studentId, stepId, requestId, expectedLatestId }),
    t.undo.saved,
    onClose,
  );
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t.undo.title.replace("{item}", () => title)}
      description={t.undo.body}
      confirmLabel={t.undo.confirm}
      pendingLabel={dictionary.longTermPage.confirm.saving}
      cancelLabel={dictionary.longTermPage.confirm.cancel}
      tone="default"
      isPending={isPending}
      onConfirm={() => void submit()}
    >
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
