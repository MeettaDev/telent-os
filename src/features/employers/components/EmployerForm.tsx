"use client";

import { useId, useState, type ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { CheckboxGroup } from "@/features/universities/components/CheckboxGroup";
import { useStaffSession } from "@/common/auth/staff-session";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { OwnerPicker } from "@/features/students/components/OwnerPicker";
import type { StaffOption } from "@/features/students/types/create";
import { yangonToday } from "@/shared/checklist/status";
import { useLocale } from "@/providers/locale-provider";
import {
  EMPLOYER_REGIONS,
  EMPLOYER_ROUTES,
  MIN_CHECKED_ON,
  employerInputSchema,
  type EmployerDetail,
} from "../schemas";
import { DepartmentMultiSelect } from "./DepartmentMultiSelect";
import { JobsInput } from "./JobsInput";

type FormIn = z.input<typeof employerInputSchema>;
export type EmployerFormValues = z.output<typeof employerInputSchema>;
type FieldKey =
  | "companyName"
  | "field"
  | "region"
  | "jobs"
  | "departmentIds"
  | "routes"
  | "partnerStatus"
  | "checkedBy"
  | "checkedOn"
  | "websiteLine";

const compact = "h-8 rounded-lg px-3 text-sm";
const WEBSITE_LINE_MAX = 160;
/** Same count as the schema: the trimmed, NFC text in code points (Postgres length). */
const lineLength = (value: string) => [...value.normalize("NFC").trim()].length;

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-xs font-semibold">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** The one compact "Employer" card for add and edit. Three columns from 1280 px, two from 768 px. */
export function EmployerForm({
  initial,
  onSubmit,
  submitting,
  fieldErrors,
  submitLabel,
  onCancel,
  formId,
  layout = "page",
}: {
  initial?: EmployerDetail["employer"];
  onSubmit: (values: EmployerFormValues) => void;
  submitting: boolean;
  /** `employers.errors` keys per field, from the server. */
  fieldErrors?: Partial<Record<FieldKey, string>>;
  submitLabel: string;
  onCancel?: () => void;
  /** Lets a header button submit this form (`form={formId}`). */
  formId?: string;
  /** "page" is the bordered card (Edit in place); "dialog" drops the card and uses the dialog's own footer. */
  layout?: "page" | "dialog";
}) {
  const dialog = layout === "dialog";
  const { dictionary } = useLocale();
  const t = dictionary.employers;
  const f = t.form;
  const pd = dictionary.universityWorkspace.program;
  const me = useStaffSession();
  const prefix = useId();
  const today = yangonToday();
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<FormIn, unknown, EmployerFormValues>({
    resolver: zodResolver(employerInputSchema),
    defaultValues: {
      companyName: initial?.companyName ?? "",
      field: initial?.field ?? "",
      region: initial?.region,
      jobs: initial?.jobs ?? [],
      departmentIds: initial?.departments.map((d) => d.id) ?? [],
      routes: initial?.routes ?? [],
      partnerStatus: initial?.partnerStatus ?? "agreement",
      checkedBy: initial?.checkedBy.id ?? me.id,
      checkedOn: initial?.checkedOn ?? today,
      showOnWebsite: initial?.showOnWebsite ?? false,
      websiteLine: initial?.websiteLine ?? "",
    },
  });
  const lineCount = lineLength(
    useWatch({ control, name: "websiteLine" }) ?? "",
  );

  const message = (key: FieldKey) => {
    const m = errors[key]?.message ?? fieldErrors?.[key];
    return m && ((t.errors as Record<string, string>)[m] ?? t.errors.INVALID);
  };
  const aria = (key: FieldKey) => ({
    id: prefix + key,
    "aria-invalid": !!message(key),
    "aria-describedby": message(key) ? `${prefix + key}-error` : undefined,
  });

  const checker = initial?.checkedBy;
  const [picked, setPicked] = useState<StaffOption | null>(
    checker
      ? {
          id: checker.id,
          name: checker.deactivated
            ? f.deactivated.replace("{name}", checker.name)
            : checker.name,
        }
      : { id: me.id, name: me.name },
  );

  // The dialog is the card; its width, not the viewport, picks the columns (container query).
  const shell = (children: ReactNode) =>
    dialog ? (
      <div className="@container">{children}</div>
    ) : (
      <Card>
        <CardHeader className="px-4 pt-4 pb-3 md:px-5">
          <CardTitle className="text-sm font-semibold">{f.card}</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4 md:px-5">{children}</CardContent>
      </Card>
    );

  return shell(
    <form
      id={formId}
      noValidate
      onSubmit={(event) => handleSubmit(onSubmit)(event)}
    >
      <fieldset
        disabled={submitting}
        className={cn(
          "grid min-w-0 gap-x-4 gap-y-3",
          dialog ? "@xl:grid-cols-2" : "md:grid-cols-2 xl:grid-cols-3",
        )}
      >
        <Field
          {...aria("companyName")}
          label={f.company}
          error={message("companyName")}
        >
          <Input
            {...aria("companyName")}
            className={compact}
            autoComplete="off"
            maxLength={160}
            placeholder={f.companyPlaceholder}
            {...register("companyName")}
          />
        </Field>
        <Field {...aria("field")} label={f.field} error={message("field")}>
          <Input
            {...aria("field")}
            className={compact}
            autoComplete="off"
            maxLength={80}
            placeholder={f.fieldPlaceholder}
            {...register("field")}
          />
        </Field>
        <Field {...aria("region")} label={f.region} error={message("region")}>
          <Controller
            control={control}
            name="region"
            render={({ field }) => (
              <SelectDropdown
                id={prefix + "region"}
                value={field.value ?? ""}
                onValueChange={field.onChange}
                emptyLabel={f.regionPlaceholder}
                options={EMPLOYER_REGIONS.map((region) => ({
                  value: region,
                  label: t.regions[region],
                }))}
                invalid={!!message("region")}
                describedBy={
                  message("region") ? `${prefix}region-error` : undefined
                }
                className="h-8 rounded-lg text-sm"
              />
            )}
          />
        </Field>
        <Field {...aria("jobs")} label={f.jobs} error={message("jobs")}>
          <Controller
            control={control}
            name="jobs"
            render={({ field }) => (
              <JobsInput
                {...aria("jobs")}
                value={field.value}
                onChange={field.onChange}
                placeholder={f.jobsPlaceholder}
                invalid={!!message("jobs")}
              />
            )}
          />
        </Field>
        <Field
          {...aria("departmentIds")}
          label={f.departments}
          error={message("departmentIds")}
        >
          <Controller
            control={control}
            name="departmentIds"
            render={({ field }) => (
              <DepartmentMultiSelect
                {...aria("departmentIds")}
                value={field.value}
                onChange={field.onChange}
                known={initial?.departments}
                placeholder={f.departmentsSearch}
                listClassName={dialog ? "max-h-40" : undefined}
                invalid={!!message("departmentIds")}
              />
            )}
          />
        </Field>
        <div className="min-w-0 space-y-1 [&_fieldset>div>span]:text-xs">
          <Controller
            control={control}
            name="routes"
            render={({ field }) => (
              <CheckboxGroup
                legend={f.routes}
                options={EMPLOYER_ROUTES.map((code) => ({
                  code,
                  label: t.routes[code],
                }))}
                value={field.value}
                onChange={(next) => field.onChange(next)}
              />
            )}
          />
          {message("routes") && (
            <p role="alert" className="text-xs text-destructive">
              {message("routes")}
            </p>
          )}
        </div>
        <Field
          {...aria("partnerStatus")}
          label={f.partner}
          error={message("partnerStatus")}
        >
          <Controller
            control={control}
            name="partnerStatus"
            render={({ field }) => (
              <SelectDropdown
                id={prefix + "partnerStatus"}
                value={field.value ?? ""}
                onValueChange={field.onChange}
                options={[
                  { value: "agreement", label: t.partner.agreement },
                  { value: "introduction", label: t.partner.introduction },
                ]}
                invalid={!!message("partnerStatus")}
                describedBy={
                  message("partnerStatus")
                    ? `${prefix}partnerStatus-error`
                    : undefined
                }
                className="h-8 rounded-lg text-sm"
              />
            )}
          />
        </Field>
        <Field {...aria("checkedBy")} label={f.checkedBy}>
          <Controller
            control={control}
            name="checkedBy"
            render={({ field }) => (
              <OwnerPicker
                id={prefix + "checkedBy"}
                value={picked}
                onChange={(option) => {
                  setPicked(option);
                  // An unpicked name leaves no id, so the form refuses it.
                  field.onChange(option?.id);
                }}
                onTextChange={() => {}}
                error={message("checkedBy")}
                inputClassName={compact}
                labels={{
                  placeholder: f.checkerSearch,
                  empty: f.checkerEmpty,
                  error: f.checkerError,
                  clear: f.checkerClear,
                }}
              />
            )}
          />
        </Field>
        <Field
          {...aria("checkedOn")}
          label={f.checkedOn}
          error={message("checkedOn")}
        >
          <Controller
            control={control}
            name="checkedOn"
            render={({ field }) => (
              <DatePicker
                {...aria("checkedOn")}
                ref={field.ref}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                label={f.checkedOn}
                locale="en-GB"
                placeholder={pd.pickDate}
                clearLabel={pd.clearDate}
                getMinDate={() => MIN_CHECKED_ON}
                getMaxDate={() => today}
                className="h-8 rounded-lg text-sm"
              />
            )}
          />
        </Field>
        <div
          className={cn(
            "min-w-0 space-y-3 border-t border-border pt-3",
            dialog ? "@xl:col-span-2" : "md:col-span-2 xl:col-span-3",
          )}
        >
          <div className="space-y-1">
            <Controller
              control={control}
              name="showOnWebsite"
              render={({ field }) => (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={prefix + "showOnWebsite"}
                    checked={field.value === true}
                    onCheckedChange={(checked) =>
                      field.onChange(checked === true)
                    }
                    onBlur={field.onBlur}
                    ref={field.ref}
                    aria-describedby={`${prefix}showOnWebsite-hint`}
                  />
                  <label
                    htmlFor={prefix + "showOnWebsite"}
                    className="cursor-pointer text-xs font-semibold"
                  >
                    {f.websiteShow}
                  </label>
                </div>
              )}
            />
            <p
              id={`${prefix}showOnWebsite-hint`}
              className="text-xs text-muted-foreground"
            >
              {f.websiteHint}
            </p>
          </div>
          <Field
            {...aria("websiteLine")}
            label={f.websiteLine}
            error={message("websiteLine")}
          >
            <Input
              {...aria("websiteLine")}
              aria-describedby={[
                `${prefix}websiteLine-count`,
                message("websiteLine") && `${prefix}websiteLine-error`,
              ]
                .filter(Boolean)
                .join(" ")}
              className={compact}
              autoComplete="off"
              placeholder={f.websiteLinePlaceholder}
              {...register("websiteLine")}
            />
            <p
              id={`${prefix}websiteLine-count`}
              className={cn(
                "text-right text-xs tabular-nums text-muted-foreground",
                lineCount > WEBSITE_LINE_MAX && "text-destructive",
              )}
            >
              {f.websiteCount
                .replace("{count}", String(lineCount))
                .replace("{max}", String(WEBSITE_LINE_MAX))}
            </p>
          </Field>
        </div>
        {!dialog && (
          <div className="flex items-end justify-end gap-2 md:col-span-2 xl:col-span-3">
            {onCancel && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={submitting}
                onClick={onCancel}
              >
                {f.cancel}
              </Button>
            )}
            {!formId && (
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting && (
                  <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                )}
                {submitting ? f.saving : submitLabel}
              </Button>
            )}
          </div>
        )}
      </fieldset>
      {dialog && (
        <DialogFooter>
          {onCancel && (
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={onCancel}
            >
              {f.cancel}
            </Button>
          )}
          <Button type="submit" disabled={submitting}>
            {submitting && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {submitting ? f.saving : submitLabel}
          </Button>
        </DialogFooter>
      )}
    </form>,
  );
}
