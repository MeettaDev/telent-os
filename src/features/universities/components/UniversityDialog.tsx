"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLocale } from "@/providers/locale-provider";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { saveUniversity } from "../actions";
import {
  pageFieldMap,
  type CatalogUniversity,
  type PageField,
} from "../catalog-schemas";
import { invalidateUniversity, reloadUniversity } from "../queries";
import { EditorActions } from "./EditorActions";

// Page fields (limits, kinds, keys) come from the server's PAGE_FIELDS (catalog-schemas.ts).
const MAX = {
  name: 200,
  nameKo: 200,
  city: 100,
  ...pageFieldMap((field) => ("max" in field ? field.max : 0)),
};

// Client checks mirror the server's; the messages are dictionary keys under editor.errors.
const text = (max: number) => z.string().trim().max(max, "tooLong");
const orNull = (v: string) => v || null;
const calendarDate = z.iso.date();
// The server's rule: an https link with a domain host.
const httpsUrl = z.url({ protocol: /^https$/, hostname: z.regexes.domain });
const httpsLink = (v: string) =>
  /^https:\/\//.test(v) && httpsUrl.safeParse(v).success;
const pageRule = (field: PageField) =>
  field.kind === "date"
    ? z.string()
    : field.kind === "url"
      ? text(field.max).refine((v) => v === "" || httpsLink(v), "https")
      : text(field.max);
const schema = z
  .object({
    name: z.string().trim().min(1, "required").max(MAX.name, "tooLong"),
    nameKo: text(MAX.nameKo),
    city: text(MAX.city),
    region: z.enum(["", "capital", "regional"]),
    ownership: z.enum(["", "public", "private"]),
    regionalVisa: z.boolean(),
    ...pageFieldMap(pageRule),
  })
  .refine(
    (v) =>
      !v.applicationOpens ||
      !v.applicationCloses ||
      v.applicationCloses >= v.applicationOpens,
    { path: ["applicationCloses"], message: "closeBeforeOpen" },
  )
  .transform((v) => ({
    ...v,
    nameKo: orNull(v.nameKo),
    city: orNull(v.city),
    region: orNull(v.region),
    ownership: orNull(v.ownership),
    ...pageFieldMap((field) => orNull(v[field.key])),
  }));
type FormIn = z.input<typeof schema>;
type TextKey = Exclude<
  keyof FormIn,
  | "region"
  | "ownership"
  | "regionalVisa"
  | "applicationOpens"
  | "applicationCloses"
>;

