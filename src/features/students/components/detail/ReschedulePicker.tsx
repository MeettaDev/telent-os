"use client";

import { NativeSelect } from "@/components/ui/native-select";
import {
  DueDateField,
  fieldLabel,
} from "@/features/students/components/NextActionFields";
import {
  consultationHours,
  rescheduleSlotError,
  type SlotError as RuleError,
} from "@/features/students/lib/consultation-outcome";
import { addDays, yangonToday } from "@/features/students/lib/student-workflow";
import { useLocale } from "@/providers/locale-provider";
import { hourLabel, yangonHour } from "./outcome-action";

export type SlotError = RuleError | "dateRequired";

/** The first whole Yangon hour still ahead: today, else tomorrow's first hour. */
export function nextSlot() {
  const next = yangonHour() + 1;
  return next <= consultationHours[consultationHours.length - 1] && next >= consultationHours[0]
    ? { date: yangonToday(), hour: next }
    : next < consultationHours[0]
      ? { date: yangonToday(), hour: consultationHours[0] }
      : { date: addDays(yangonToday(), 1), hour: consultationHours[0] };
}

/** The picker's check: the shared slot rules plus an empty date. */
export function slotError(
  date: string,
  hour: number,
  currentStartsAt: string,
): SlotError | null {
  if (!date) return "dateRequired";
  return rescheduleSlotError({ date, hour }, currentStartsAt, Date.now());
}

export function HourSelect({
  id,
  label,
  value,
  onChange,
  date,
  error,
  hideFuture,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (hour: number) => void;
  date: string;
  error?: string;
  /** Walk-in: hours still ahead today are disabled; reschedule disables the ones that passed. */
  hideFuture?: boolean;
}) {
  const today = date === yangonToday();
  const now = yangonHour();
  return (
    <label className={`${fieldLabel} min-w-0 space-y-1.5`}>
      <span className="block">{label}</span>
      <NativeSelect
        id={id}
        className="h-11"
        aria-invalid={!!error}
        aria-describedby={error ? id + "-error" : undefined}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {consultationHours.map((h) => (
          <option
            key={h}
            value={h}
            disabled={today && (hideFuture ? h > now : h <= now)}
          >
            {hourLabel(h)}
          </option>
        ))}
      </NativeSelect>
      {error && (
        <span id={id + "-error"} className="block text-sm text-destructive">
          {error}
        </span>
      )}
    </label>
  );
}

/** The date and hour fields of a reschedule (the dialog and Moved in the Record outcome sheet). */
export function ReschedulePicker({
  idPrefix,
  date,
  hour,
  onDate,
  onHour,
  error,
}: {
  idPrefix: string;
  date: string;
  hour: number;
  onDate: (date: string) => void;
  onHour: (hour: number) => void;
  error: SlotError | null;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.reschedule;
  const message = error ? t.fieldErrors[error] : undefined;
  return (
    <div className="space-y-2">
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-6">
        <DueDateField
          id={idPrefix + "date"}
          label={t.date}
          value={date}
          onChange={onDate}
          getMinDate={yangonToday}
          error={error === "dateRequired" ? message : undefined}
        />
        <HourSelect
          id={idPrefix + "hour"}
          label={t.hour}
          value={hour}
          onChange={onHour}
          date={date}
          error={error && error !== "dateRequired" ? message : undefined}
        />
      </div>
      <p className="text-sm text-muted-foreground">{t.hint}</p>
    </div>
  );
}
