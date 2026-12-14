"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { updateIntake } from "@/app/(workspace)/students/actions";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fieldLabel } from "@/features/students/components/NextActionFields";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { studentKeys } from "@/features/students/queries";
import {
  cameInByChannels,
  heardFromOptions,
  type UpdateIntakeResult,
} from "@/features/students/types/create";
import type { StudentJourney } from "@/features/students/types/detail";
import {
  contactChannels,
  contactPeople,
} from "@/features/students/types/student";
import { useLocale } from "@/providers/locale-provider";

type Fields = {
  phone: string;
  contactChannel: string;
  contactPerson: string;
  cameInBy: string;
  heardFrom: string;
};

/** The option the select value names, or null for "Not set". */
const pick = <T extends string>(
  options: readonly T[],
  value: string,
): T | null => options.find((option) => option === value) ?? null;

/**
 * Edit phone, contact channel, contact person, came in by and heard from on the active journey.
 * `journey` is read once on open (its revision guards the save); a refetch never changes it.
 */
export function EditIntakeDialog({
  studentId,
  journey,
  onEditIdentity,
  onClose,
  returnFocus,
}: {
  studentId: number;
  journey: StudentJourney;
  /** Unclaimed students only: switch to the name and Gmail dialog. */
  onEditIdentity?: () => void;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.editIntake;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [start] = useState(journey);
  const [values, setValues] = useState<Fields>({
    phone: start.phone ?? "",
    contactChannel: start.contactChannel ?? "",
    contactPerson: start.contactPerson ?? "",
    cameInBy: start.cameInBy ?? "",
    heardFrom: start.heardFrom ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const set = (key: keyof Fields) => (value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  const save = useMutation({
    mutationFn: async (): Promise<UpdateIntakeResult> => {
      try {
        return await updateIntake({
          studentId,
          journeyId: start.id,
          expectedRevision: start.revision,
          phone: values.phone.trim() || null,
          contactChannel: pick(contactChannels, values.contactChannel),
          contactPerson: pick(contactPeople, values.contactPerson),
          cameInBy: pick(cameInByChannels, values.cameInBy),
          heardFrom: pick(heardFromOptions, values.heardFrom),
        });
      } catch {
        return { ok: false, code: "INVALID" };
      }
    },
    onSuccess(result) {
      if (result.ok) {
        toast.success(s.success);
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        onClose();
        return;
      }
      if (
        result.code === "STALE" ||
        result.code === "NOT_FOUND" ||
        result.code === "STUDENT_DEACTIVATED"
      ) {
        // Show what the other person saved, and make this form read-only.
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        setDone(true);
      }
      setError(
        result.code === "STALE"
          ? s.errors.stale
          : result.code === "NOT_FOUND"
            ? s.errors.notFound
            : result.code === "STUDENT_DEACTIVATED"
              ? dictionary.errors.studentDeactivated
              : result.code === "FORBIDDEN"
                ? s.errors.forbidden
                : s.errors.failed,
      );
    },
  });

  const formId = prefix + "form";
  const people: Record<string, string> =
    dictionary.contactHistory.options.people;
  const channels: Record<string, string> =
    dictionary.contactHistory.options.channels;
  // "Other" is offered only to a journey that already holds it (older rows).
  const channelOptions =
    start.contactChannel === "other"
      ? contactChannels
      : contactChannels.filter((c) => c !== "other");
  const came: Record<string, string> =
    dictionary.contactHistory.options.channels;
  const heard: Record<string, string> =
    dictionary.contactHistory.options.heardFrom;

  function select(
    key: Exclude<keyof Fields, "phone">,
    label: string,
    options: readonly string[],
    names: Record<string, string>,
  ) {
    return (
      <div className="min-w-0 space-y-1.5">
        <label htmlFor={prefix + key} className={fieldLabel}>
          {label}
        </label>
        <SelectDropdown
          id={prefix + key}
          value={values[key]}
          onValueChange={set(key)}
          emptyLabel={s.none}
          options={options.map((option) => ({
            value: option,
            label: names[option] ?? option,
          }))}
        />
      </div>
    );
  }

  return (
    <StudentDialogFrame
      title={s.title}
      description={s.intro}
      busy={save.isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            {!done && (
              <Button
                type="submit"
                form={formId}
                className="h-11 px-5 sm:px-10"
                disabled={save.isPending}
              >
                {save.isPending ? s.saving : s.save}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={save.isPending}
              onClick={onClose}
            >
              {done
                ? dictionary.studentWorkspace.close
                : dictionary.studentWorkspace.cancel}
            </Button>
            {onEditIdentity && !done && (
              <Button
                type="button"
                variant="ghost"
                className="h-11 px-3 text-primary-hover"
                disabled={save.isPending}
                onClick={onEditIdentity}
              >
                {s.editIdentity}
              </Button>
            )}
          </div>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          setError(null);
          save.mutate();
        }}
      >
        <fieldset
          disabled={save.isPending || done}
          aria-busy={save.isPending}
          className="min-w-0 space-y-4"
        >
          <div className="min-w-0 space-y-1.5">
            <label htmlFor={prefix + "phone"} className={fieldLabel}>
              {s.phone}
            </label>
            <Input
              id={prefix + "phone"}
              type="tel"
              className="h-11 px-3"
              maxLength={40}
              autoComplete="off"
              value={values.phone}
              onChange={(event) => set("phone")(event.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-6">
            {select(
              "contactChannel",
              s.contactChannel,
              channelOptions,
              channels,
            )}
            {select("contactPerson", s.contactPerson, contactPeople, people)}
            {select("cameInBy", s.cameInBy, cameInByChannels, came)}
            {select("heardFrom", s.heardFrom, heardFromOptions, heard)}
          </div>
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
