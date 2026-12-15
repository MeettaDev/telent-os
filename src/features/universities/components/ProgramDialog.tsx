"use client";

import { useId, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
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
import { yangonToday } from "@/features/students/lib/student-workflow";
import { useLocale } from "@/providers/locale-provider";
import { fieldCodes } from "@/shared/matching/answer-codes";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { saveProgram } from "../actions";
import { useCatalogOptions } from "@/features/task-templates/queries";
import type { CatalogProgram, CatalogUniversity } from "../catalog-schemas";
import {
  invalidateUniversity,
  reloadUniversity,
  universityKeys,
  useCatalogRoutes,
  useProgramTypes,
  useRouteSettings,
} from "../queries";
import { programName } from "../program-types";
import { useRouteOptions } from "../route-names";
import { CheckboxGroup } from "./CheckboxGroup";
import { DepartmentCombobox } from "./DepartmentCombobox";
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
    routeId: z.string().min(1, "required"),
    visaId: z.string(),
    degree: z.string(),
    departments: z
      .array(z.object({ value: text(120), locked: z.boolean().optional() }))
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
    routeId: v.routeId,
    visaId: orNull(v.visaId),
    degree: orNull(v.degree),
    // Blank rows are dropped; a name repeated in any case is kept once, as first typed.
    departments: [
      ...new Map(
        v.departments
          .map((d) => d.value)
          .filter(Boolean)
          .reverse()
          .map((d) => [d.toLowerCase(), d] as const),
      ).values(),
    ].reverse(),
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
  routeId: p?.routeId ?? "",
  visaId: p?.visaId ?? "",
  degree: p?.degree ?? "",
  departments: (p?.departments ?? []).map((value) => ({
    value,
    // Rows loaded as in use (by name, any case) are locked.
    locked: (p?.departmentsInUse ?? []).some(
      (n) => n.trim().toLowerCase() === value.trim().toLowerCase(),
    ),
  })),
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

/**
 * Add (`program` null) or edit one program of the university `universityId`. With no
 * `universityId` (the Programs page) the form starts with a University picker. `visas` lists
 * the visas a program can carry.
 */
export function ProgramDialog({
  open,
  onOpenChange,
  universityId = null,
  universityName = null,
  visas,
  program,
  routeId = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  universityId?: string | null;
  universityName?: string | null;
  visas: CatalogUniversity["visas"];
  program: CatalogProgram | null;
  /** Opened from a route: the offering's route is preset and not editable. */
  routeId?: string | null;
}) {
  const t = useLocale().dictionary.universityWorkspace;
  const pendingRef = useRef(false); // sync guard; state is stale inside handlers
  const pickerRef = useRef<HTMLDivElement>(null);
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
        // Escape with the department list open closes only the list (Radix listens on the
        // document in the capture phase, so the input's own stopPropagation is too late).
        onEscapeKeyDown={(event) => {
          const target = event.target;
          if (
            target instanceof HTMLElement &&
            target.getAttribute("role") === "combobox" &&
            target.getAttribute("aria-expanded") === "true"
          )
            event.preventDefault();
        }}
        // Add from the Programs page starts at the University field.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          // Not the first select: focusing it opens its list. Focus the dialog itself instead.
          if (universityId) {
            (event.currentTarget as HTMLElement | null)?.focus();
            return;
          }
          pickerRef.current?.querySelector("input")?.focus();
        }}
      >
        <DialogTitle>
          {program
            ? t.program.editTitle
            : routeId
              ? t.routeUniversities.dialogTitle
              : t.program.addTitle}
        </DialogTitle>
        <DialogDescription>
          {universityId ? universityName : t.programsPage.dialog.description}
        </DialogDescription>
        <ProgramForm
          universityId={universityId}
          visas={visas}
          program={program}
          lockedRouteId={routeId}
          pickerRef={pickerRef}
          pendingRef={pendingRef}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ProgramForm({
  universityId: givenId,
  visas,
  program,
  lockedRouteId,
  pickerRef,
  pendingRef,
  onClose,
}: {
  universityId: string | null;
  visas: CatalogUniversity["visas"];
  program: CatalogProgram | null;
  lockedRouteId: string | null;
  pickerRef: { current: HTMLDivElement | null };
  pendingRef: { current: boolean };
  onClose: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.universityWorkspace;
  // A stale reload may carry a route the options would otherwise hide (an inactive one).
  const [reloadedRouteId, setReloadedRouteId] = useState<string | null>(null);
  const { options: routeOptions } = useRouteOptions(
    lockedRouteId ?? reloadedRouteId ?? program?.routeId ?? null,
  );
  const p = t.program;
  const e = t.editor.errors;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [version, setVersion] = useState(program?.version);
  const [isPending, setIsPending] = useState(false);
  const [stale, setStale] = useState(false);
  const [formError, setFormError] = useState("");
  // The picked university when none was given; the picker shows only then.
  const [pickedId, setPickedId] = useState("");
  const [pickError, setPickError] = useState(false);
  const universityId = givenId ?? pickedId;
  const options = useCatalogOptions();
  const {
    register,
    control,
    handleSubmit,
    reset,
    getValues,
    setValue,
    formState: { errors, isDirty },
  } = useForm<FormIn, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      ...toForm(program),
      routeId: lockedRouteId ?? program?.routeId ?? "",
    },
  });
  const departments = useFieldArray({ control, name: "departments" });
  const watched = useWatch({ control, name: "departments" });
  const routeValue = useWatch({ control, name: "routeId" });
  // Program picks the routes: an explicit pick wins, else the chosen route's program ("none" = no program).
  const programTypes = useProgramTypes();
  const catalogRoutes = useCatalogRoutes({ page: 1, pageSize: 100 });
  const [pickedProgram, setPickedProgram] = useState<string | null>(null);
  // shortcut: one 100-row page holds every route (about a dozen today); page through if routes pass 100.
  const routeProgram = new Map(
    (catalogRoutes.data?.rows ?? []).map((r) => [
      r.id,
      r.program?.id ?? "none",
    ]),
  );
  const programValue =
    pickedProgram ?? (routeValue ? (routeProgram.get(routeValue) ?? "") : "");
  const lockedRouteLabel =
    routeOptions.find((o) => o.value === lockedRouteId)?.label ??
    lockedRouteId ??
    "";
  // Names by program id, from the types list and from the routes (an inactive type still names its route).
  const programNames = new Map<string, string>();
  for (const r of catalogRoutes.data?.rows ?? [])
    if (r.program)
      programNames.set(r.program.id, programName(r.program, locale));
  for (const row of programTypes.data?.rows ?? [])
    programNames.set(row.id, programName(row, locale));
  // Offer a program only when a route has it; the offering's own program stays even if inactive.
  const withRoutes = new Set(routeProgram.values());
  const programOptions = [
    ...(programTypes.data?.rows ?? [])
      .filter((row) => row.active && withRoutes.has(row.id))
      .map((row) => ({ value: row.id, label: programName(row, locale) })),
    ...(programValue &&
    programValue !== "none" &&
    !(programTypes.data?.rows ?? []).some(
      (row) => row.id === programValue && row.active && withRoutes.has(row.id),
    ) &&
    programNames.has(programValue)
      ? [{ value: programValue, label: programNames.get(programValue)! }]
      : []),
    ...(withRoutes.has("none") ? [{ value: "none", label: p.noProgram }] : []),
  ];
  const programLoading = programTypes.isPending || catalogRoutes.isPending;
  const visibleRoutes = programValue
    ? routeOptions.filter((o) => routeProgram.get(o.value) === programValue)
    : routeOptions;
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
    adornment?: string,
  ) => (
    <FormField
      id={prefix + key}
      label={label}
      error={message(errors[key]?.message)}
    >
      <div className="relative">
        {adornment && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-sm text-muted-foreground"
          >
            {adornment}
          </span>
        )}
        <Input
          id={prefix + key}
          autoComplete="off"
          aria-invalid={!!errors[key]}
          aria-describedby={errors[key] ? `${prefix + key}-error` : undefined}
          className={adornment ? "ps-8" : undefined}
          {...props}
          {...register(key)}
        />
      </div>
      {help && <p className="text-sm text-muted-foreground">{help}</p>}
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
      <Controller
        control={control}
        name={key}
        render={({ field }) => (
          <SelectDropdown
            wrap
            id={prefix + key}
            value={field.value ?? ""}
            onValueChange={field.onChange}
            emptyLabel={empty}
            invalid={!!errors[key]}
            describedBy={errors[key] ? `${prefix + key}-error` : undefined}
            options={options.map(([value, text]) => ({ value, label: text }))}
          />
        )}
      />
    </FormField>
  );
  const entries = (map: object): [string, string][] => Object.entries(map);

  async function onSubmit(values: z.output<typeof schema>) {
    if (pendingRef.current) return;
    if (!universityId) {
      setPickError(true);
      return;
    }
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await saveProgram({
        id: program?.id,
        universityId,
        expectedVersion: version,
        program: values,
      });
      if (result.ok) {
        await invalidateUniversity(queryClient, universityId);
        pendingRef.current = false;
        toast.success(program ? p.saved : p.added);
        onClose();
        return;
      }
      if (result.error === "STALE_VERSION") {
        setStale(true);
        // The list behind the dialog is out of date too.
        void queryClient.invalidateQueries({
          queryKey: universityKeys.programsAll(),
        });
      } else if (result.error === "DEPARTMENT_IN_USE") {
        // Stale dialog: lock the named rows in this form (put a removed one back) so
        // the next save succeeds; the refetch below refreshes the lists behind it.
        const names = result.departments;
        const rows = getValues("departments").map((d) => ({ ...d }));
        for (const name of names) {
          const key = name.trim().toLowerCase();
          const same = (d: { value: string }) =>
            d.value.trim().toLowerCase() === key;
          if (rows.some((d) => d.locked && same(d))) continue;
          const row = rows.find(same);
          if (row) row.locked = true;
          else rows.push({ value: name, locked: true });
        }
        departments.replace(rows);
        setFormError(
          p.departmentInUse.replace("{names}", () => names.join(", ")),
        );
        void invalidateUniversity(queryClient, universityId);
      } else if (result.error === "DUPLICATE_OFFERING") {
        setFormError(p.duplicateOffering);
      } else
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
    const latest = await reloadUniversity(queryClient, universityId);
    if (!latest) return false;
    const next = latest.programs.find((item) => item.id === program?.id);
    if (!next) return false; // gone from the page; the user closes the dialog
    setReloadedRouteId(next.routeId);
    setPickedProgram(null);
    reset(toForm(next));
    setVersion(next.version);
    setStale(false);
    return true;
  }

  return (
    <form
      noValidate
      className="mt-3 flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => handleSubmit(onSubmit)(event)}
    >
      {/* A div scrolls: a fieldset ignores min-height and overflow in flex layouts. */}
      <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 pb-3">
        <fieldset disabled={isPending} className="min-w-0 space-y-3">
          {!givenId && (
            <Section>
              <div ref={pickerRef}>
                <FormField
                  id={prefix + "university"}
                  label={t.programsPage.dialog.university}
                  error={pickError ? e.required : undefined}
                >
                  <SelectDropdown
                    wrap
                    id={prefix + "university"}
                    value={pickedId}
                    onValueChange={(next) => {
                      setPickedId(next);
                      setPickError(false);
                    }}
                    emptyLabel={
                      options.isPending
                        ? t.programsPage.dialog.loading
                        : t.programsPage.dialog.choose
                    }
                    disabled={options.isError}
                    invalid={pickError}
                    describedBy={
                      pickError ? `${prefix}university-error` : undefined
                    }
                    options={(options.data?.universities ?? []).map((u) => ({
                      value: u.id,
                      label: u.name,
                    }))}
                  />
                </FormField>
              </div>
              {options.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {t.programsPage.dialog.loadFailed}
                </p>
              )}
            </Section>
          )}
          <Section title={p.sectionProgram}>
            <div className="grid gap-3 sm:grid-cols-[1fr_1.6fr]">
              {lockedRouteId ? (
                <>
                  <ProgramTypeField
                    id={prefix + "programType"}
                    routeId={routeValue}
                  />
                  <FormField id={prefix + "routeId"} label={p.route}>
                    <div
                      id={prefix + "routeId"}
                      className="flex h-auto min-h-10 items-center rounded-xl bg-muted px-4 py-2 text-left text-base whitespace-normal text-foreground wrap-anywhere"
                    >
                      {lockedRouteLabel}
                    </div>
                  </FormField>
                </>
              ) : (
                <>
                  <FormField id={prefix + "program"} label={p.programType}>
                    <SelectDropdown
                      wrap
                      id={prefix + "program"}
                      value={programValue}
                      onValueChange={(next) => {
                        setPickedProgram(next || null);
                        // The route stays only if it belongs to the new program.
                        if (next && routeProgram.get(routeValue) !== next)
                          setValue("routeId", "", {
                            shouldDirty: true,
                            shouldValidate: !!errors.routeId,
                          });
                      }}
                      emptyLabel={
                        programLoading
                          ? t.programsPage.dialog.loading
                          : p.chooseProgram
                      }
                      disabled={programLoading}
                      options={programOptions}
                    />
                  </FormField>
                  {select(
                    "routeId",
                    p.route,
                    visibleRoutes.map((o): [string, string] => [
                      o.value,
                      o.label,
                    ]),
                    p.choose,
                  )}
                </>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1.2fr]">
              {select(
                "degree",
                p.degree,
                entries(t.degrees),
                t.university.notSet,
              )}
              {select(
                "visaId",
                p.visa,
                visas.map((v) => [v.id, v.code]),
                p.noVisa,
              )}
              {input("minTopik", p.minTopik, { inputMode: "decimal" })}
              {datePicker("deadline", p.deadline)}
            </div>
          </Section>
          <Section>
            <fieldset className="min-w-0 space-y-1.5">
              <legend className="mb-1.5 text-sm font-semibold">
                {p.departments}
              </legend>
              {errors.departments?.root?.message ||
              errors.departments?.message ? (
                <p role="alert" className="text-sm text-destructive">
                  {message(
                    errors.departments?.root?.message ??
                      errors.departments?.message,
                  )}
                </p>
              ) : null}
              {departments.fields.map((item, index) => (
                <Controller
                  key={item.id}
                  control={control}
                  name={`departments.${index}.value`}
                  render={({ field }) => (
                    <>
                      <label
                        htmlFor={`${prefix}department${index}`}
                        className="sr-only"
                      >
                        {p.departmentN.replace("{n}", String(index + 1))}
                      </label>
                      <DepartmentCombobox
                        id={`${prefix}department${index}`}
                        ref={field.ref}
                        value={field.value}
                        onChange={field.onChange}
                        locked={!!item.locked}
                        onRemove={() => departments.remove(index)}
                        exclude={watched
                          .filter((_, i) => i !== index)
                          .map((d) => d.value)
                          .filter(Boolean)}
                        invalid={!!errors.departments?.[index]?.value}
                      />
                    </>
                  )}
                />
              ))}
              <Button
                type="button"
                variant="ghost"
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
          </Section>
          <Section title={`${p.sectionRequirements} · ${p.sectionApplication}`}>
            <div className="grid gap-3 lg:grid-cols-3">
              {input("topikRequirement", p.topikRequirement, {
                maxLength: 200,
              })}
              {input("rounds", p.rounds, { maxLength: 200 })}
              {input("selection", p.selection, { maxLength: 200 })}
            </div>
          </Section>
          <Section title={p.sectionCosts}>
            <div className="grid gap-3 sm:grid-cols-3">
              {input(
                "bankProofKrw",
                p.bankProof,
                { inputMode: "numeric" },
                undefined,
                "₩",
              )}
              {input(
                "tuitionKrw",
                p.tuition,
                { inputMode: "numeric" },
                undefined,
                "₩",
              )}
              {input(
                "applicationFeeKrw",
                p.applicationFee,
                { inputMode: "numeric" },
                undefined,
                "₩",
              )}
            </div>
            <p className="text-xs text-muted-foreground">{p.bankProofHelp}</p>
          </Section>
          <Section title={p.sectionCheck}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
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
              </div>
              {datePicker("checkedAt", p.checkedAt)}
              <label className="flex items-center gap-2.5 self-end pb-2.5 text-sm font-semibold">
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
              <div className="col-span-full order-last">
                <FormField
                  id={prefix + "note"}
                  label={t.note}
                  error={message(errors.note?.message)}
                >
                  <Textarea
                    id={prefix + "note"}
                    rows={2}
                    className="min-h-16 py-2"
                    maxLength={2000}
                    {...register("note")}
                  />
                </FormField>
              </div>
            </div>
          </Section>
        </fieldset>
      </div>
      <EditorActions
        stale={stale}
        formError={formError}
        isPending={isPending}
        canSave={!program || isDirty}
        onCancel={onClose}
        onReload={reload}
      />
    </form>
  );
}

