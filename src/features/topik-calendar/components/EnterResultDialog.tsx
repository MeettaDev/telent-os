"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { LevelFields, parseTotal } from "./LevelFields";
import { recordTopikResult } from "../actions";
import type { TopikStudentRow as StudentRow } from "../schema";
import { useStudentWrite } from "./useStudentWrite";

/** Enter or correct one student's result (mounted per open: one requestId per open). */
export function EnterResultDialog({ row, onClose }: { row: StudentRow; onClose: () => void }) {
  const { dictionary } = useLocale();
  const t = dictionary.topikCalendar.students;
  const [level, setLevel] = useState<number | null>(row.level);
  const [total, setTotal] = useState(row.totalScore === null ? "" : String(row.totalScore));
  const [touched, setTouched] = useState(false);
  const parsedTotal = parseTotal(total);
  const totalError = touched && parsedTotal === "invalid" ? t.errors.totalRange : undefined;
  const levelError = touched && level === null ? t.errors.levelPick : undefined;

  const { save, isPending, error } = useStudentWrite(
    (requestId) =>
      recordTopikResult({
        studentId: row.studentId,
        level: level!,
        totalScore: parsedTotal === "invalid" ? null : parsedTotal,
        requestId,
        expectedLatestId: row.scoreId,
      }),
    { name: row.name },
    t.toasts.resultSaved,
    `${row.studentId}`,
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
        <DialogTitle>{t.resultTitle.replace("{name}", () => row.name)}</DialogTitle>
        <form
          noValidate
          className="mt-5 flex flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (level !== null && parsedTotal !== "invalid") void save();
          }}
        >
          <fieldset disabled={isPending} className="min-w-0 space-y-4">
            <LevelFields
              level={level}
              total={total}
              onLevel={setLevel}
              onTotal={setTotal}
              levelLabel={t.fields.levelRequired}
              totalError={totalError}
            />
            {levelError && (
              <p role="alert" className="text-sm text-destructive">
                {levelError}
              </p>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="max-sm:mt-auto">
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              {t.dialog.cancel}
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
              {isPending ? t.dialog.saving : t.dialog.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
