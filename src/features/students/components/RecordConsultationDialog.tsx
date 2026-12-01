"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { recordConsultation } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import Link from "next/link";
import { consultationKeys } from "@/features/consultations/queries";
import { consultationTimes } from "@/features/consultations/types";
import {
  DueDateField,
  fieldLabel,
} from "@/features/students/components/NextActionFields";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { addDays, yangonToday } from "@/features/students/lib/student-workflow";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

const hours = consultationTimes.map((time) => Number(time.slice(0, 2)));
const yangonHour = () =>
  Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: "Asia/Yangon",
    }).format(new Date()),
  );

/** The latest started grid hour today; before the first one, yesterday's last. */
function defaultSlot() {
  const now = yangonHour();
  return now >= hours[0]
    ? { date: yangonToday(), hour: Math.min(now, hours[hours.length - 1]) }
    : { date: addDays(yangonToday(), -1), hour: hours[hours.length - 1] };
}

/** Record a consultation that already happened (a walk-in) on the student's active journey. */
export function RecordConsultationDialog({
  studentId,
  studentName,
  openBookingDate,
  onClose,
  returnFocus,
}: {
  studentId: number;
  studentName: string;
  /** Day of the student's open booking, for the link when the server finds one. */
  openBookingDate?: string | null;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.students;
  const t = dictionary.studentWorkspace;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [initial] = useState(defaultSlot);
  const [date, setDate] = useState(initial.date);
  const [hour, setHour] = useState(initial.hour);
  const [mode, setMode] = useState<"office" | "online">("office");
  const [error, setError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [hourError, setHourError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [openBooking, setOpenBooking] = useState(false);

  const save = useMutation({
    mutationFn: async (input: Parameters<typeof recordConsultation>[0]) => {
      try {
        return await recordConsultation(input);
      } catch {
        return { ok: false as const, code: "NETWORK" as const };
      }
    },
    onSuccess(result) {
      if (result.ok) {
        toast.success(s.recordSuccess);
        onClose();
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        void queryClient.invalidateQueries({ queryKey: consultationKeys.all });
        return;
      }
      if (
        result.code === "NO_JOURNEY" ||
        result.code === "OPEN_BOOKING" ||
        result.code === "ALREADY_DONE"
      ) {
        // The student changed under us: reload it and make the form read-only.
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        setDone(true);
      }
      setOpenBooking(result.code === "OPEN_BOOKING");
      const e = s.recordErrors;
      const messages = {
        NO_JOURNEY: e.noJourney,
        OPEN_BOOKING: e.openBooking,
        ALREADY_DONE: s.recordAlreadyDone,
        FORBIDDEN: e.forbidden,
        NETWORK: e.network,
        INVALID: e.invalid,
      };
      setError(messages[result.code]);
    },
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (save.isPending || done) return;
    setError(null);
    setDateError(null);
    setHourError(null);
    if (!date || date > yangonToday()) {
      setDateError(s.recordErrors.date);
      document.getElementById(prefix + "date")?.focus();
      return;
    }
    if (date === yangonToday() && hour > yangonHour()) {
      setHourError(s.recordErrors.future);
      document.getElementById(prefix + "hour")?.focus();
      return;
    }
    save.mutate({ studentId, date, hour, mode });
  }

  const formId = prefix + "form";
  return (
    <StudentDialogFrame
      title={s.recordTitle}
      description={studentName}
      busy={save.isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}{" "}
              {openBooking && (
                <Link
                  href={
                    openBookingDate
                      ? "/consultations?day=" + openBookingDate
                      : "/consultations"
                  }
                  className="font-semibold underline"
                >
                  {s.recordHintLink}
                </Link>
              )}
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
                {save.isPending ? s.addSaving : s.recordSave}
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
          <p className="text-sm text-muted-foreground">{s.recordIntro}</p>
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-6">
            <DueDateField
              id={prefix + "date"}
              label={s.recordDate}
              value={date}
              onChange={(value) => {
                setDate(value);
                setDateError(null);
                setHourError(null);
              }}
              getMaxDate={yangonToday}
              error={dateError ?? undefined}
            />
            <label className={`${fieldLabel} min-w-0 space-y-1.5`}>
              <span className="block">{s.recordHour}</span>
              <NativeSelect
                id={prefix + "hour"}
                className="h-11"
                aria-invalid={!!hourError}
                aria-describedby={hourError ? prefix + "hour-error" : undefined}
                value={hour}
                onChange={(event) => {
                  setHour(Number(event.target.value));
                  setHourError(null);
                }}
              >
                {hours.map((h) => (
                  <option
                    key={h}
                    value={h}
                    disabled={date === yangonToday() && h > yangonHour()}
                  >
                    {String(h).padStart(2, "0")}:00
                  </option>
                ))}
              </NativeSelect>
              {hourError && (
                <span
                  id={prefix + "hour-error"}
                  className="block text-sm text-destructive"
                >
                  {hourError}
                </span>
              )}
            </label>
          </div>
          <label className={`${fieldLabel} min-w-0 space-y-1.5`}>
            <span className="block">{s.recordMode}</span>
            <NativeSelect
              className="h-11"
              value={mode}
              onChange={(event) =>
                setMode(event.target.value === "online" ? "online" : "office")
              }
            >
              <option value="office">{s.recordModeOffice}</option>
              <option value="online">{s.recordModeOnline}</option>
            </NativeSelect>
          </label>
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
