"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, LoaderCircle } from "lucide-react";
import {
  completeStaffUpload,
  createStaffUpload,
} from "@/app/(workspace)/students/staff-upload-actions";
import { Button } from "@/components/ui/button";
import { fieldLabel } from "@/features/students/components/NextActionFields";
import type { FileFieldValue } from "./application-form";
import { staffUploadFailure } from "@/features/students/lib/staff-upload-failure";
import { useLocale } from "@/providers/locale-provider";

/** Matches the server list (`staff-uploads.ts`); the server re-checks type and size. */
const ACCEPT = "image/jpeg,image/png,image/heic,image/webp,application/pdf";
const MAX_BYTES = 25 * 1024 * 1024;

type Upload = { url: string; headers: { "content-type": string } };
type State =
  | { phase: "idle" }
  | { phase: "working"; name: string; percent: number }
  | { phase: "done"; name: string; fileId: string }
  | {
      phase: "failed";
      name: string;
      message: string;
      /** Set when Retry can resume (the file service was busy); else the file is picked again. */
      resume: { file: File; fileId: string | null; upload: Upload | null } | null;
    };

/** PUT with progress (fetch has no upload progress). Resolves true on a 2xx. */
function put(
  upload: Upload,
  file: File,
  onPercent: (percent: number) => void,
  xhrRef: { current: XMLHttpRequest | null },
) {
  return new Promise<boolean>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open("PUT", upload.url);
    for (const [name, value] of Object.entries(upload.headers))
      xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable)
        onPercent(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.onabort = () => resolve(false);
    xhr.send(file);
  });
}

/**
 * One staff file for a record sheet (feature doc 10.2): pick, upload (presign, PUT, complete) with
 * progress, Retry, Remove. `onChange` reports the file id to save (null: none) and `busy` while an
 * upload runs, so the sheet disables Save. With `existing` (Change invoice) the current file is kept
 * until replaced or removed; kept reports its id.
 */
export function StaffFileField({
  id,
  label,
  hint,
  studentId,
  stepId,
  existing,
  error,
  accept = ACCEPT,
  maxBytes = MAX_BYTES,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  studentId: number;
  stepId: string;
  existing?: { id: string; name: string } | null;
  error?: string;
  /** The step's file rules when they differ from the default (28.3 long-term uploads). */
  accept?: string;
  maxBytes?: number;
  onChange: (value: FileFieldValue) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.application.upload;
  const failures: Record<string, string> = dictionary.studentWorkspace.staffUpload;
  const input = useRef<HTMLInputElement>(null);
  const xhr = useRef<XMLHttpRequest | null>(null);
  const run = useRef(0);
  // The file to save while a replacement fails or is pending: the kept one, then the last good upload.
  const good = useRef(existing?.id ?? null);
  const [kept, setKept] = useState(!!existing);
  const [state, setState] = useState<State>({ phase: "idle" });

  // The limit is the step's: the text names it in MB.
  const sized = (text: string) => text.replace("{size}", String(Math.round(maxBytes / (1024 * 1024))));

  useEffect(() => () => xhr.current?.abort(), []);

  const report = (fileId: string | null, busy: boolean, blocked = false) =>
    onChange({ fileId, busy, blocked });

  async function start(
    file: File,
    from: { fileId: string | null; upload: Upload | null } = {
      fileId: null,
      upload: null,
    },
  ) {
    const mine = ++run.current;
    const alive = () => run.current === mine;
    const set = (next: State) => alive() && setState(next);
    let { fileId, upload } = from;
    let completing = false;
    const fail = (code: Parameters<typeof staffUploadFailure>[0]) => {
      const failure = staffUploadFailure(code, completing);
      set({
        phase: "failed",
        name: file.name,
        message:
          failure.message === "studentDeactivated"
            ? dictionary.errors.studentDeactivated
            : sized(failures[failure.message] ?? failures.failed),
        resume:
          failure.action === "retry" ? { file, fileId, upload } : null,
      });
      if (alive()) report(good.current, false, true);
    };
    set({ phase: "working", name: file.name, percent: 0 });
    report(good.current, true);
    try {
      if (!fileId || !upload) {
        const created = await createStaffUpload({
          studentId,
          stepId,
          name: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
        });
        if (!alive()) return;
        if (!created.ok) return fail(created.code);
        fileId = created.fileId;
        upload = created.upload;
      }
      const ok = await put(
        upload,
        file,
        (percent) => set({ phase: "working", name: file.name, percent }),
        xhr,
      );
      if (!alive()) return;
      if (!ok) {
        // The PUT failed: the same presigned URL may work again, so Retry resumes here.
        set({
          phase: "failed",
          name: file.name,
          message: failures.failed,
          resume: { file, fileId, upload },
        });
        report(good.current, false, true);
        return;
      }
      completing = true;
      const done = await completeStaffUpload({ studentId, fileId });
      if (!alive()) return;
      if (!done.ok) {
        return fail(done.code);
      }
      good.current = fileId;
      set({ phase: "done", name: file.name, fileId });
      report(fileId, false);
    } catch {
      if (!alive()) return;
      set({
        phase: "failed",
        name: file.name,
        message: failures.failed,
        resume: { file, fileId, upload },
      });
      report(good.current, false, true);
    }
  }

  function pick(file: File | undefined) {
    if (!file) return;
    if (file.size > maxBytes) {
      setState({
        phase: "failed",
        name: file.name,
        message: sized(failures.tooLarge),
        resume: null,
      });
      report(good.current, false, true);
      return;
    }
    void start(file);
  }

  function remove() {
    run.current++;
    xhr.current?.abort();
    if (input.current) input.current.value = "";
    setState({ phase: "idle" });
    setKept(false);
    good.current = null;
    report(null, false);
  }

  const working = state.phase === "working";
  const shown =
    state.phase !== "idle"
      ? state.name
      : kept && existing
        ? existing.name
        : null;
  const describedBy = error ? id + "-error" : undefined;

  return (
    <div className="min-w-0 space-y-1.5">
      <p id={id + "-label"} className={fieldLabel}>
        {label}
        {hint && <span className="ms-1.5 text-xs font-normal">{hint}</span>}
      </p>
      <input
        ref={input}
        id={id}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-labelledby={id + "-label"}
        onChange={(event) => pick(event.target.files?.[0])}
      />
      {shown ? (
        <div
          className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5"
          aria-describedby={describedBy}
        >
          {working ? (
            <LoaderCircle
              aria-hidden
              className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
            />
          ) : (
            <FileText
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground"
            />
          )}
          <span className="min-w-0 flex-1 text-sm wrap-anywhere">{shown}</span>
          {working && (
            <span
              role="status"
              className="text-sm text-muted-foreground tabular-nums"
            >
              {t.progress.replace("{percent}", String(state.percent))}
            </span>
          )}
          <div className="flex gap-2">
            {state.phase === "failed" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  state.resume
                    ? void start(state.resume.file, state.resume)
                    : input.current?.click()
                }
              >
                {t.retry}
              </Button>
            )}
            {state.phase === "idle" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => input.current?.click()}
              >
                {t.replace}
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={remove}>
              {t.remove}
            </Button>
          </div>
          {state.phase === "failed" && (
            <p role="alert" className="basis-full text-sm text-destructive">
              {state.message}
            </p>
          )}
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full justify-start rounded-xl px-3 font-normal"
          aria-describedby={describedBy}
          onClick={() => input.current?.click()}
        >
          {t.choose}
        </Button>
      )}
      {error && (
        <p id={id + "-error"} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
