"use client";

import { useId, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Plus } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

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
import { createStaff } from "@/features/staff/actions";
import { staffKeys } from "@/features/staff/queries";
import {
  createStaffSchema,
  type CreateStaffInput,
} from "@/features/staff/schemas";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { useLocale } from "@/providers/locale-provider";

const defaults: CreateStaffInput = {
  name: "",
  email: "",
  password: "",
  role: "admin",
};

// Used when a zod message is not a dictionary key.
const fallbackError = {
  name: "required",
  email: "invalidEmail",
  password: "passwordLength",
  role: "required",
} as const;

export function AddStaffDialog() {
  const { dictionary } = useLocale();
  const queryClient = useQueryClient();
  const t = dictionary.staff.add;
  const prefix = useId();
  const [open, setOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const pending = useRef(false); // sync guard; state is stale inside handlers
  const [formError, setFormError] = useState("");
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<CreateStaffInput>({
    resolver: zodResolver(createStaffSchema),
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

  async function onSubmit(values: CreateStaffInput) {
    if (pending.current) return;
    pending.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await createStaff(values);
      if (result.ok) {
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        reset(defaults);
        void queryClient.invalidateQueries({
          queryKey: staffKeys.all,
          refetchType: "all",
        });
        toast.success(t.success);
        return;
      }
      if (result.error === "staffExists") {
        setError("email", { message: "staffExists" });
      } else if (result.error === "staffDeactivated") {
        setError("email", { message: "staffDeactivated" });
      } else if (result.error === "emailUnavailable") {
        setError("email", { message: "emailUnavailable" });
      } else {
        setFormError(t.errors.invalid);
      }
    } catch {
      setFormError(t.errors.failed);
    }
    pending.current = false;
    setIsPending(false);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button className="w-full sm:w-auto" type="button">
          <Plus aria-hidden="true" />
          {t.trigger}
        </Button>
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
            {(
              [
                ["name", t.name, { autoComplete: "off", maxLength: 100 }],
                [
                  "email",
                  t.email,
                  { autoComplete: "off", maxLength: 254, type: "email" },
                ],
                [
                  "password",
                  t.password,
                  {
                    autoComplete: "new-password",
                    maxLength: 128,
                    type: "password",
                  },
                ],
              ] as const
            ).map(([name, label, props]) => {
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
                        t.errors[fallbackError[name]])
                      : undefined
                  }
                >
                  <Input
                    id={id}
                    aria-invalid={!!message}
                    aria-describedby={message ? id + "-error" : undefined}
                    required
                    {...props}
                    {...register(name)}
                  />
                </FormField>
              );
            })}
            <FormField id={`${prefix}role`} label={t.role}>
              <Controller
                control={control}
                name="role"
                render={({ field }) => (
                  <SelectDropdown
                    id={`${prefix}role`}
                    value={field.value}
                    onValueChange={field.onChange}
                    options={[
                      { value: "admin", label: dictionary.sidebar.adminRole },
                      {
                        value: "super_admin",
                        label: dictionary.sidebar.superAdminRole,
                      },
                    ]}
                  />
                )}
              />
            </FormField>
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
