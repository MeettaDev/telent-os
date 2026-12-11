"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { useLocale } from "@/providers/locale-provider";
import { createPastExamUpload, savePastExam } from "../actions";
import { invalidatePastExams } from "../queries";
import {
  pastExamErrorKey,
  pastExamFormSchema,
  type PastExamRow,
  type TopikStudentSearchRow as StudentSearchRow,
} from "../schema";
import { LevelFields, parseTotal } from "./LevelFields";
import { StudentSearchSelect } from "./StudentSearchSelect";

/** Matches the server list; the server re-checks type and size. */
const ACCEPT = "image/jpeg,image/png,image/heic,image/webp,application/pdf";
const MAX_BYTES = 25 * 1024 * 1024;

type Upload = { url: string; headers: Record<string, string> };
type FileState =
  | { phase: "none" }
  | { phase: "kept"; name: string }
  | { phase: "working"; name: string; percent: number }
  | { phase: "done"; name: string }
  | { phase: "failed"; name: string; message: string };

/** PUT with progress (fetch has none). Resolves true on a 2xx. */
function put(upload: Upload, file: File, onPercent: (percent: number) => void, xhrRef: { current: XMLHttpRequest | null }) {
  return new Promise<boolean>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open("PUT", upload.url);
    for (const [name, value] of Object.entries(upload.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onPercent(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.onabort = () => resolve(false);
    xhr.send(file);
  });
}

/** Add (no `exam`) or edit one past exam. Mounted only while open; the parent keys it by exam. */
export function PastExamDialog({ exam, onClose }: { exam?: PastExamRow; onClose: () => void }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.topikCalendar.pastExams;
  const d = t.dialog;
  const errorText = t.errors as Record<string, string>;
  const queryClient = useQueryClient();
  const prefix = useId();
  const pendingRef = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const xhr = useRef<XMLHttpRequest | null>(null);
  const run = useRef(0);
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [student, setStudent] = useState<StudentSearchRow | null>(null);
  const [examLabel, setExamLabel] = useState(exam?.examLabel ?? "");
  const [testDate, setTestDate] = useState(exam?.testDate ?? "");
  const [level, setLevel] = useState<number | null>(exam?.level ?? null);
  const [total, setTotal] = useState(exam?.totalScore == null ? "" : String(exam.totalScore));
  // fileId is what Save sends: the kept file, the last good upload, or null.
  const [fileId, setFileId] = useState<string | null>(exam?.file?.id ?? null);
  const [file, setFile] = useState<FileState>(exam?.file ? { phase: "kept", name: exam.file.name } : { phase: "none" });

  useEffect(() => () => xhr.current?.abort(), []);

  const studentId = exam ? exam.studentId : student?.studentId;
  const uploading = file.phase === "working";
  const uploadFailed = file.phase === "failed";

  function clearFile() {
    run.current++;
    xhr.current?.abort();
    if (input.current) input.current.value = "";
    setFileId(null);
    setFile({ phase: "none" });
  }

  async function pick(picked: File | undefined) {
    if (!picked || studentId === undefined) return;
    const mine = ++run.current;
    const alive = () => run.current === mine;
    const fail = (message: string) => {
      if (!alive()) return;
      setFile({ phase: "failed", name: picked.name, message });
      setFileId(null);
    };
    if (picked.size > MAX_BYTES) return fail(t.errors.fileTooLarge);
    setFile({ phase: "working", name: picked.name, percent: 0 });
    try {
      const created = await createPastExamUpload({
        studentId,
        name: picked.name,
        mimeType: picked.type,
        sizeBytes: picked.size,
      });
      if (!alive()) return;
      if (!created.ok) return fail(errorText[pastExamErrorKey[created.error]] ?? t.errors.uploadFailed);
      const ok = await put(
        created.upload,
        picked,
        (percent) => alive() && setFile({ phase: "working", name: picked.name, percent }),
        xhr,
      );
      if (!alive()) return;
      if (!ok) return fail(t.errors.uploadFailed);
      setFileId(created.fileId);
      setFile({ phase: "done", name: picked.name });
    } catch {
      fail(t.errors.uploadFailed);
    }
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pendingRef.current || uploading || uploadFailed) return;
    const parsedTotal = parseTotal(total);
    const parsed = pastExamFormSchema.safeParse({
      studentId,
      examLabel,
      testDate,
      level,
      totalScore: parsedTotal === "invalid" ? NaN : parsedTotal,
      fileId,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        next[key] ??= errorText[issue.message] ?? t.errors.invalid;
      }
      setFieldErrors(next);
      return;
    }
    setFieldErrors({});
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await savePastExam({
        ...parsed.data,
        ...(exam ? { id: exam.id, expectedVersion: exam.version } : {}),
      });
      // Whatever the answer, the list may differ from what this dialog saw.
      await invalidatePastExams(queryClient);
      if (result.ok) {
        toast.success(exam ? t.toasts.saved : t.toasts.added);
        onClose();
        return;
      }
      const message = errorText[pastExamErrorKey[result.error]] ?? t.errors.failed;
      if (exam && (result.error === "NOT_FOUND" || result.error === "STALE_VERSION")) {
        // The version this dialog holds is old (or the row is gone): never resend it. Close with the reason.
        toast.error(message);
        onClose();
      } else if (result.error === "UPLOAD_MISMATCH") {
        clearFile();
        setFieldErrors({ file: message });
      } else setFormError(message);
    } catch {
      // A lost response may still have saved: refresh so an Add shows up.
      await invalidatePastExams(queryClient).catch(() => undefined);
      setFormError(t.errors.failed);
    } finally {
      pendingRef.current = false;
      setIsPending(false);
    }
  }

  const shown = file.phase === "none" ? null : file.name;
  const fileError = fieldErrors.file ?? (file.phase === "failed" ? file.message : undefined);
  const needStudent = studentId === undefined;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !pendingRef.current) onClose();
      }}
    >
      <DialogContent
        closeLabel={d.close}
        className="flex flex-col max-sm:inset-0 max-sm:h-full max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogTitle>{exam ? d.editTitle : d.addTitle}</DialogTitle>
        <form noValidate className="mt-5 flex flex-1 flex-col" onSubmit={(event) => void onSubmit(event)}>
          <fieldset disabled={isPending} className="min-w-0 space-y-4">
            <FormField id={`${prefix}student`} label={d.student} error={fieldErrors.studentId}>
              {exam ? (
                <p className="min-h-10 rounded-xl border border-input bg-muted/40 px-4 py-2 text-base wrap-anywhere">{exam.name}</p>
              ) : (
                <StudentSearchSelect
                  id={`${prefix}student`}
                  selected={student}
                  onSelect={(next) => {
                    // A staged file belongs to the student it was uploaded for.
                    if (next?.studentId !== student?.studentId) clearFile();
                    setStudent(next);
                  }}
                  disabled={isPending}
                  anyStudent
                />
              )}
            </FormField>
            <FormField id={`${prefix}label`} label={d.examName} error={fieldErrors.examLabel}>
              <Input
                id={`${prefix}label`}
                autoComplete="off"
                placeholder={d.examPlaceholder}
                value={examLabel}
                onChange={(event) => setExamLabel(event.target.value)}
                aria-invalid={!!fieldErrors.examLabel}
                aria-describedby={fieldErrors.examLabel ? `${prefix}label-error` : undefined}
              />
            </FormField>
            <FormField id={`${prefix}date`} label={d.testDate} error={fieldErrors.testDate}>
              <DatePicker
                id={`${prefix}date`}
                value={testDate}
                onChange={setTestDate}
                label={d.testDate}
                placeholder={d.pickDate}
                clearLabel={d.clearDate}
                locale={locale === "my" ? "my-MM" : "en-US"}
                getMaxDate={() => yangonToday()}
                aria-invalid={!!fieldErrors.testDate}
                aria-describedby={fieldErrors.testDate ? `${prefix}date-error` : undefined}
              />
            </FormField>
            <LevelFields
              level={level}
              total={total}
              onLevel={setLevel}
              onTotal={setTotal}
              levelLabel={d.level}
              noLevelLabel={d.noLevel}
              totalError={fieldErrors.totalScore}
            />
            <div className="min-w-0 space-y-1.5">
              <p id={`${prefix}file-label`} className="text-sm font-semibold">
                {d.file}
                <span className="ms-1.5 text-xs font-normal text-muted-foreground">{d.fileHint}</span>
              </p>
              <input
                ref={input}
                id={`${prefix}file`}
                type="file"
                accept={ACCEPT}
                className="sr-only"
                tabIndex={-1}
                aria-labelledby={`${prefix}file-label`}
                onChange={(event) => void pick(event.target.files?.[0])}
              />
              {shown ? (
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5">
                  {uploading ? (
                    <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />
                  ) : (
                    <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1 text-sm wrap-anywhere">{shown}</span>
                  {file.phase === "working" && (
                    <span role="status" className="text-sm text-muted-foreground tabular-nums">
                      {d.uploading.replace("{percent}", String(file.percent))}
                    </span>
                  )}
                  <div className="flex gap-2">
                    {(file.phase === "kept" || file.phase === "done") && (
                      <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>
                        {d.replaceFile}
                      </Button>
                    )}
                    {file.phase === "failed" && (
                      <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>
                        {d.retryFile}
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="ghost" onClick={clearFile}>
                      {d.removeFile}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full justify-start rounded-xl px-3 font-normal"
                  disabled={needStudent}
                  onClick={() => input.current?.click()}
                >
                  {d.chooseFile}
                </Button>
              )}
              {fileError && (
                <p role="alert" className="text-sm text-destructive">
                  {fileError}
                </p>
              )}
            </div>
          </fieldset>
          {formError && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {formError}
            </p>
          )}
          <DialogFooter className="max-sm:mt-auto">
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              {d.cancel}
            </Button>
            <Button type="submit" disabled={isPending || uploading || uploadFailed}>
              {(isPending || uploading) && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
              {isPending ? d.saving : d.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
