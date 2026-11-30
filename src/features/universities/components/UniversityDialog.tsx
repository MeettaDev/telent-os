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
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useLocale } from "@/providers/locale-provider";
import { saveUniversity } from "../actions";
import type { CatalogUniversity } from "../catalog-schemas";
import { invalidateUniversity, reloadUniversity } from "../queries";
import { EditorActions } from "./EditorActions";

// Length limits of the server schema (catalog-schemas.ts).
const NOTE_MAX = 200;
const LONG_MAX = 2000;
const URL_MAX = 2000;
const LABEL_MAX = 60;

// Client checks mirror the server's; the messages are dictionary keys under editor.errors.
const text = (max: number) => z.string().trim().max(max, "tooLong");
const orNull = (v: string) => v || null;
// The server's rule: an https link with a domain host.
const httpsUrl = z.url({ protocol: /^https$/, hostname: z.regexes.domain });
const httpsLink = (v: string) =>
  /^https:\/\//.test(v) && httpsUrl.safeParse(v).success;
const schema = z
  .object({
    name: z.string().trim().min(1, "required").max(200, "tooLong"),
    nameKo: text(200),
    city: text(100),
    region: z.enum(["", "capital", "regional"]),
    ownership: z.enum(["", "public", "private"]),
    regionalVisa: z.boolean(),
    intakeLabel: text(LABEL_MAX),
    applicationOpens: z.string(),
    applicationCloses: z.string(),
    interviewNote: text(NOTE_MAX),
    resultNote: text(NOTE_MAX),
    tuitionDeadlineNote: text(NOTE_MAX),
    admissionCertificateNote: text(NOTE_MAX),
    orientationNote: text(NOTE_MAX),
    documents: text(LONG_MAX),
    legalization: text(LONG_MAX),
    contactOffice: text(NOTE_MAX),
    contactChannel: text(NOTE_MAX),
    contactLast: text(NOTE_MAX),
    guidelineUrl: text(URL_MAX).refine(
      (v) => v === "" || httpsLink(v),
      "https",
    ),
  })
  .refine(
    (v) =>
      !v.applicationOpens ||
      !v.applicationCloses ||
      v.applicationCloses >= v.applicationOpens,
    { path: ["applicationCloses"], message: "closeBeforeOpen" },
  )
  .transform((v) => ({
    name: v.name,
    nameKo: orNull(v.nameKo),
    city: orNull(v.city),
    region: orNull(v.region),
    ownership: orNull(v.ownership),
    regionalVisa: v.regionalVisa,
    intakeLabel: orNull(v.intakeLabel),
    applicationOpens: orNull(v.applicationOpens),
    applicationCloses: orNull(v.applicationCloses),
    interviewNote: orNull(v.interviewNote),
    resultNote: orNull(v.resultNote),
    tuitionDeadlineNote: orNull(v.tuitionDeadlineNote),
    admissionCertificateNote: orNull(v.admissionCertificateNote),
    orientationNote: orNull(v.orientationNote),
    documents: orNull(v.documents),
    legalization: orNull(v.legalization),
    contactOffice: orNull(v.contactOffice),
    contactChannel: orNull(v.contactChannel),
    contactLast: orNull(v.contactLast),
    guidelineUrl: orNull(v.guidelineUrl),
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
  intakeLabel: u?.intakeLabel ?? "",
  applicationOpens: u?.applicationOpens ?? "",
  applicationCloses: u?.applicationCloses ?? "",
  interviewNote: u?.interviewNote ?? "",
  resultNote: u?.resultNote ?? "",
  tuitionDeadlineNote: u?.tuitionDeadlineNote ?? "",
  admissionCertificateNote: u?.admissionCertificateNote ?? "",
  orientationNote: u?.orientationNote ?? "",
  documents: u?.documents ?? "",
  legalization: u?.legalization ?? "",
  contactOffice: u?.contactOffice ?? "",
  contactChannel: u?.contactChannel ?? "",
  contactLast: u?.contactLast ?? "",
  guidelineUrl: u?.guidelineUrl ?? "",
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
  const input = (key: TextKey, label: string, max: number) => (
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
  const area = (key: TextKey, label: string) => (
    <FormField id={prefix + key} label={label} error={message(key)}>
      <Textarea
        id={prefix + key}
        rows={3}
        className="min-h-16 py-2"
        maxLength={LONG_MAX}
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
              {input("name", u.name, 200)}
              {input("nameKo", t.facts.nameKo, 200)}
              {input("city", t.facts.city, 100)}
              <label className="block space-y-1.5 text-sm font-semibold">
                <span>{t.facts.region}</span>
                <NativeSelect {...register("region")}>
                  <option value="">{u.notSet}</option>
                  <option value="capital">{t.region.capital}</option>
                  <option value="regional">{t.region.regional}</option>
                </NativeSelect>
              </label>
              <label className="block space-y-1.5 text-sm font-semibold">
                <span>{t.facts.ownership}</span>
                <NativeSelect {...register("ownership")}>
                  <option value="">{u.notSet}</option>
                  <option value="public">{t.ownership.public}</option>
                  <option value="private">{t.ownership.private}</option>
                </NativeSelect>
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
              {input("intakeLabel", u.intakeLabel, LABEL_MAX)}
              {datePicker("applicationOpens", u.applicationOpens)}
              {datePicker("applicationCloses", u.applicationCloses)}
              {input("interviewNote", u.interviewNote, NOTE_MAX)}
              {input("resultNote", u.resultNote, NOTE_MAX)}
              {input("tuitionDeadlineNote", u.tuitionDeadlineNote, NOTE_MAX)}
              {input(
                "admissionCertificateNote",
                u.admissionCertificateNote,
                NOTE_MAX,
              )}
              {input("orientationNote", u.orientationNote, NOTE_MAX)}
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
              {input("contactOffice", u.contactOffice, NOTE_MAX)}
              {input("contactChannel", u.contactChannel, NOTE_MAX)}
              {input("contactLast", u.contactLast, NOTE_MAX)}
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
                maxLength={URL_MAX}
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
