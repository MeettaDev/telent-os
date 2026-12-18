"use client";
import { useId, useRef, useState } from "react";
import { uploadForStudent } from "@/app/(workspace)/students/long-term-actions";
import { uploadPaperForStudent } from "@/app/(workspace)/students/paper-upload-actions";
import { sendForStudent } from "@/app/(workspace)/students/send-actions";
import { Button } from "@/components/ui/button";
import { FormField } from "@/common/components/FormField";
import { DatePicker } from "@/components/ui/date-picker";
import { StaffFileField } from "@/features/students/components/detail/StaffFileField";
import { type FileFieldValue } from "@/features/students/components/detail/application-form";
import { issueDateIssue } from "@/features/students/components/review/IssueDateDialog";
import { reviewDate } from "@/features/students/components/review/format";
import type { IssueDateWindow } from "@/features/students/types/review";
import { yangonToday } from "@/features/students/lib/student-workflow";
import type { LongTermUpload } from "@/features/students/types/long-term-goals";
import { localized } from "@/features/task-templates/labels";
import type { SendBlock } from "@/lib/server/staff-upload-steps";
import { useLocale } from "@/providers/locale-provider";
import { FileSlots, filesBusy, formatTypes, pickedIds } from "./FileSlots";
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

/** 36.1: the review read's `upload` block (backend contract). */
export type ReviewUpload = {
  stepId: string;
  formats: ("image" | "pdf")[];
  maxBytes: number;
  minFiles: number;
  maxFiles: number;
  papers: { code: string; title: { en: string; mm: string }; required: boolean }[];
  waitingAttemptId: string | null;
  canUpload: boolean;
  refusal: "HOSPITAL_REQUIRED" | null;
};

type AttemptProps = {
  studentId: number;
  studentName: string;
  kind: "attempt";
  /** The review page's document id ("passport", "item-<stepKey>" ...): sent as is. */
  documentId: string;
  documentName: string;
  /** The review read at click; the dialog keeps it, so a refetch while open changes nothing it sends. */
  upload: ReviewUpload;
  onClose: () => void;
};

/** 36.2: staff send on a complete-on-send row (tuition receipt, hand-in, ticket, dorm contract, ARC). */
type SendProps = {
  studentId: number;
  studentName: string;
  kind: "send";
  stepKey: "tuition-receipt" | "embassy-submit" | "book-flight" | "school-check-in" | "alien-registration";
  /** The dictionary key of the document's name (`sendForStudent.documents`). */
  document: "tuitionReceipt" | "embassyReceipt" | "ticket" | "dorm" | "arc";
  /** The row's send block at click; the dialog keeps it, so a refetch while open changes nothing it sends. */
  send: SendBlock;
  onClose: () => void;
};

/** 36.3: a paper's `upload` block on the Legalized / Visa review read (backend contract); null: no upload. */
export type PaperUpload = {
  stepId: string;
  paperId: string;
  /** [] or the copied slot ids, one file each. */
  slots: string[];
  minFiles: number;
  maxFiles: number;
  formats: ("image" | "pdf")[];
  maxFileBytes: number;
  /** Visa bank only. */
  issueDate: IssueDateWindow | null;
};

type PaperProps = {
  studentId: number;
  studentName: string;
  kind: "paper";
  documentId: "legalized-papers" | "visa-papers";
  /** The review read's `step.key`. */
  stepKey: string;
  paperName: string;
  /** L3: staff-given side names, parallel to `upload.slots` (null = unnamed: Front / Back / Side N). */
  sideNames?: (string | null)[];
  /** The paper's block at click; the dialog keeps it, so a refetch while open changes nothing it sends. */
  upload: PaperUpload;
  onClose: () => void;
};

const certificateCode = "bank-certificate";

/** The server's window (not after today, at most a year back, Asia/Yangon); the server re-checks. */
function issueWindow() {
  const max = yangonToday();
  const min = `${Number(max.slice(0, 4)) - 1}${max.slice(4)}`;
  return { min, max, anchor: null };
}

