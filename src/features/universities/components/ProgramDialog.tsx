"use client";

import { useId, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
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
import { selectClassName } from "@/features/students/components/StudentActionDialog";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { useLocale } from "@/providers/locale-provider";
import { fieldCodes } from "@/shared/matching/answer-codes";
import { saveProgram } from "../actions";
import type { CatalogProgram, CatalogUniversity } from "../catalog-schemas";
import { invalidateUniversity, reloadUniversity } from "../queries";
import { CheckboxGroup } from "./CheckboxGroup";
import { EditorActions } from "./EditorActions";

// Client checks mirror the server's; the messages are dictionary keys under editor.errors.
const text = (max: number) => z.string().trim().max(max, "tooLong");
// Whole KRW, 0 or more; empty means not set.
const krw = z
  .string()
  .trim()
  .refine((v) => v === "" || /^\d{1,12}$/.test(v), "amount");
const orNull = (v: string) => v || null;
const toNumber = (v: string) => (v ? Number(v) : null);

const schema = z
  .object({
    name: z.string().trim().min(1, "required").max(120, "tooLong"),
    routeId: z.string().min(1, "required"),
    visaId: z.string(),
    degree: z.string(),
    departments: z
      .array(z.object({ value: text(120) }))
      .refine((list) => list.filter((d) => d.value).length <= 20, "tooMany"),
    fields: z.array(z.string()),
    topikRequirement: text(200),
    minTopik: z
      .string()
      .trim()
      .refine(
        (v) =>
          v === "" ||
          (Number.isFinite(Number(v)) &&
            Number(v) >= 0 &&
            Number(v) <= 6 &&
            Number(v) % 0.5 === 0),
        "topik",
      ),
    bankProofKrw: krw,
    tuitionKrw: krw,
    applicationFeeKrw: krw,
    deadline: z.string(),
    rounds: text(200),
    selection: text(200),
    source: text(500),
    note: text(2000),
    confirmed: z.boolean(),
    checkedAt: z.string(),
  })
  .transform((v) => ({
    name: v.name,
    routeId: v.routeId,
    visaId: orNull(v.visaId),
    degree: orNull(v.degree),
    // Blank rows are dropped; a repeated name is kept once.
    departments: [
      ...new Map(
        v.departments
          .map((d) => d.value)
          .filter(Boolean)
          .map((d) => [d.toLowerCase(), d]),
      ).values(),
    ],
    fields: v.fields,
    topikRequirement: orNull(v.topikRequirement),
    minTopik: toNumber(v.minTopik),
    bankProofKrw: toNumber(v.bankProofKrw),
    tuitionKrw: toNumber(v.tuitionKrw),
    applicationFeeKrw: toNumber(v.applicationFeeKrw),
    deadline: orNull(v.deadline),
    rounds: orNull(v.rounds),
    selection: orNull(v.selection),
    source: orNull(v.source),
    note: orNull(v.note),
    confirmed: v.confirmed,
    checkedAt: orNull(v.checkedAt),
  }));
type FormIn = z.input<typeof schema>;
type TextKey = Exclude<
  keyof FormIn,
  "departments" | "fields" | "confirmed" | "deadline" | "checkedAt"
>;

const str = (v: number | null | undefined) => (v == null ? "" : String(v));
const toForm = (p?: CatalogProgram | null): FormIn => ({
  name: p?.name ?? "",
  routeId: p?.routeId ?? "",
  visaId: p?.visaId ?? "",
  degree: p?.degree ?? "",
  departments: (p?.departments ?? []).map((value) => ({ value })),
  fields: p?.fields ?? [],
  topikRequirement: p?.topikRequirement ?? "",
  minTopik: str(p?.minTopik),
  bankProofKrw: str(p?.bankProofKrw),
  tuitionKrw: str(p?.tuitionKrw),
  applicationFeeKrw: str(p?.applicationFeeKrw),
  deadline: p?.deadline ?? "",
  rounds: p?.rounds ?? "",
  selection: p?.selection ?? "",
  source: p?.source ?? "",
  note: p?.note ?? "",
  confirmed: p?.confirmed ?? false,
  checkedAt: p?.checkedAt ?? "",
});

/** Add (`program` null) or edit one program of `university`. */
export function ProgramDialog({
  open,
  onOpenChange,
  university,
  program,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  university: CatalogUniversity;
  program: CatalogProgram | null;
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
      <DialogContent closeLabel={t.editor.close} className="max-w-2xl">
        <DialogTitle>
          {program ? t.program.editTitle : t.program.addTitle}
        </DialogTitle>
        <DialogDescription>{university.name}</DialogDescription>
        <ProgramForm
          university={university}
          program={program}
          pendingRef={pendingRef}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ProgramForm({
  university,
  program,
  pendingRef,
  onClose,
}: {
  university: CatalogUniversity;
  program: CatalogProgram | null;
  pendingRef: { current: boolean };
  onClose: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const p = t.program;
  const e = t.editor.errors;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [version, setVersion] = useState(program?.version);
  const [isPending, setIsPending] = useState(false);
  const [stale, setStale] = useState(false);
  const [formError, setFormError] = useState("");
  const {
    register,
    control,
    handleSubmit,
    reset,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<FormIn, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: toForm(program),
  });
  const departments = useFieldArray({ control, name: "departments" });
  const message = (m?: string) =>
    m ? (e[m as keyof typeof e] ?? e.invalid) : undefined;
  // Fields staff set earlier stay offered even if the list changes.
  const fieldOptions = [
    ...new Set([
      ...fieldCodes.filter((c) => c !== "any"),
      ...(program?.fields ?? []),
    ]),
  ].map((code) => ({
    code,
    label: (t.fields as Record<string, string>)[code] ?? code,
  }));
  const datePicker = (key: "deadline" | "checkedAt", label: string) => (
    <FormField
      id={prefix + key}
      label={label}
      error={message(errors[key]?.message)}
    >
      <Controller
        control={control}
        name={key}
        render={({ field }) => (
          <DatePicker
            {...field}
            id={prefix + key}
            label={label}
            locale="en-GB"
            placeholder={p.pickDate}
            clearLabel={p.clearDate}
          />
        )}
      />
    </FormField>
  );
  const input = (
    key: TextKey,
    label: string,
    props?: object,
    help?: string,
  ) => (
    <FormField
      id={prefix + key}
      label={label}
      error={message(errors[key]?.message)}
    >
      <Input
        id={prefix + key}
        autoComplete="off"
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `${prefix + key}-error` : undefined}
        {...props}
        {...register(key)}
      />
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </FormField>
  );
  const select = (
    key: "routeId" | "visaId" | "degree",
    label: string,
    options: [string, string][],
    empty?: string,
  ) => (
    <FormField
      id={prefix + key}
      label={label}
      error={message(errors[key]?.message)}
    >
      <select
        id={prefix + key}
        className={selectClassName}
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `${prefix + key}-error` : undefined}
        {...register(key)}
      >
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </FormField>
  );
  const entries = (map: object): [string, string][] => Object.entries(map);

  async function onSubmit(values: z.output<typeof schema>) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await saveProgram({
        id: program?.id,
        universityId: university.id,
        expectedVersion: version,
        program: values,
      });
      if (result.ok) {
        await invalidateUniversity(queryClient, university.id);
        pendingRef.current = false;
        toast.success(program ? p.saved : p.added);
        onClose();
        return;
      }
      if (result.error === "STALE_VERSION") setStale(true);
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
    const latest = await reloadUniversity(queryClient, university.id);
    if (!latest) return false;
    const next = latest.programs.find((item) => item.id === program?.id);
    if (!next) return false; // gone from the page; the user closes the dialog
    reset(toForm(next));
    setVersion(next.version);
    setStale(false);
    return true;
  }

  return (
    <form
      noValidate
      className="mt-5 space-y-4"
      onSubmit={(event) => handleSubmit(onSubmit)(event)}
    >
      <fieldset disabled={isPending} className="min-w-0 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {input("name", p.name, { maxLength: 120 })}
          {select("routeId", p.route, entries(t.routes), p.choose)}
          {select("degree", p.degree, entries(t.degrees), t.university.notSet)}
          {select(
            "visaId",
            p.visa,
            university.visas.map((v) => [v.id, v.code]),
            p.noVisa,
          )}
        </div>
        <fieldset className="min-w-0 space-y-2">
          <legend className="text-sm font-semibold">{p.departments}</legend>
          {errors.departments?.root?.message || errors.departments?.message ? (
            <p role="alert" className="text-sm text-destructive">
              {message(
                errors.departments?.root?.message ??
                  errors.departments?.message,
              )}
            </p>
          ) : null}
          {departments.fields.map((item, index) => (
            <div key={item.id} className="flex items-center gap-2">
              <Input
                aria-label={p.departmentN.replace("{n}", String(index + 1))}
                autoComplete="off"
                maxLength={120}
                {...register(`departments.${index}.value`)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={p.removeDepartment.replace(
                  "{n}",
                  String(index + 1),
                )}
                onClick={() => departments.remove(index)}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => departments.append({ value: "" })}
          >
            <Plus aria-hidden="true" />
            {p.addDepartment}
          </Button>
        </fieldset>
        <Controller
          control={control}
          name="fields"
          render={({ field }) => (
            <CheckboxGroup
              legend={p.fields}
              help={p.fieldsHelp}
              options={fieldOptions}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {input("topikRequirement", p.topikRequirement, { maxLength: 200 })}
          {input("minTopik", p.minTopik, { inputMode: "decimal" })}
          {input(
            "bankProofKrw",
            p.bankProof,
            { inputMode: "numeric" },
            p.bankProofHelp,
          )}
          {input("tuitionKrw", p.tuition, { inputMode: "numeric" })}
          {input("applicationFeeKrw", p.applicationFee, {
            inputMode: "numeric",
          })}
          {datePicker("deadline", p.deadline)}
          {input("rounds", p.rounds, { maxLength: 200 })}
          {input("selection", p.selection, { maxLength: 200 })}
        </div>
        <FormField
          id={prefix + "source"}
          label={t.source}
          error={message(errors.source?.message)}
        >
          <Input
            id={prefix + "source"}
            autoComplete="off"
            maxLength={500}
            {...register("source")}
          />
        </FormField>
        <FormField
          id={prefix + "note"}
          label={t.note}
          error={message(errors.note?.message)}
        >
          <Textarea
            id={prefix + "note"}
            maxLength={2000}
            {...register("note")}
          />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-center gap-2.5 text-sm font-semibold">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              {...register("confirmed", {
                // Confirming without a checked date stamps today (Myanmar time); staff can change it.
                onChange: (event) => {
                  if (event.target.checked && !getValues("checkedAt"))
                    setValue("checkedAt", yangonToday());
                },
              })}
            />
            {t.confirmed}
          </label>
          {datePicker("checkedAt", p.checkedAt)}
        </div>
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