const toForm = (u?: CatalogUniversity): FormIn => ({
  name: u?.name ?? "",
  nameKo: u?.nameKo ?? "",
  city: u?.city ?? "",
  region: u?.region ?? "",
  ownership: u?.ownership ?? "",
  regionalVisa: u?.regionalVisa ?? false,
  ...pageFieldMap((field) => u?.[field.key] ?? ""),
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
      <DialogContent
        closeLabel={t.editor.close}
        className="flex max-h-[calc(100dvh-2rem)] max-w-4xl flex-col overflow-hidden"
      >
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
    control,
    handleSubmit,
    reset,
    setError,
    trigger,
    getValues,
    formState: { errors, isDirty },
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

  const u = t.university;
  const input = (key: TextKey, label: string) => (
    <FormField id={prefix + key} label={label} error={message(key)}>
      <Input
        id={prefix + key}
        autoComplete="off"
        maxLength={MAX[key]}
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `${prefix + key}-error` : undefined}
        {...register(key)}
      />
    </FormField>
  );
  const area = (key: TextKey, label: string) => (
    <FormField id={prefix + key} label={label} error={message(key)}>
      <Textarea
        id={prefix + key}
        rows={3}
        className="min-h-16 py-2"
        maxLength={MAX[key]}
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `${prefix + key}-error` : undefined}
        {...register(key)}
      />
    </FormField>
  );
  const datePicker = (
    key: "applicationOpens" | "applicationCloses",
    label: string,
  ) => (
    <FormField id={prefix + key} label={label} error={message(key)}>
      <Controller
        control={control}
        name={key}
        render={({ field }) => (
          <DatePicker
            id={prefix + key}
            ref={field.ref}
            value={field.value}
            onChange={(value) => {
              field.onChange(value);
              // Either date changes whether closes is before opens.
              void trigger(["applicationOpens", "applicationCloses"]);
            }}
            onBlur={field.onBlur}
            label={label}
            locale="en-GB"
            placeholder={t.program.pickDate}
            clearLabel={t.program.clearDate}
            // Closes cannot be picked before opens.
            getMinDate={
              key === "applicationCloses" && getValues("applicationOpens")
                ? () => getValues("applicationOpens")
                : undefined
            }
            aria-invalid={!!errors[key]}
            aria-describedby={errors[key] ? `${prefix + key}-error` : undefined}
          />
        )}
      />
    </FormField>
  );
  const dateOrNote = (key: TextKey, label: string) => (
    <FormField id={prefix + key} label={label} error={message(key)}>
      <Controller
        control={control}
        name={key}
        render={({ field }) => (
          <DateOrNoteInput
            key={version}
            id={prefix + key}
            label={label}
            maxLength={MAX[key]}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            invalid={!!errors[key]}
          />
        )}
      />
    </FormField>
  );

  return (
    <form
      noValidate
      className="mt-5 flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => handleSubmit(onSubmit)(event)}
    >
      {/* A div scrolls: a fieldset ignores min-height and overflow in flex layouts. */}
      <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 pb-4">
        <fieldset disabled={isPending} className="min-w-0 space-y-4">
          <Section title={u.sectionUniversity}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {input("name", u.name)}
              {input("nameKo", t.facts.nameKo)}
              {input("city", t.facts.city)}
              <label className="block space-y-1.5 text-sm font-semibold">
                <span>{t.facts.region}</span>
                <Controller
                  control={control}
                  name="region"
                  render={({ field }) => (
                    <SelectDropdown
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                      emptyLabel={u.notSet}
                      options={[
                        { value: "capital", label: t.region.capital },
                        { value: "regional", label: t.region.regional },
                      ]}
                    />
                  )}
                />
              </label>
              <label className="block space-y-1.5 text-sm font-semibold">
                <span>{t.facts.ownership}</span>
                <Controller
                  control={control}
                  name="ownership"
                  render={({ field }) => (
                    <SelectDropdown
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                      emptyLabel={u.notSet}
                      options={[
                        { value: "public", label: t.ownership.public },
                        { value: "private", label: t.ownership.private },
                      ]}
                    />
                  )}
                />
              </label>
              <label className="flex items-center gap-2.5 self-end pb-2.5 text-sm font-semibold">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  {...register("regionalVisa")}
                />
                {t.facts.regionalVisa}
              </label>
            </div>
          </Section>
          <Section title={u.sectionIntake}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {input("intakeLabel", u.intakeLabel)}
              {datePicker("applicationOpens", u.applicationOpens)}
              {datePicker("applicationCloses", u.applicationCloses)}
              {dateOrNote("interviewNote", u.interviewNote)}
              {dateOrNote("resultNote", u.resultNote)}
              {dateOrNote("tuitionDeadlineNote", u.tuitionDeadlineNote)}
              {dateOrNote(
                "admissionCertificateNote",
                u.admissionCertificateNote,
              )}
              {dateOrNote("orientationNote", u.orientationNote)}
            </div>
          </Section>
          <Section title={u.sectionRequirements}>
            <div className="grid gap-3 sm:grid-cols-2">
              {area("documents", u.documents)}
              {area("legalization", u.legalization)}
            </div>
          </Section>
          <Section title={u.sectionContacts} badge={u.internal}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {input("contactOffice", u.contactOffice)}
              {input("contactChannel", u.contactChannel)}
              {dateOrNote("contactLast", u.contactLast)}
            </div>
            <p className="text-xs text-muted-foreground">{u.contactsHint}</p>
          </Section>
          <Section title={u.sectionGuideline}>
            <FormField
              id={prefix + "guidelineUrl"}
              label={u.guidelineUrl}
              error={message("guidelineUrl")}
            >
              <Input
                id={prefix + "guidelineUrl"}
                type="url"
                inputMode="url"
                autoComplete="off"
                maxLength={MAX.guidelineUrl}
                placeholder="https://"
                aria-invalid={!!errors.guidelineUrl}
                aria-describedby={
                  errors.guidelineUrl
                    ? `${prefix}guidelineUrl-error`
                    : undefined
                }
                {...register("guidelineUrl")}
              />
            </FormField>
          </Section>
        </fieldset>
      </div>
      <EditorActions
        stale={stale}
        formError={formError}
        isPending={isPending}
        canSave={!university || isDirty}
        onCancel={onClose}
        onReload={reload}
      />
    </form>
  );
}

function DateOrNoteInput({
  id,
  label,
  maxLength,
  value,
  onChange,
  onBlur,
  inputRef,
  invalid,
}: {
  id: string;
  label: string;
  maxLength: number;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  inputRef: (element: HTMLElement | null) => void;
  invalid: boolean;
}) {
  const t = useLocale().dictionary.universityWorkspace;
  const parsed = calendarDate.safeParse(value.trim());
  const [useDate, setUseDate] = useState(!value.trim() || parsed.success);
  const switchLabel = useDate ? t.university.useNote : t.university.useDate;
  const fieldProps = {
    id,
    ref: inputRef,
    onBlur,
    "aria-invalid": invalid,
    "aria-describedby": invalid ? `${id}-error` : undefined,
  };

  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1">
        {useDate ? (
          <DatePicker
            {...fieldProps}
            label={label}
            value={parsed.data ?? ""}
            onChange={onChange}
            locale="en-GB"
            placeholder={t.program.pickDate}
            clearLabel={t.program.clearDate}
          />
        ) : (
          <Input
            {...fieldProps}
            autoComplete="off"
            maxLength={maxLength}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </div>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={`${switchLabel} · ${label}`}
        onClick={() => setUseDate(!useDate)}
      >
        {switchLabel}
      </Button>
    </div>
  );
}

function Section({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <h3 className="flex items-center gap-2 border-b pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
        {title}
        {badge && (
          <span className="rounded-full bg-muted px-2 py-0.5 font-medium">
            {badge}
          </span>
        )}
      </h3>
      {children}
    </section>
  );
}