/** 28.3: staff upload of the TOPIK certificate or the bank papers not yet approved. Mount per open. */
export function UploadDialog(props: Props | AttemptProps | SendProps | PaperProps) {
  if (props.kind === "paper") return <PaperUploadDialog {...props} />;
  if (props.kind === "attempt") return <AttemptUploadDialog {...props} />;
  if (props.kind === "send") return <SendUploadDialog {...props} />;
  return <LongTermUploadDialog {...props} />;
}

/** 36.2: staff send of the student's own step (rules and effects as a student send); no review. Mount per open. */
function SendUploadDialog({ studentId, studentName, stepKey, document, send: live, onClose }: SendProps) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.sendForStudent;
  const r = dictionary.reviewUpload;
  const id = useId();
  // Frozen at open: the step, its rules and its guidance never change under the dialog.
  const [send] = useState(live);
  const [files, setFiles] = useState<Record<number, FileFieldValue>>({});
  const [touched, setTouched] = useState(false);
  const ids = pickedIds(files);
  const short = ids.length < Math.max(1, send.minFiles);
  const { submit, isPending, error } = useLongTermWrite(
    (requestId) => sendForStudent({ studentId, stepKey, expectedStepId: send.stepId, files: ids, requestId }),
    t.toast,
    onClose,
  );
  return (
    <FormDialog
      title={t.title.replace("{document}", () => t.documents[document]).replace("{name}", () => studentName)}
      saveLabel={t.save}
      isPending={isPending}
      disabled={filesBusy(files)}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        setTouched(true);
        if (!short) void submit();
      }}
    >
      {send.guidance.length > 0 && (
        <div>
          <p className="text-sm font-medium">{t.guidance}</p>
          <ul className="mt-1 list-disc ps-5 text-sm text-muted-foreground">
            {send.guidance.map((line, index) => (
              <li key={index}>{localized(line, locale)}</li>
            ))}
          </ul>
        </div>
      )}
      <FileSlots
        idBase={id}
        studentId={studentId}
        rules={send}
        firstSlots={send.minFiles}
        files={files}
        setFiles={setFiles}
        error={touched && ids.length === 0 ? (send.minFiles > 1 ? r.needMore.replace("{min}", String(send.minFiles)) : dictionary.longTermPage.upload.pickOne) : undefined}
      />
      {touched && short && send.minFiles > 1 && ids.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          {r.needMore.replace("{min}", String(send.minFiles))}
        </p>
      )}
      {stepKey === "alien-registration" && <p className="text-sm">{t.arcMoves}</p>}
      <p className="text-xs text-muted-foreground">{t.sendHint}</p>
    </FormDialog>
  );
}

function LongTermUploadDialog({ studentId, studentName, kind, upload: live, onClose }: Props) {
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

  const waiting = (text: string) => text.replace("{name}", () => studentName);
  return (
    <>
      {/* One dialog: the waiting warning is a step in it (a second modal would block its own button). */}
      <FormDialog
        title={
          notice
            ? waiting(t.upload.waiting.title)
            : (kind === "topik" ? t.upload.certificateTitle : t.upload.bankTitle).replace("{name}", () => studentName)
        }
        saveLabel={notice ? t.upload.waiting.confirm : t.upload.save}
        focusSave={!!notice}
        isPending={isPending}
        disabled={!notice && busy}
        error={error}
        onClose={onClose}
        onSubmit={() => {
          if (notice) {
            const again = notice === "again";
            setNotice(null);
            if (again) void submit();
            return;
          }
          setTouched(true);
          if (chosen.length > 0 && missing.length === 0 && !issue) void submit();
        }}
      >
        {notice && <p className="text-sm">{waiting(t.upload.waiting.body)}</p>}
        <div hidden={!!notice} className="space-y-4">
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
        </div>
      </FormDialog>
    </>
  );
}

