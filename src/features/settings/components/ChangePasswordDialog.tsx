"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { staffPasswordSchema } from "@/lib/staff-schemas";
import { useLocale } from "@/providers/locale-provider";

const schema = z
  .object({
    currentPassword: z.string().min(1, { message: "required" }),
    newPassword: staffPasswordSchema,
    confirmPassword: z.string().min(1, { message: "required" }),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: "passwordMismatch",
    path: ["confirmPassword"],
  });

type Values = z.infer<typeof schema>;

const defaults: Values = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

export function ChangePasswordDialog({ trigger }: { trigger?: ReactNode }) {
  const { dictionary } = useLocale();
  const t = dictionary.settings.password;
  const router = useRouter();
  const queryClient = useQueryClient();
  const prefix = useId();
  const [open, setOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const pending = useRef(false); // sync guard; state is stale inside handlers
  const [formError, setFormError] = useState("");
  const {
    register,
    handleSubmit,
    reset,
    resetField,
    setError,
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
      const { error } = await authClient.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
        revokeOtherSessions: true,
      });
      if (!error) {
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        reset(defaults);
        toast.success(t.success);
        return;
      }
      if (error.code === "INVALID_PASSWORD") {
        resetField("currentPassword");
        setError("currentPassword", { message: "currentIncorrect" });
      } else if (error.code === "INVALID_NEW_PASSWORD") {
        // message is the shared copy key: passwordLength or invalidCharacters
        setError("newPassword", { message: error.message });
      } else if (error.status === 401) {
        // session expired or revoked
        queryClient.clear();
        router.replace("/login");
        router.refresh();
        return;
      } else if (error.status === 429) {
        setFormError(t.errors.tooManyAttempts);
      } else {
        setFormError(t.errors.failed);
      }
    } catch {
      setFormError(t.errors.failed);
    }
    pending.current = false;
    setIsPending(false);
  }

  function field(
    name: keyof Values,
    label: string,
    autoComplete: "current-password" | "new-password",
  ) {
    const message = errors[name]?.message;
    const text = message
      ? (t.errors[message as keyof typeof t.errors] ?? t.errors.required)
      : null;
    return (
      <div className="space-y-1.5">
        <label htmlFor={prefix + name} className="block text-sm font-semibold">
          {label}
        </label>
        <Input
          id={prefix + name}
          aria-invalid={!!message}
          aria-describedby={message ? prefix + name + "-error" : undefined}
          autoComplete={autoComplete}
          maxLength={128}
          required
          type="password"
          {...register(name)}
        />
        {text && (
          <p id={prefix + name + "-error"} className="text-sm text-destructive">
            {text}
          </p>
        )}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button className="w-full sm:w-auto" type="button">
            {t.trigger}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent closeLabel={t.close} className="max-w-md">
        <DialogTitle className="pr-6 text-lg font-semibold">
          {t.title}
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
            {field("currentPassword", t.currentPassword, "current-password")}
            {field("newPassword", t.newPassword, "new-password")}
            {field("confirmPassword", t.confirmPassword, "new-password")}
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
