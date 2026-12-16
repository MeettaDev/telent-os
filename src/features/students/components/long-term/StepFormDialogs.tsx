"use client";
import { useId, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import {
  addBankReport,
  recordTopikHeld,
} from "@/app/(workspace)/students/long-term-actions";
import { FormField } from "@/common/components/FormField";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { recordTopikResult, recordTopikStudent } from "@/features/topik-calendar/actions";
import { formatDay } from "@/features/topik-calendar/components/formatDay";
import { LevelFields, parseTotal } from "@/features/topik-calendar/components/LevelFields";
import { invalidateTopikSessions, useTopikSessions } from "@/features/topik-calendar/queries";
import { useLocale } from "@/providers/locale-provider";
import { FileSlots, filesBusy, pickedIds, type FileSlotRules } from "./FileSlots";
import type { FileFieldValue } from "@/features/students/components/detail/application-form";
import { useLongTermWrite } from "./useLongTermWrite";

const owners = ["father", "mother", "mine", "joint"] as const;

/** Dialog frame shared by the form dialogs: title, form, error line, Cancel / Save. */
export function FormDialog({
  title,
  saveLabel,
  isPending,
  disabled = false,
  focusSave = false,
  error,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  saveLabel: string;
  isPending: boolean;
  /** Save is off while a file uploads (the form stays editable). */
  disabled?: boolean;
  /** Focus lands on the save button when the dialog opens (a confirm step). */
  focusSave?: boolean;
  error: string;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.longTermPage.confirm;
  const saveRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open onOpenChange={(next) => !next && !isPending && onClose()}>
      <DialogContent
        onOpenAutoFocus={(event) => {
          if (!focusSave) return;
          event.preventDefault();
          saveRef.current?.focus();
        }}
        closeLabel={dictionary.topikCalendar.students.dialog.close}
        className="flex flex-col max-sm:inset-0 max-sm:h-full max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogTitle>{title}</DialogTitle>
        <form
          noValidate
          className="mt-5 flex flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <fieldset disabled={isPending} className="min-w-0 space-y-4">
            {children}
          </fieldset>
          {error && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="max-sm:mt-auto">
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              {t.cancel}
            </Button>
            <Button ref={saveRef} type="submit" disabled={isPending || disabled}>
              {isPending && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
              {isPending ? t.saving : saveLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Common = { studentId: number; studentName: string; onClose: () => void };

/** Record the registration (Register current) or change the session (registered, test not taken). No level here. */
export function SessionDialog({
  studentId,
  studentName,
  change,
  expectedLatestId,
  registerSlip,
  onClose,
}: Common & {
  change: boolean;
  expectedLatestId: string | null;
  /** 36.2: the Register step's file rules at click (null: no slip offered). Frozen with the dialog. */
  registerSlip: FileSlotRules | null;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.longTermPage.session;
  const id = useId();
  const queryClient = useQueryClient();
  const sessions = useTopikSessions(false);
  const [sessionId, setSessionId] = useState("");
  const [touched, setTouched] = useState(false);
  const [slip, setSlip] = useState<Record<number, FileFieldValue>>({});
  const slipIds = pickedIds(slip);
  const slipShort = !!registerSlip && slipIds.length > 0 && slipIds.length < registerSlip.minFiles;
  const options = (sessions.data?.rows ?? []).filter((s) => s.status !== "retired");
  const { submit, isPending, error } = useLongTermWrite(
    async (requestId) => {
      const result = await recordTopikStudent({
        studentId,
        sessionId,
        level: null,
        requestId,
        expectedLatestId,
        // The slip is optional: no file, no slip fields (the 09.4 write).
        ...(registerSlip ? { expectedStepId: registerSlip.stepId } : {}),
        ...(registerSlip && slipIds.length > 0 ? { files: slipIds } : {}),
      });
      await invalidateTopikSessions(queryClient);
      return result;
    },
    dictionary.longTermPage.toasts.done,
    onClose,
  );
  return (
    <FormDialog
      title={(change ? t.changeTitle : t.registerTitle).replace("{name}", () => studentName)}
      saveLabel={t.save}
      isPending={isPending}
      disabled={filesBusy(slip)}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        setTouched(true);
        if (sessionId && !slipShort) void submit();
      }}
    >
      <FormField id={`${id}session`} label={t.field} error={touched && !sessionId ? t.pick : undefined}>
        <SelectDropdown
          id={`${id}session`}
          value={sessionId}
          onValueChange={setSessionId}
          emptyLabel={t.placeholder}
          invalid={touched && !sessionId}
          options={options.map((s) => ({
            value: s.id,
            label: `${s.label ?? dictionary.topikCalendar.defaultName} · ${formatDay(s.testDate)}`,
          }))}
        />
      </FormField>
      {sessions.data && options.length === 0 && (
        <p className="text-sm text-muted-foreground">{t.none}</p>
      )}
      {registerSlip && (
        <>
          <FileSlots
            idBase={`${id}slip`}
            studentId={studentId}
            rules={registerSlip}
            firstSlots={1}
            label={dictionary.sendForStudent.slip.label}
            hint={dictionary.sendForStudent.slip.hint}
            files={slip}
            setFiles={setSlip}
          />
          {touched && slipShort && (
            <p role="alert" className="text-sm text-destructive">
              {dictionary.reviewUpload.needMore.replace("{min}", String(registerSlip.minFiles))}
            </p>
          )}
        </>
      )}
    </FormDialog>
  );
}

/** Record the score (Score current), or the certificate level for Already has a certificate. */
export function ScoreDialog({
  studentId,
  studentName,
  held,
  expectedLatestId,
  onClose,
}: Common & { held: boolean; expectedLatestId: string | null }) {
  const { dictionary } = useLocale();
  const t = dictionary.longTermPage;
  const [level, setLevel] = useState<number | null>(null);
  const [total, setTotal] = useState("");
  const [touched, setTouched] = useState(false);
  const parsed = parseTotal(total);
  const totalScore = parsed === "invalid" ? null : parsed;
  const { submit, isPending, error } = useLongTermWrite(
    (requestId) =>
      held
        ? recordTopikHeld({ studentId, level: level!, totalScore, requestId })
        : recordTopikResult({ studentId, level: level!, totalScore, requestId, expectedLatestId }),
    t.toasts.done,
    onClose,
  );
  return (
    <FormDialog
      title={(held ? t.held.title : t.score.title).replace("{name}", () => studentName)}
      saveLabel={t.score.save}
      isPending={isPending}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        setTouched(true);
        if (level !== null && parsed !== "invalid") void submit();
      }}
    >
      {held && <p className="text-sm text-muted-foreground">{t.held.body}</p>}
      <LevelFields
        level={level}
        total={total}
        onLevel={setLevel}
        onTotal={setTotal}
        levelLabel={t.score.level}
        totalError={touched && parsed === "invalid" ? dictionary.topikCalendar.students.errors.totalRange : undefined}
      />
      {touched && level === null && (
        <p role="alert" className="text-sm text-destructive">
          {t.score.pick}
        </p>
      )}
    </FormDialog>
  );
}

/** Add a bank report for the student (the Save step). */
export function AddReportDialog({ studentId, studentName, onClose }: Common) {
  const { dictionary } = useLocale();
  const t = dictionary.longTermPage.report;
  const id = useId();
  const [amount, setAmount] = useState("");
  const [owner, setOwner] = useState<(typeof owners)[number]>("mine");
  const [touched, setTouched] = useState(false);
  const value = /^\d{1,12}$/.test(amount.trim()) ? Number(amount.trim()) : 0;
  const { submit, isPending, error } = useLongTermWrite(
    (requestId) => addBankReport({ studentId, amountMmk: value, owner, requestId }),
    dictionary.longTermPage.toasts.done,
    onClose,
  );
  const amountError = touched && value <= 0 ? t.amountError : undefined;
  return (
    <FormDialog
      title={t.title.replace("{name}", () => studentName)}
      saveLabel={t.save}
      isPending={isPending}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        setTouched(true);
        if (value > 0) void submit();
      }}
    >
      <FormField id={`${id}amount`} label={t.amount} error={amountError}>
        <Input
          id={`${id}amount`}
          inputMode="numeric"
          autoComplete="off"
          value={amount}
          aria-invalid={!!amountError}
          aria-describedby={amountError ? `${id}amount-error` : undefined}
          onChange={(event) => setAmount(event.target.value)}
        />
      </FormField>
      <FormField id={`${id}owner`} label={t.owner}>
        <SelectDropdown
          id={`${id}owner`}
          value={owner}
          onValueChange={(next) => setOwner(next as (typeof owners)[number])}
          options={owners.map((o) => ({ value: o, label: dictionary.studentWorkspace.goals.owners[o] }))}
        />
      </FormField>
    </FormDialog>
  );
}