/** 36.1: staff upload on a review page (Passport ... staff-added upload steps): one file set per send, approved at once. Mount per open. */
function AttemptUploadDialog({ studentId, studentName, documentId, documentName, upload: live, onClose }: AttemptProps) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.longTermPage;
  const r = dictionary.reviewUpload;
  const id = useId();
  // Frozen at open: the step, its rules and the waiting send never change under the dialog.
  const [upload] = useState(live);
  const [slots, setSlots] = useState(() => Math.min(upload.maxFiles, Math.max(1, upload.minFiles)));
  const [files, setFiles] = useState<Record<number, FileFieldValue>>({});
  const [touched, setTouched] = useState(false);
  const replaceId = useRef(upload.waitingAttemptId);
  const [notice, setNotice] = useState<"first" | "again" | null>(upload.waitingAttemptId ? "first" : null);
  const refused = upload.refusal === "HOSPITAL_REQUIRED";
  const chosen = Object.entries(files).flatMap(([slot, file]) => (file.fileId ? [{ slot: Number(slot), fileId: file.fileId }] : []));
  const busy = Object.values(files).some((file) => file.busy || file.blocked);
  const short = chosen.length < Math.max(1, upload.minFiles);
  const { submit, isPending, error } = useLongTermWrite(
    async (requestId) => {
      const result = await uploadForStudent({
        studentId,
        documentId,
        expectedStepId: upload.stepId,
        requestId,
        files: chosen.map((file) => ({ fileId: file.fileId, paperId: null })),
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
  const waiting = (text: string) => text.replace("{name}", () => studentName);
  const accept = upload.formats.flatMap((format) => formatTypes[format]).join(",");
  const lastFilled = !!files[slots - 1]?.fileId;
  return (
    <FormDialog
      title={
        notice
          ? waiting(t.upload.waiting.title)
          : r.title.replace("{document}", () => documentName).replace("{name}", () => studentName)
      }
      saveLabel={notice ? t.upload.waiting.confirm : t.upload.save}
      focusSave={!!notice}
      isPending={isPending}
      disabled={refused || (!notice && busy)}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        if (refused) return;
        if (notice) {
          const again = notice === "again";
          setNotice(null);
          if (again) void submit();
          return;
        }
        setTouched(true);
        if (!short) void submit();
      }}
    >
      {notice && <p className="text-sm">{waiting(t.upload.waiting.body)}</p>}
      <div hidden={!!notice} className="space-y-4">
        {refused ? (
          <p role="alert" className="text-sm text-destructive">
            {r.hospitalFirst}
          </p>
        ) : (
          <>
            {upload.papers.length > 0 && (
              <div>
                <p className="text-sm font-medium">{r.papers}</p>
                <ul className="mt-1 list-disc ps-5 text-sm text-muted-foreground">
                  {upload.papers.map((paper) => (
                    <li key={paper.code}>
                      {localized(paper.title, locale)}
                      {!paper.required && <span className="ms-1.5 text-xs">{r.optional}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {Array.from({ length: slots }, (_, slot) => (
              <StaffFileField
                key={slot}
                id={`${id}f${slot}`}
                label={slots > 1 ? `${r.files} ${slot + 1}` : r.files}
                hint={slot === 0 ? r.filesHint.replace("{max}", String(upload.maxFiles)) : undefined}
                studentId={studentId}
                stepId={upload.stepId}
                accept={accept}
                maxBytes={upload.maxBytes}
                error={touched && slot === 0 && chosen.length === 0 ? (upload.minFiles > 1 ? r.needMore.replace("{min}", String(upload.minFiles)) : t.upload.pickOne) : undefined}
                onChange={(next) => setFiles((current) => ({ ...current, [slot]: next }))}
              />
            ))}
            {slots < upload.maxFiles && (
              <Button type="button" variant="outline" size="sm" disabled={!lastFilled} onClick={() => setSlots(slots + 1)}>
                {r.addAnother}
              </Button>
            )}
            {touched && short && upload.minFiles > 1 && chosen.length > 0 && (
              <p role="alert" className="text-sm text-destructive">
                {r.needMore.replace("{min}", String(upload.minFiles))}
              </p>
            )}
          </>
        )}
      </div>
    </FormDialog>
  );
}

/** 36.3: staff upload of one Legalized or Visa paper, approved at once. One modal; the block, ids and requestId are fixed at open. Mount per open. */
function PaperUploadDialog({ studentId, studentName, documentId, stepKey, paperName, sideNames, upload: live, onClose }: PaperProps) {
  const { dictionary } = useLocale();
  const t = dictionary.paperUpload;
  const review = dictionary.studentWorkspace.review.issueDate;
  const id = useId();
  const [upload] = useState(live);
  const slotted = upload.slots.length > 0;
  const sideLabel = (slot: string, index: number) =>
    sideNames?.[index] ??
    (slot === "front" ? t.front : slot === "back" ? t.back : dictionary.studentWorkspace.review.legalized.slotN.replace("{n}", String(index + 1)));
  const window = upload.issueDate;
  const [pair, setPair] = useState<Map<string, FileFieldValue>>(() => new Map());
  const [files, setFiles] = useState<Record<number, FileFieldValue>>({});
  const [issuedOn, setIssuedOn] = useState("");
  const [touched, setTouched] = useState(false);
  const ids = slotted
    ? upload.slots.flatMap((slot) => {
        const fileId = pair.get(slot)?.fileId;
        return fileId ? [{ id: fileId, side: slot }] : [];
      })
    : pickedIds(files).map((fileId) => ({ id: fileId, side: null }));
  const short = ids.length < (slotted ? upload.slots.length : Math.max(1, upload.minFiles));
  const busy = slotted ? upload.slots.some((slot) => pair.get(slot)?.busy || pair.get(slot)?.blocked) : filesBusy(files);
  const issue = window ? issueDateIssue(issuedOn, window) : null;
  const range = (text: string) => (window ? text.replace("{min}", reviewDate(window.min)).replace("{max}", reviewDate(window.max)) : text);
  const { submit, isPending, error } = useLongTermWrite(
    (requestId) =>
      uploadPaperForStudent({
        studentId,
        documentId,
        stepKey,
        paperId: upload.paperId,
        expectedStepId: upload.stepId,
        files: ids,
        ...(window ? { issuedOn } : {}),
        requestId,
      }),
    dictionary.longTermPage.upload.toast,
    onClose,
    { ISSUE_DATE_REQUIRED: t.errors.required, ISSUE_DATE_INVALID: t.errors.invalid, EVIDENCE_TOO_OLD: t.errors.tooOld },
  );
  const accept = upload.formats.flatMap((format) => formatTypes[format]).join(",");
  const side = (key: string, index: number) => (
    <StaffFileField
      key={key}
      id={`${id}${key}`}
      label={sideLabel(key, index)}
      studentId={studentId}
      stepId={upload.stepId}
      accept={accept}
      maxBytes={upload.maxFileBytes}
      error={touched && !pair.get(key)?.fileId ? t.pickSide.replace("{side}", () => sideLabel(key, index).toLowerCase()).replace("{paper}", () => paperName) : undefined}
      onChange={(next) =>
        setPair((current) => {
          const copy = new Map(current);
          if (next) copy.set(key, next);
          else copy.delete(key);
          return copy;
        })
      }
    />
  );
  return (
    <FormDialog
      title={t.title.replace("{paper}", () => paperName).replace("{name}", () => studentName)}
      saveLabel={dictionary.longTermPage.upload.save}
      isPending={isPending}
      disabled={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        setTouched(true);
        if (!short && !issue) void submit();
      }}
    >
      {slotted ? (
        <>{upload.slots.map(side)}</>
      ) : (
        <FileSlots
          idBase={id}
          studentId={studentId}
          rules={{ stepId: upload.stepId, formats: upload.formats, maxBytes: upload.maxFileBytes, minFiles: 1, maxFiles: upload.maxFiles }}
          firstSlots={1}
          files={files}
          setFiles={setFiles}
          error={touched && ids.length === 0 ? dictionary.longTermPage.upload.pickOne : undefined}
        />
      )}
      {window && (
        <FormField id={`${id}issued`} label={review.label} error={touched && issue ? range(review[issue]) : undefined}>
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
          <p className="mt-1 text-xs text-muted-foreground">
            {range(t.issueHint)}
            {window.anchor &&
              " " +
                (window.anchor.kind === "embassy" ? t.anchorEmbassy : t.anchorRequest).replace(
                  "{date}",
                  () => reviewDate(window.anchor!.date),
                )}
          </p>
        </FormField>
      )}
    </FormDialog>
  );
}
