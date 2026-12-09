"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { changeOwner } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import {
  fieldLabel,
  OwnerField,
  useOwnerField,
} from "@/features/students/components/NextActionFields";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { clearPlanDrafts } from "@/features/students/lib/plan-form";
import { studentKeys } from "@/features/students/queries";
import type {
  ChangeOwnerResult,
  StudentJourney,
} from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";

/** Change (or remove) the owner of a student's active journey. Mounts its form only while `open`, so each opening starts from the journey as it is then. */
export function ChangeOwnerDialog({
  studentId,
  studentName,
  journey,
  open,
  onOpenChange,
}: {
  studentId: number;
  studentName: string;
  journey: StudentJourney;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!open) return null;
  return (
    <ChangeOwnerForm
      studentId={studentId}
      studentName={studentName}
      journey={journey}
      onClose={() => onOpenChange(false)}
    />
  );
}

function ChangeOwnerForm({
  studentId,
  studentName,
  journey,
  onClose,
}: {
  studentId: number;
  studentName: string;
  journey: StudentJourney;
  onClose: () => void;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.students;
  const o = s.owner;
  const queryClient = useQueryClient();
  const prefix = useId();
  // The revision and owner the dialog opened with: a background refetch must not let a second Save win.
  const [opened] = useState({
    revision: journey.revision,
    owner: journey.owner,
  });
  const [opener] = useState(() => document.activeElement);
  const ownerField = useOwnerField(prefix + "owner", opened.owner);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // `name` is the picked owner's name (null = Unassign), for the toast and the field error.
  const save = useMutation({
    mutationFn: async ({
      ownerId,
    }: {
      ownerId: number | null;
      name: string | null;
    }): Promise<ChangeOwnerResult | { ok: false; code: "NETWORK" }> => {
      try {
        return await changeOwner({
          studentId,
          journeyId: journey.id,
          expectedRevision: opened.revision,
          ownerId,
        });
      } catch {
        return { ok: false, code: "NETWORK" };
      }
    },
    onSuccess(result, { name }) {
      if (!result.ok && result.code === "FORBIDDEN") {
        // The session ended or lost access: leave, as the plan dialogs do.
        queryClient.clear();
        clearPlanDrafts();
        window.location.replace(
          `/login?next=${encodeURIComponent(window.location.pathname)}`,
        );
        return;
      }
      // Every answer from the server means the cached views may be old; a lost connection tells us nothing.
      if (!result.ok && result.code === "NETWORK") {
        setError(s.detailDialogNetwork);
        return;
      }
      void queryClient.invalidateQueries({
        queryKey: studentKeys.all,
        refetchType: "all",
      });
      setConfirming(false);
      if (result.ok) {
        toast.success(
          name === null
            ? o.toastRemoved
            : o.toastChanged.replace("{name}", () => name),
        );
        onClose();
        return;
      }
      if (result.code === "OWNER_UNAVAILABLE") {
        ownerField.setError(
          s.ownerUnavailable.replace("{name}", () => name ?? ""),
        );
        document.getElementById(ownerField.id)?.focus();
        return;
      }
      // The student changed, is gone or closed their account (16.1): show the latest, read-only.
      const gone = result.code === "NOT_FOUND";
      const closed = result.code === "STUDENT_DEACTIVATED";
      setDone(gone || closed || result.code === "STALE");
      setError(
        result.code === "STALE"
          ? s.detailDialogStale
          : gone
            ? s.detailDialogGone
            : closed
              ? dictionary.errors.studentDeactivated
              : s.addErrors.failed,
      );
    },
  });

  const busy = save.isPending;
  const canSave =
    !busy &&
    !done &&
    ownerField.owner !== null &&
    ownerField.owner.id !== (opened.owner?.id ?? null);

  function submit(ownerId: number | null, name: string | null) {
    if (busy || done) return;
    setError(null);
    save.mutate({ ownerId, name });
  }

  const formId = prefix + "form";
  return (
    <StudentDialogFrame
      title={o.title}
      description={o.description.replace("{name}", () => studentName)}
      busy={busy}
      onClose={onClose}
      returnFocus={() => opener instanceof HTMLElement && opener.focus()}
      footer={
        <>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            <Button
              type="submit"
              form={formId}
              className="h-11 px-5 sm:px-10"
              disabled={!canSave}
            >
              {busy && !confirming ? o.saving : o.save}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={busy}
              onClick={onClose}
            >
              {dictionary.studentWorkspace.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="min-h-80 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ownerField.check(s.addOwnerPick)) return;
          if (ownerField.owner && canSave)
            submit(ownerField.owner.id, ownerField.owner.name);
        }}
      >
        <fieldset
          disabled={busy || done}
          aria-busy={busy}
          className="min-w-0 space-y-4"
        >
          <OwnerField field={ownerField} label={o.label} menu />
          {opened.owner && !confirming && (
            <Button
              type="button"
              variant="app-text"
              className="h-11 px-3 text-destructive hover:text-destructive"
              onClick={() => setConfirming(true)}
            >
              {o.unassign}
            </Button>
          )}
          {opened.owner && confirming && (
            <div
              role="group"
              aria-labelledby={prefix + "confirm"}
              className="space-y-3 rounded-xl border border-destructive/40 p-4"
            >
              <p id={prefix + "confirm"} className={fieldLabel}>
                {o.unassignConfirm.replace(
                  "{name}",
                  () => opened.owner?.name ?? "",
                )}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 border-destructive px-5 text-destructive hover:bg-destructive-tint hover:text-destructive"
                  onClick={() => submit(null, null)}
                >
                  {busy ? o.saving : o.unassignYes}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 px-5"
                  onClick={() => setConfirming(false)}
                >
                  {dictionary.studentWorkspace.cancel}
                </Button>
              </div>
            </div>
          )}
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
