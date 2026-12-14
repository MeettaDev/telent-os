"use client";

import { useId, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { FormField } from "@/common/components/FormField";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { recordTopikStudent } from "../actions";
import type {
  TopikSessionRow,
  TopikStudentSearchRow as StudentSearchRow,
} from "../schema";
import { formatDay } from "./formatDay";
import { LevelFields, parseTotal } from "./LevelFields";
import { StudentSearchSelect } from "./StudentSearchSelect";
import { useStudentWrite } from "./useStudentWrite";

/** Record a student on a session (mounted per open: one requestId per open). */
export function RecordStudentDialog({
  sessions,
  today,
  onClose,
}: {
  sessions: TopikSessionRow[];
  /** Yangon date from the server. */
  today: string;
  onClose: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.topikCalendar.students;
  const prefix = useId();
  const [student, setStudent] = useState<StudentSearchRow | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [level, setLevel] = useState<number | null>(null);
  const [total, setTotal] = useState("");
  const [touched, setTouched] = useState(false);

  // Every session: staff may record without a level on any of them, finished or retired included.
  const options = sessions;
  const chosen = options.find((s) => s.id === sessionId);
  const resultsOut = !!chosen && today >= chosen.testDate;
  const parsedTotal = parseTotal(total);
  const sendLevel = resultsOut ? level : null;
  const totalError =
    touched && sendLevel !== null && parsedTotal === "invalid"
      ? t.errors.totalRange
      : undefined;
  const valid =
    !!student && !!chosen && (sendLevel === null || parsedTotal !== "invalid");

  const { save, isPending, error } = useStudentWrite(
    (requestId) =>
      recordTopikStudent({
        studentId: student!.studentId,
        sessionId,
        level: sendLevel,
        totalScore:
          sendLevel !== null && parsedTotal !== "invalid" ? parsedTotal : null,
        requestId,
        expectedLatestId: student!.registrationId,
      }),
    { name: student?.name ?? "" },
    t.toasts.recorded,
    `${student?.studentId ?? ""}:${sessionId}`,
    onClose,
  );

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !isPending) onClose();
      }}
    >
      <DialogContent
        closeLabel={t.dialog.close}
        className="flex flex-col max-sm:inset-0 max-sm:h-full max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogTitle>{t.recordTitle}</DialogTitle>
        <form
          noValidate
          className="mt-5 flex flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (valid) void save();
          }}
        >
          <fieldset disabled={isPending} className="min-w-0 space-y-4">
            <FormField id={`${prefix}student`} label={t.fields.student}>
              <StudentSearchSelect
                id={`${prefix}student`}
                selected={student}
                onSelect={setStudent}
                disabled={isPending}
              />
            </FormField>
            <FormField id={`${prefix}session`} label={t.fields.session}>
              <SelectDropdown
                id={`${prefix}session`}
                value={sessionId}
                onValueChange={setSessionId}
                emptyLabel={t.fields.sessionPlaceholder}
                options={options.map((s) => ({
                  value: s.id,
                  label:
                    (s.label ?? dictionary.topikCalendar.defaultName) +
                    ` · ${formatDay(s.testDate)}` +
                    (s.status === "retired" ? ` (${t.retired})` : ""),
                }))}
              />
            </FormField>
            {chosen && resultsOut && (
              <LevelFields
                level={level}
                total={total}
                onLevel={setLevel}
                onTotal={setTotal}
                levelLabel={t.fields.level}
                totalError={totalError}
              />
            )}
            {chosen && !resultsOut && (
              <p className="text-sm text-muted-foreground">
                {t.levelOpensOn.replace("{date}", () =>
                  formatDay(chosen.testDate),
                )}
              </p>
            )}
          </fieldset>
          {touched && (!student || !chosen) && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {t.errors.pick}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="max-sm:mt-auto">
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={onClose}
            >
              {t.dialog.cancel}
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {isPending ? t.dialog.saving : t.dialog.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
