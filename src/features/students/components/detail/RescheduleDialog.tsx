"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { rescheduleBooking } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import {
  yangonDateDay,
  yangonDay,
  yangonTime,
} from "@/features/students/lib/detail-labels";
import type { StudentDetail } from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";
import {
  ReschedulePicker,
  nextSlot,
  slotError,
  type SlotError,
} from "./ReschedulePicker";
import {
  errorMessage,
  hourLabel,
  staleCodes,
  useOutcomeSave,
} from "./outcome-action";

/** Step 2 Reschedule: move the student's open booking to another day and hour. */
export function RescheduleDialog({
  student,
  open,
  onOpenChange,
  returnFocus,
}: {
  student: StudentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus?: () => void;
}) {
  const booking = student.openBooking;
  if (!open || !booking) return null;
  return (
    <RescheduleForm
      studentId={student.id}
      studentName={student.name}
      booking={booking}
      onClose={() => onOpenChange(false)}
      returnFocus={returnFocus ?? (() => {})}
    />
  );
}

function RescheduleForm({
  studentId,
  studentName,
  booking: current,
  onClose,
  returnFocus,
}: {
  studentId: number;
  studentName: string;
  booking: NonNullable<StudentDetail["openBooking"]>;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.reschedule;
  const prefix = useId();
  // Fixed when the dialog opens: a refetch under it must not change which booking it moves.
  const [booking] = useState(current);
  const [initial] = useState(nextSlot);
  const [date, setDate] = useState(initial.date);
  const [hour, setHour] = useState(initial.hour);
  const [fieldError, setFieldError] = useState<SlotError | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { save, pending } = useOutcomeSave();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    const invalid = slotError(date, hour, booking.startsAt);
    setFieldError(invalid);
    if (invalid) {
      document
        .getElementById(prefix + (invalid === "dateRequired" ? "date" : "hour"))
        ?.focus();
      return;
    }
    const result = await save(() =>
      rescheduleBooking({
        studentId,
        bookingId: booking.id,
        expectedStartsAt: booking.startsAt,
        date,
        hour,
      }),
    );
    if (!result) return;
    if (result.ok) {
      toast.success(
        t.moved
          .replace("{day}", yangonDateDay(date, locale))
          .replace("{time}", hourLabel(hour)),
      );
      onClose();
      return;
    }
    const message = errorMessage(t.errors, result.code, dictionary.errors.studentDeactivated);
    if (staleCodes.includes(result.code)) {
      toast.error(message);
      onClose();
      return;
    }
    // SLOT_TAKEN / BLOCKED / failures: the picker stays open.
    setError(message);
  }

  const formId = prefix + "form";
  return (
    <StudentDialogFrame
      title={t.title}
      description={t.description
        .replace("{name}", studentName)
        .replace("{day}", yangonDay(booking.startsAt, locale))
        .replace("{time}", yangonTime(booking.startsAt, locale))}
      busy={pending}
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
              disabled={pending}
            >
              {pending ? t.saving : t.save}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={pending}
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
        className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={submit}
      >
        <fieldset disabled={pending} aria-busy={pending} className="min-w-0">
          <ReschedulePicker
            idPrefix={prefix}
            date={date}
            hour={hour}
            onDate={(value) => {
              setDate(value);
              setFieldError(null);
              setError(null);
            }}
            onHour={(value) => {
              setHour(value);
              setFieldError(null);
              setError(null);
            }}
            error={fieldError}
          />
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
