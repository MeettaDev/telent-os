"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FormField } from "@/common/components/FormField";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { selectClassName } from "@/features/students/components/StudentActionDialog";
import { useLocale } from "@/providers/locale-provider";
import { saveUniversity } from "../actions";
import type { CatalogUniversity } from "../catalog-schemas";
import { invalidateUniversity, reloadUniversity } from "../queries";
import { EditorActions } from "./EditorActions";

// Client checks mirror the server's; the messages are dictionary keys under editor.errors.
const text = (max: number) => z.string().trim().max(max, "tooLong");
const schema = z
  .object({
    name: z.string().trim().min(1, "required").max(200, "tooLong"),
    nameKo: text(200),
    city: text(100),
    region: z.enum(["", "capital", "regional"]),
    ownership: z.enum(["", "public", "private"]),
    regionalVisa: z.boolean(),
  })
  .transform((v) => ({
    ...v,
    nameKo: v.nameKo || null,
    city: v.city || null,
    region: v.region || null,
    ownership: v.ownership || null,
  }));
type FormIn = z.input<typeof schema>;

const toForm = (u?: CatalogUniversity): FormIn => ({
  name: u?.name ?? "",
  nameKo: u?.nameKo ?? "",
  city: u?.city ?? "",
  region: u?.region ?? "",
  ownership: u?.ownership ?? "",
  regionalVisa: u?.regionalVisa ?? false,
});

/** Add (no `university`) or edit the university facts. A new university opens its page after saving. */
export function UniversityDialog({
  open,
  onOpenChange,
  university,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  university?: CatalogUniversity;
}) {
  const t = useLocale().dictionary.universityWorkspace;
  const pendingRef = useRef(false); // sync guard; state is stale inside handlers
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pendingRef.current) onOpenChange(next);
      }}
    >
      <DialogContent closeLabel={t.editor.close} className="max-w-md">
        <DialogTitle>
          {university ? t.university.editTitle : t.university.addTitle}
        </DialogTitle>
        <DialogDescription>{t.university.description}</DialogDescription>
        <UniversityForm
          university={university}
          pendingRef={pendingRef}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function UniversityForm({
  university,
  pendingRef,
  onClose,
}: {
  university?: CatalogUniversity;
  pendingRef: { current: boolean };
  onClose: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const e = t.editor.errors;
  const router = useRouter();
  const queryClient = useQueryClient();
  const prefix = useId();
  const [version, setVersion] = useState(university?.version);
  const [isPending, setIsPending] = useState(false);
  const [stale, setStale] = useState(false);
  const [formError, setFormError] = useState("");
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<FormIn, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: toForm(university),
  });
  const message = (key: keyof FormIn) => {
    const m = errors[key]?.message;
    return m ? (e[m as keyof typeof e] ?? e.invalid) : undefined;
  };

  async function onSubmit(fields: z.output<typeof schema>) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await saveUniversity({
        id: university?.id,
        expectedVersion: version,
        fields,
      });
      if (result.ok) {
        await invalidateUniversity(queryClient, result.id);
        pendingRef.current = false;
        toast.success(university ? t.university.saved : t.university.added);
        onClose();
        if (!university) router.push(`/universities/${result.id}`);
        return;
      }
      if (result.error === "STALE_VERSION") setStale(true);
      else if (result.error === "DUPLICATE_NAME")
        setError("name", { message: "duplicateName" });
      else
        setFormError(
          result.error === "INVALID" ? t.editor.invalid : t.editor.failed,
        );
    } catch {
      setFormError(t.editor.failed);
    }
    pendingRef.current = false;
    setIsPending(false);
  }

  async function reload() {
    if (!university) return false;
    const latest = await reloadUniversity(queryClient, university.id);
    if (!latest) return false;
    reset(toForm(latest));
    setVersion(latest.version);
    setStale(false);
    return true;
  }

  const input = (
    key: "name" | "nameKo" | "city",
    label: string,
    max: number,
  ) => (
    <FormField id={prefix + key} label={label} error={message(key)}>
      <Input
        id={prefix + key}
        autoComplete="off"
        maxLength={max}
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `${prefix + key}-error` : undefined}
        {...register(key)}
      />
    </FormField>
  );

  return (
    <form
      noValidate
      className="mt-5 space-y-4"
      onSubmit={(event) => handleSubmit(onSubmit)(event)}
    >
      <fieldset disabled={isPending} className="min-w-0 space-y-4">
        {input("name", t.university.name, 200)}
        {input("nameKo", t.facts.nameKo, 200)}
        {input("city", t.facts.city, 100)}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5 text-sm font-semibold">
            <span>{t.facts.region}</span>
            <select className={selectClassName} {...register("region")}>
              <option value="">{t.university.notSet}</option>
              <option value="capital">{t.region.capital}</option>
              <option value="regional">{t.region.regional}</option>
            </select>
          </label>
          <label className="block space-y-1.5 text-sm font-semibold">
            <span>{t.facts.ownership}</span>
            <select className={selectClassName} {...register("ownership")}>
              <option value="">{t.university.notSet}</option>
              <option value="public">{t.ownership.public}</option>
              <option value="private">{t.ownership.private}</option>
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2.5 text-sm font-semibold">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            {...register("regionalVisa")}
          />
          {t.facts.regionalVisa}
        </label>
      </fieldset>
      <EditorActions
        stale={stale}
        formError={formError}
        isPending={isPending}
        onCancel={onClose}
        onReload={reload}
      />
    </form>
  );
}
