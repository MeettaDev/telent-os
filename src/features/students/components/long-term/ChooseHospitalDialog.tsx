"use client";
import { useState } from "react";
import { chooseHospitalForStudent } from "@/app/(workspace)/students/confirm-actions";
import { useLocale } from "@/providers/locale-provider";
import { useConfirmForStudentWrite } from "./useConfirmForStudentWrite";
import { FormDialog } from "./StepFormDialogs";

/** What the dialog needs, frozen at the click that opened it. */
export type HospitalTarget = {
  stepId: string;
  /** The step's accepted hospital ids. */
  accepted: string[];
  /** The hospital already chosen; null when none. */
  current: string | null;
  /** The latest tb_hospital record the page showed; null when none. */
  expectedLatestId: string | null;
};

/** 36.4: pick the student's TB hospital from the step's accepted list. Mount per open. */
export function ChooseHospitalDialog({
  studentId,
  studentName,
  target,
  onClose,
}: {
  studentId: number;
  studentName: string;
  target: HospitalTarget;
  onClose: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.confirmForStudent;
  const names: Record<string, string> = dictionary.studentWorkspace.review.hospitals;
  const [{ stepId, accepted, current, expectedLatestId }] = useState(target);
  // The current choice is preselected only while it is still on the list.
  const [chosen, setChosen] = useState(current && accepted.includes(current) ? current : "");
  const { submit, isPending, error } = useConfirmForStudentWrite(
    (requestId) => chooseHospitalForStudent({ studentId, stepId, hospitalId: chosen, requestId, expectedLatestId }),
    t.toasts.hospital,
    onClose,
    true,
  );
  return (
    <FormDialog
      title={t.title.replace("{action}", () => t.actions.chooseHospital).replace("{name}", () => studentName)}
      saveLabel={t.choose}
      isPending={isPending}
      disabled={chosen === ""}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        if (chosen === "") return;
        // The same hospital again writes nothing.
        if (chosen === current) onClose();
        else void submit();
      }}
    >
      <p className="text-sm text-muted-foreground">{`${t.body.chooseHospital} ${t.notice}`}</p>
      {accepted.length === 0 ? (
        <p className="text-sm">{t.noHospitals}</p>
      ) : (
        <div role="radiogroup" aria-label={t.hospitalsLabel} className="space-y-2">
          {accepted.map((id) => (
            <label
              key={id}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border bg-card px-3 py-2 text-sm hover:bg-muted/50 has-checked:border-primary has-checked:bg-primary-tint has-checked:font-semibold has-focus-visible:ring-2 has-focus-visible:ring-primary/40 has-disabled:cursor-not-allowed has-disabled:opacity-60"
            >
              <input
                type="radio"
                name="hospital"
                value={id}
                checked={chosen === id}
                className="size-4 shrink-0 accent-primary"
                onChange={() => setChosen(id)}
              />
              <span className="min-w-0 wrap-anywhere">{names[id] ?? id}</span>
            </label>
          ))}
        </div>
      )}
    </FormDialog>
  );
}
