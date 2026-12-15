"use client";
import { useId, useRef, useState } from "react";
import { uploadForStudent } from "@/app/(workspace)/students/long-term-actions";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { FormField } from "@/common/components/FormField";
import { DatePicker } from "@/components/ui/date-picker";
import { StaffFileField } from "@/features/students/components/detail/StaffFileField";
import { type FileFieldValue } from "@/features/students/components/detail/application-form";
import { issueDateIssue } from "@/features/students/components/review/IssueDateDialog";
import { reviewDate } from "@/features/students/components/review/format";
import { yangonToday } from "@/features/students/lib/student-workflow";
import type { LongTermUpload } from "@/features/students/types/long-term-goals";
import { localized } from "@/features/task-templates/labels";
import { useLocale } from "@/providers/locale-provider";
import { FormDialog } from "./StepFormDialogs";
import { useLongTermWrite } from "./useLongTermWrite";

type Props = {
  studentId: number;
  studentName: string;
  kind: "topik" | "bank";
  /** The goals read at click; the dialog keeps it, so a refetch while open changes nothing it sends. */
  upload: LongTermUpload;
  onClose: () => void;
};

/** The step's formats as the browser's accept list (same lists as the app's step rules). */
const formatTypes = {
  image: ["image/jpeg", "image/png", "image/heic", "image/webp"],
  pdf: ["application/pdf"],
};
const certificateCode = "bank-certificate";

/** The server's window (not after today, at most a year back, Asia/Yangon); the server re-checks. */
function issueWindow() {
  const max = yangonToday();
  const min = `${Number(max.slice(0, 4)) - 1}${max.slice(4)}`;
  return { min, max, anchor: null };
}

/** 28.3: staff upload of the TOPIK certificate or the bank papers not yet approved. Mount per open. */
export function UploadDialog({ studentId, studentName, kind, upload: live, onClose }: Props) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.longTermPage;
  const review = dictionary.studentWorkspace.review.issueDate;
  const id = useId();
  const [upload] = useState(live);
  const [window] = useState(issueWindow);
  const fields =
    kind === "topik"
      ? [{ paperId: null, code: null, label: t.upload.certificate, required: true }]
      : upload.papers.map((paper) => ({
          paperId: paper.id,
          code: paper.code,
          label: localized(paper.title, locale),
          required: paper.required,
        }));
  const [files, setFiles] = useState<Record<string, FileFieldValue>>({});
  const [issuedOn, setIssuedOn] = useState("");
  const [touched, setTouched] = useState(false);
  // The waiting send's id: from the read at open, or from the server if a student sent while the dialog was open.
  const replaceId = useRef(upload.waiting?.attemptId ?? null);
  const [notice, setNotice] = useState<"first" | "again" | null>(upload.waiting ? "first" : null);
  const key = (field: (typeof fields)[number]) => field.paperId ?? "certificate";
  const chosen = fields.filter((field) => files[key(field)]?.fileId);
  const dated = chosen.some((field) => field.code === certificateCode);
  const issue = dated ? issueDateIssue(issuedOn, window) : null;
  const missing = fields.filter((field) => field.required && !files[key(field)]?.fileId);
  const busy = Object.values(files).some((file) => file.busy || file.blocked);
  const { submit, isPending, error } = useLongTermWrite(
    async (requestId) => {
      const result = await uploadForStudent({
        studentId,
        taskKey: kind === "topik" ? "topik" : "bank-balance",
        requestId,
        files: chosen.map((field) => ({ fileId: files[key(field)]!.fileId!, paperId: field.paperId })),
        issuedOn: dated ? issuedOn : null,
        replaceAttemptId: replaceId.current,
      });
      if (!result.ok && result.error === "STUDENT_SEND_WAITING") {
        replaceId.current = result.waitingAttemptId;
        setNotice("again");
      }
      return result;
    },
    t.upload.toast,
    onClose,
  );

  return (
    <>
      {notice && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && onClose()}
          title={t.upload.waiting.title.replace("{name}", () => studentName)}
          description={t.upload.waiting.body.replace("{name}", () => studentName)}
          confirmLabel={t.upload.waiting.confirm}
          cancelLabel={t.confirm.cancel}
          tone="default"
          onConfirm={() => {
            const again = notice === "again";
            setNotice(null);
            if (again) void submit();
          }}
        />
      )}
      <FormDialog
        title={(kind === "topik" ? t.upload.certificateTitle : t.upload.bankTitle).replace("{name}", () => studentName)}
        saveLabel={t.upload.save}
        isPending={isPending}
        disabled={busy}
        error={error}
        onClose={onClose}
        onSubmit={() => {
          setTouched(true);
          if (chosen.length > 0 && missing.length === 0 && !issue) void submit();
        }}
      >
        {fields.length === 0 && <p className="text-sm text-muted-foreground">{t.upload.nothingLeft}</p>}
        {fields.map((field) => (
          <StaffFileField
            key={key(field)}
            id={`${id}${key(field)}`}
            label={field.label}
            hint={field.required ? undefined : t.upload.optional}
            studentId={studentId}
            stepId={upload.stepId}
            accept={upload.formats.flatMap((format) => formatTypes[format]).join(",")}
            maxBytes={upload.maxFileBytes}
            error={
              touched && field.required && !files[key(field)]?.fileId
                ? t.upload.pick.replace("{paper}", () => field.label)
                : undefined
            }
            onChange={(next) => setFiles((current) => ({ ...current, [key(field)]: next }))}
          />
        ))}
        {dated && (
          <FormField
            id={`${id}issued`}
            label={review.label}
            error={
              touched && issue
                ? review[issue].replace("{min}", reviewDate(window.min)).replace("{max}", reviewDate(window.max))
                : undefined
            }
          >
            <DatePicker
              id={`${id}issued`}
              value={issuedOn}
              onChange={setIssuedOn}
              label={review.label}
              placeholder={review.label}
              clearLabel={review.clear}
              locale="en-GB"
              getMinDate={() => window.min}
              getMaxDate={() => window.max}
              aria-invalid={touched && !!issue}
            />
            <p className="mt-1 text-xs text-muted-foreground">{t.upload.issueHelp}</p>
          </FormField>
        )}
        {touched && fields.length > 0 && chosen.length === 0 && missing.length === 0 && (
          <p role="alert" className="text-sm text-destructive">
            {t.upload.pickOne}
          </p>
        )}
      </FormDialog>
    </>
  );
}
