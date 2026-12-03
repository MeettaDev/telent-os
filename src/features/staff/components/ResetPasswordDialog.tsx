"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { resetStaffPassword } from "@/features/staff/actions";
import { staffKeys } from "@/features/staff/queries";
import { staffPasswordSchema } from "@/lib/staff-schemas";
import { useLocale } from "@/providers/locale-provider";

const schema = z
  .object({
    password: staffPasswordSchema,
    confirmPassword: z.string().min(1, { message: "required" }),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: "passwordMismatch",
    path: ["confirmPassword"],
  });

type Values = z.infer<typeof schema>;

const defaults: Values = { password: "", confirmPassword: "" };

export function ResetPasswordDialog({
  staffMember,
}: {
  staffMember: { id: number; name: string };
}) {
  const { dictionary } = useLocale();
  const t = dictionary.staff.reset;
  const queryClient = useQueryClient();
  const router = useRouter();
  const prefix = useId();
  const [open, setOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const pending = useRef(false); // sync guard; state is stale inside handlers
  const [formError, setFormError] = useState("");
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });

  function close(next: boolean) {
    if (pending.current) return;
    setOpen(next);
    if (!next) {
      reset(defaults);
      setFormError("");
    }
  }

  async function onSubmit(values: Values) {
    if (pending.current) return;
    pending.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await resetStaffPassword({
        userId: staffMember.id,
        password: values.password,
      });
      if (result.ok) {
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        reset(defaults);
        void queryClient.invalidateQueries({ queryKey: staffKeys.all, refetchType: "all" });
        toast.success(t.success);
        return;
      }
      if (result.error === "notFound" || result.error === "deactivated") {
        // The row unmounts when the list refetches, so report outside the dialog.
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        reset(defaults);
        toast.error(t.errors[result.error]);
        void queryClient.invalidateQueries({ queryKey: staffKeys.all, refetchType: "all" });
        return;
      }
      void queryClient.invalidateQueries({ queryKey: staffKeys.all, refetchType: "all" });
      // Re-read the server's canManage so the manage buttons drop for a demoted caller.
      if (result.error === "forbidden") router.refresh();
      setFormError(t.errors[result.error]);
    } catch {
      setFormError(t.errors.failed);
    }
    pending.current = false;
    setIsPending(false);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button size="sm" type="button" variant="outline">
          {t.trigger}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t.close} className="max-w-md">
        <DialogTitle className="pr-6 text-lg font-semibold wrap-anywhere">
          {t.title.replace("{name}", () => staffMember.name)}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          {t.description}
        </DialogDescription>
        <form
          noValidate
          className="mt-5 space-y-4"
          onSubmit={(event) => handleSubmit(onSubmit)(event)}
        >
          <fieldset disabled={isPending} className="min-w-0 space-y-4">
            {(
              [
                ["password", t.newPassword],
                ["confirmPassword", t.confirmPassword],
              ] as const
            ).map(([name, label]) => {
              const message = errors[name]?.message;
              const id = prefix + name;
              return (
                <FormField
                  key={name}
                  id={id}
                  label={label}
                  error={
                    message
                      ? (t.errors[message as keyof typeof t.errors] ??
                        t.errors.required)
                      : undefined
                  }
                >
                  <Input
                    id={id}
                    aria-invalid={!!message}
                    aria-describedby={message ? id + "-error" : undefined}
                    autoComplete="new-password"
                    maxLength={128}
                    required
                    type="password"
                    {...register(name)}
                  />
                </FormField>
              );
            })}
          </fieldset>
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => close(false)}
            >
              {t.cancel}
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {isPending ? t.submitting : t.submit}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
