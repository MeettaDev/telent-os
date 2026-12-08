"use client";

import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { updateUnclaimedStudent } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { StudentIdentityFields } from "@/features/students/components/StudentIdentityFields";
import { studentKeys } from "@/features/students/queries";
import {
  updateUnclaimedStudentInputSchema,
  type UpdateUnclaimedStudentInput,
  type UpdateUnclaimedStudentResult,
} from "@/features/students/types/create";
import { useLocale } from "@/providers/locale-provider";

/** Edit name and Gmail of a student who has not signed up yet. */
export function EditUnclaimedStudentDialog({
  student,
  onClose,
  returnFocus,
}: {
  student: { id: number; name: string; email: string | null };
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.students;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [failure, setFailure] = useState<UpdateUnclaimedStudentResult | null>(null);
  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(updateUnclaimedStudentInputSchema),
    defaultValues: {
      studentId: student.id,
      name: student.name,
      email: student.email ?? "",
      emailConfirm: "",
    },
  });

  const save = useMutation({
    mutationFn: async (values: UpdateUnclaimedStudentInput): Promise<UpdateUnclaimedStudentResult> => {
      try {
        return await updateUnclaimedStudent(values);
      } catch {
        return { ok: false, code: "INVALID" };
      }
    },
    onSuccess(result) {
      if (result.ok) {
        toast.success(s.editSuccess);
        onClose();
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        return;
      }
      // The row changed under us (signed up, removed): show the fresh list too.
      if (result.code === "CLAIMED" || result.code === "NOT_FOUND" || result.code === "STUDENT_DEACTIVATED")
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
      setFailure(result);
    },
  });

  const code = failure && !failure.ok ? failure.code : null;
  const message =
    code === "CLAIMED"
      ? s.editErrors.claimed
      : code === "EMAIL_IN_USE"
        ? s.addErrors.emailInUse
        : code === "NOT_FOUND"
          ? s.editErrors.notFound
          : code === "STUDENT_DEACTIVATED"
            ? dictionary.errors.studentDeactivated
          : code === "FORBIDDEN"
            ? s.addErrors.forbidden
            : code
              ? s.addErrors.failed
              : null;
  const formId = prefix + "form";
  const done = code === "CLAIMED" || code === "NOT_FOUND" || code === "STUDENT_DEACTIVATED";

  return (
    <StudentDialogFrame
      title={s.editTitle}
      description={s.editIntro}
      busy={save.isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {message && (
            <p role="alert" className="text-sm text-destructive">
              {message}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            {!done && (
              <Button type="submit" form={formId} className="h-11 px-5 sm:px-10" disabled={save.isPending}>
                {save.isPending ? s.addSaving : s.editSave}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={save.isPending}
              onClick={onClose}
            >
              {done ? dictionary.studentWorkspace.close : dictionary.studentWorkspace.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={(event) => {
          // Confirm Gmail is only needed when the Gmail changed.
          const { email, emailConfirm } = getValues();
          const unchanged = email.trim().toLowerCase() === (student.email ?? "").toLowerCase();
          if (unchanged && !emailConfirm.trim()) setValue("emailConfirm", email);
          void handleSubmit((values) => {
            if (save.isPending) return;
            setFailure(null);
            save.mutate(values);
          })(event);
        }}
      >
        <fieldset disabled={save.isPending || done} aria-busy={save.isPending} className="min-w-0 space-y-4">
          <StudentIdentityFields
            prefix={prefix}
            fields={{
              name: register("name"),
              email: register("email"),
              emailConfirm: register("emailConfirm"),
            }}
            errors={errors}
            labels={{ name: s.addName, email: s.addEmail, emailConfirm: s.addEmailConfirm }}
            messages={s.addErrors}
          />
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
