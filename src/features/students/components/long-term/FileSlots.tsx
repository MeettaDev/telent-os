"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { StaffFileField } from "@/features/students/components/detail/StaffFileField";
import { type FileFieldValue } from "@/features/students/components/detail/application-form";
import { useLocale } from "@/providers/locale-provider";

/** The step's formats as the browser's accept list (same lists as the app's step rules). */
export const formatTypes = {
  image: ["image/jpeg", "image/png", "image/heic", "image/webp"],
  pdf: ["application/pdf"],
};
export type FileSlotRules = { stepId: string; formats: ("image" | "pdf")[]; maxBytes: number; minFiles: number; maxFiles: number };

/** The ids of the files picked so far, in slot order. */
export const pickedIds = (files: Record<number, FileFieldValue>) =>
  Object.entries(files)
    .sort(([a], [b]) => Number(a) - Number(b))
    .flatMap(([, file]) => (file.fileId ? [file.fileId] : []));
export const filesBusy = (files: Record<number, FileFieldValue>) =>
  Object.values(files).some((file) => file.busy || file.blocked);

/** One staff file field per slot, up to the step's maximum; the parent holds `files`. */
export function FileSlots({
  idBase,
  studentId,
  rules,
  firstSlots,
  label,
  hint,
  files,
  setFiles,
  error,
}: {
  idBase: string;
  studentId: number;
  rules: FileSlotRules;
  firstSlots: number;
  /** Replaces the default "Files" label. */
  label?: string;
  hint?: string;
  files: Record<number, FileFieldValue>;
  setFiles: (update: (current: Record<number, FileFieldValue>) => Record<number, FileFieldValue>) => void;
  /** Shown on the first field. */
  error?: string;
}) {
  const r = useLocale().dictionary.reviewUpload;
  const [slots, setSlots] = useState(Math.min(rules.maxFiles, Math.max(1, firstSlots)));
  const base = label ?? r.files;
  const accept = rules.formats.flatMap((format) => formatTypes[format]).join(",");
  return (
    <>
      {Array.from({ length: slots }, (_, slot) => (
        <StaffFileField
          key={slot}
          id={`${idBase}f${slot}`}
          label={slots > 1 ? `${base} ${slot + 1}` : base}
          hint={slot === 0 ? (hint ?? r.filesHint.replace("{max}", String(rules.maxFiles))) : undefined}
          studentId={studentId}
          stepId={rules.stepId}
          accept={accept}
          maxBytes={rules.maxBytes}
          error={slot === 0 ? error : undefined}
          onChange={(next) => setFiles((current) => ({ ...current, [slot]: next }))}
        />
      ))}
      {slots < rules.maxFiles && (
        <Button type="button" variant="outline" size="sm" disabled={!files[slots - 1]?.fileId} onClick={() => setSlots(slots + 1)}>
          {r.addAnother}
        </Button>
      )}
    </>
  );
}