/** The program type of the chosen route, read-only; the route decides it. */
function ProgramTypeField({ id, routeId }: { id: string; routeId: string }) {
  const t = useLocale().dictionary.universityWorkspace;
  return (
    <FormField id={id} label={t.program.programType}>
      <div
        id={id}
        className="flex h-auto min-h-10 items-center rounded-xl bg-muted px-4 py-2 text-left text-base whitespace-normal text-foreground wrap-anywhere"
      >
        {routeId ? <RouteProgramName routeId={routeId} /> : "—"}
      </div>
    </FormField>
  );
}

/** The program type name of a route (one cached request per route). */
export function RouteProgramName({ routeId }: { routeId: string }) {
  const { dictionary, locale } = useLocale();
  const { data } = useRouteSettings(routeId);
  if (!data) return "—";
  const program = data.program;
  if (!program) return dictionary.universityWorkspace.program.noProgram;
  return locale === "my"
    ? program.nameMm?.trim() || program.nameEn
    : program.nameEn;
}

function Section({
  title,
  className,
  children,
}: {
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("space-y-2", className)}>
      {title && (
        <h3 className="border-b pb-1 text-xs font-semibold tracking-wide text-muted-foreground">
          {title}
        </h3>
      )}
      {children}
    </section>
  );
}
