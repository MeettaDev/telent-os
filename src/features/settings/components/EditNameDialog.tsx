"use client";

import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { staffNameSchema } from "@/lib/staff-schemas";
import { useLocale } from "@/providers/locale-provider";
import { updateStaffName } from "../actions";

const schema = z.object({ name: staffNameSchema });

export function EditNameDialog({ name }: { name: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.settings.editName;
  const { cancel, close } = dictionary.settings.password;
  const id = useId();
  const [open, setOpen] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { name },
  });
  const save = useMutation({
    mutationFn: async (nextName: string) => {
      const result = await updateStaffName(nextName);
      if (!result.ok) throw new Error(result.error);
    },
    onSuccess: () => {
      setOpen(false);
      toast.success(t.success);
    },
  });

  function onOpenChange(next: boolean) {
    if (save.isPending) return;
    if (next) {
      reset({ name });
      save.reset();
    }
    setOpen(next);
  }

  const nameErrors = dictionary.staff.add.errors;
  const error = errors.name && (errors.name.message === "nameLength"
    ? nameErrors.nameLength
    : nameErrors.required);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">{t.title}</Button>
      </DialogTrigger>
      <DialogContent closeLabel={close} className="max-w-md max-sm:inset-0 max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none">
        <DialogTitle>{t.title}</DialogTitle>
        <DialogDescription>{t.description}</DialogDescription>
        <form noValidate className="mt-5" onSubmit={handleSubmit(({ name }) => save.mutate(name))}>
          <FormField id={id} label={dictionary.settings.account.name} error={error}>
            <Input
              {...register("name")}
              id={id}
              required
              autoComplete="name"
              disabled={save.isPending}
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
            />
          </FormField>
          {save.isError && <p role="alert" className="mt-3 text-sm text-destructive">{t.failed}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => onOpenChange(false)}>
              {cancel}
            </Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? t.saving : t.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
